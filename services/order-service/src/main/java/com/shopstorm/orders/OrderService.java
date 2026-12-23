package com.shopstorm.orders;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.sql.Connection;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import javax.sql.DataSource;

/** Checkout: cart -> price -> reserve stock -> pay -> save -> notify. */
class OrderService {
    private static final System.Logger LOG = System.getLogger("orders");
    private static final ObjectMapper JSON = new ObjectMapper();
    private final DataSource db;
    private final ServiceClient client;
    private boolean migrated;

    private final String cartUrl = env("CART_SERVICE_URL", "http://cart-service:8080");
    private final String productUrl = env("PRODUCT_SERVICE_URL", "http://product-service:8080");
    private final String inventoryUrl = env("INVENTORY_SERVICE_URL", "http://inventory-service:8080");
    private final String paymentUrl = env("PAYMENT_SERVICE_URL", "http://payment-service:8080");
    private final String notificationUrl = env("NOTIFICATION_SERVICE_URL", "http://notification-service:8080");

    OrderService(DataSource db, ServiceClient client) {
        this.db = db;
        this.client = client;
    }

    static String env(String key, String fallback) {
        String v = System.getenv(key);
        return v == null || v.isBlank() ? fallback : v;
    }

    Map<String, Object> place(Session session, String paymentToken) {
        int userId = session.userId();
        List<Line> lines = new ArrayList<>();
        for (JsonNode i : client.call("GET", cartUrl + "/api/cart/" + userId, null, session).path("items")) {
            int productId = i.path("productId").asInt();
            // Prices always come from the catalog, never from the shopper.
            JsonNode product = client.call("GET", productUrl + "/api/products/" + productId, null);
            lines.add(new Line(productId, product.path("name").asText(), i.path("quantity").asInt(), product.path("priceCents").asLong()));
        }
        if (lines.isEmpty()) throw new ApiException(400, "cart is empty");

        long total = Line.total(lines);
        String ref = UUID.randomUUID().toString();
        var stock = Map.of("items", lines.stream()
                .map(l -> Map.of("productId", l.productId(), "quantity", l.quantity())).toList());

        client.call("POST", inventoryUrl + "/internal/inventory/reserve", stock);
        long id;
        JsonNode payment;
        try {
            payment = client.call("POST", paymentUrl + "/internal/payments",
                    Map.of("orderRef", ref, "amountCents", total, "token", paymentToken));
            id = save(userId, ref, total, lines, payment);
        } catch (RuntimeException e) {
            // Compensate so a failed checkout never holds stock.
            bestEffort("release stock", () -> client.call("POST", inventoryUrl + "/internal/inventory/release", stock));
            if (e instanceof PaymentDeclined d && d.payment.has("paymentId")) {
                bestEffort("record the declined payment", () -> saveDeclined(userId, ref, total, d));
            }
            throw e;
        }

        bestEffort("clear cart", () -> client.call("DELETE", cartUrl + "/api/cart/" + userId, null, session));
        bestEffort("notify", () -> client.call("POST", notificationUrl + "/internal/notifications",
                Map.of("userId", userId, "message", "Order " + id + " is confirmed.")));
        return Map.of("id", id, "totalCents", total, "status", "confirmed");
    }

    /** The shopper's latest orders. Orders placed before card payments have no lines or card. */
    List<JsonNode> list(int userId) {
        String sql = """
                SELECT json_build_object('id', o.id, 'totalCents', o.total_cents, 'status', o.status, 'createdAt', o.created_at,
                  'cardBrand', p.card_brand, 'cardLast4', p.card_last4,
                  'items', coalesce((SELECT json_agg(json_build_object('productId', i.product_id, 'name', i.name,
                    'quantity', i.quantity, 'priceCents', i.price_cents) ORDER BY i.product_id)
                    FROM order_items i WHERE i.order_id = o.id), '[]'::json))
                FROM orders o LEFT JOIN payments p ON p.order_ref = o.ref AND p.status = 'approved'
                WHERE o.user_id = ? ORDER BY o.id DESC LIMIT 20""";
        try (var c = db.getConnection(); var s = c.prepareStatement(sql)) {
            s.setInt(1, userId);
            List<JsonNode> out = new ArrayList<>();
            try (var rs = s.executeQuery()) {
                while (rs.next()) out.add(JSON.readTree(rs.getString(1)));
            }
            return out;
        } catch (SQLException | JsonProcessingException e) {
            LOG.log(System.Logger.Level.ERROR, "listing orders failed", e);
            throw new ApiException(503, "database unavailable");
        }
    }

