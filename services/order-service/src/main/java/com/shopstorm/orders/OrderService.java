package com.shopstorm.orders;

import com.fasterxml.jackson.databind.JsonNode;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import javax.sql.DataSource;

/** Checkout: cart -> price -> reserve stock -> pay -> save -> notify. */
class OrderService {
    private static final System.Logger LOG = System.getLogger("orders");
    private final DataSource db;
    private final ServiceClient client;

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

    Map<String, Object> place(int userId) {
        List<Line> lines = new ArrayList<>();
        for (JsonNode i : client.call("GET", cartUrl + "/api/cart/" + userId, null).path("items")) {
            int productId = i.path("productId").asInt();
            // Prices always come from the catalog, never from the shopper.
            long price = client.call("GET", productUrl + "/api/products/" + productId, null).path("priceCents").asLong();
            lines.add(new Line(productId, i.path("quantity").asInt(), price));
        }
        if (lines.isEmpty()) throw new ApiException(400, "cart is empty");

        long total = Line.total(lines);
        String ref = UUID.randomUUID().toString();
        var stock = Map.of("items", lines.stream()
                .map(l -> Map.of("productId", l.productId(), "quantity", l.quantity())).toList());

        client.call("POST", inventoryUrl + "/internal/inventory/reserve", stock);
        long id;
        try {
            client.call("POST", paymentUrl + "/internal/payments", Map.of("orderRef", ref, "amountCents", total));
            id = save(userId, ref, total);
        } catch (RuntimeException e) {
            // Compensate so a failed checkout never holds stock.
            bestEffort("release stock", () -> client.call("POST", inventoryUrl + "/internal/inventory/release", stock));
            throw e;
        }

        bestEffort("clear cart", () -> client.call("DELETE", cartUrl + "/api/cart/" + userId, null));
        bestEffort("notify", () -> client.call("POST", notificationUrl + "/internal/notifications",
                Map.of("userId", userId, "message", "Order " + id + " is confirmed.")));
        return Map.of("id", id, "totalCents", total, "status", "confirmed");
    }

    List<Map<String, Object>> list(int userId) {
        String sql = "SELECT id, total_cents, status FROM orders WHERE user_id = ? ORDER BY id DESC LIMIT 20";
        try (var c = db.getConnection(); var s = c.prepareStatement(sql)) {
            s.setInt(1, userId);
            List<Map<String, Object>> out = new ArrayList<>();
            try (var rs = s.executeQuery()) {
                while (rs.next()) {
                    out.add(Map.of("id", rs.getLong(1), "totalCents", rs.getLong(2), "status", rs.getString(3)));
                }
            }
            return out;
        } catch (SQLException e) {
            throw new ApiException(503, "database unavailable");
        }
    }

    boolean ready() {
        try (var c = db.getConnection()) {
            return c.isValid(1);
        } catch (SQLException e) {
            return false;
        }
    }

    private long save(int userId, String ref, long total) {
        String sql = "INSERT INTO orders (user_id, ref, total_cents, status) VALUES (?, ?::uuid, ?, 'confirmed') RETURNING id";
        try (var c = db.getConnection(); var s = c.prepareStatement(sql)) {
            s.setInt(1, userId);
            s.setString(2, ref);
            s.setLong(3, total);
            try (var rs = s.executeQuery()) {
                rs.next();
                return rs.getLong(1);
            }
        } catch (SQLException e) {
            LOG.log(System.Logger.Level.ERROR, "saving order failed", e);
            throw new ApiException(503, "database unavailable");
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