    /** Ready once the tables exist. A database that is still starting is retried by the next check. */
    synchronized boolean ready() {
        try {
            if (!migrated) {
                Schema.migrate(db);
                migrated = true;
            }
            try (var c = db.getConnection()) {
                return c.isValid(1);
            }
        } catch (SQLException e) {
            LOG.log(System.Logger.Level.WARNING, "not ready: {0}", e.getMessage());
            return false;
        }
    }

    /** Saves the order, its lines and its payment together, or none of them. */
    private long save(int userId, String ref, long total, List<Line> lines, JsonNode payment) {
        try (var c = db.getConnection()) {
            c.setAutoCommit(false);
            try {
                long id;
                try (var s = c.prepareStatement("INSERT INTO orders (user_id, ref, total_cents, status) VALUES (?, ?::uuid, ?, 'confirmed') RETURNING id")) {
                    s.setInt(1, userId);
                    s.setString(2, ref);
                    s.setLong(3, total);
                    try (var rs = s.executeQuery()) {
                        rs.next();
                        id = rs.getLong(1);
                    }
                }
                try (var s = c.prepareStatement("INSERT INTO order_items (order_id, product_id, name, quantity, price_cents) VALUES (?, ?, ?, ?, ?)")) {
                    for (Line l : lines) {
                        s.setLong(1, id);
                        s.setInt(2, l.productId());
                        s.setString(3, l.name());
                        s.setInt(4, l.quantity());
                        s.setLong(5, l.priceCents());
                        s.addBatch();
                    }
                    s.executeBatch();
                }
                insertPayment(c, userId, ref, total, "approved", null, payment);
                c.commit();
                return id;
            } catch (SQLException | RuntimeException e) {
                c.rollback();
                throw e;
            }
        } catch (SQLException e) {
            LOG.log(System.Logger.Level.ERROR, "saving order failed", e);
            throw new ApiException(503, "database unavailable");
        }
    }

    private void saveDeclined(int userId, String ref, long total, PaymentDeclined d) {
        try (var c = db.getConnection()) {
            insertPayment(c, userId, ref, total, "declined", d.getMessage(), d.payment);
        } catch (SQLException e) {
            throw new IllegalStateException(e.getMessage(), e);
        }
    }

    private static void insertPayment(Connection c, int userId, String ref, long total, String status, String reason, JsonNode payment) throws SQLException {
        String sql = "INSERT INTO payments (id, order_ref, user_id, amount_cents, status, reason, card_brand, card_last4) VALUES (?::uuid, ?::uuid, ?, ?, ?, ?, ?, ?)";
        try (var s = c.prepareStatement(sql)) {
            s.setString(1, payment.path("paymentId").asText());
            s.setString(2, ref);
            s.setInt(3, userId);
            s.setLong(4, total);
            s.setString(5, status);
            s.setString(6, reason);
            s.setString(7, payment.path("brand").asText());
            s.setString(8, payment.path("last4").asText());
            s.executeUpdate();
        }
    }

    private static void bestEffort(String what, Runnable action) {
        try {
            action.run();
        } catch (RuntimeException e) {
            LOG.log(System.Logger.Level.WARNING, "could not {0}: {1}", what, e.getMessage());
        }
    }
}
