package com.shopstorm.orders;

import java.sql.SQLException;
import javax.sql.DataSource;

/**
 * Adds order lines and payments to the original orders table. Safe to run on
 * every start; the lock stops two pods from changing tables at the same moment.
 */
final class Schema {
    private static final String SQL = """
            SELECT pg_advisory_xact_lock(727002);
            CREATE TABLE IF NOT EXISTS order_items (
              order_id    BIGINT NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
              product_id  INT NOT NULL,
              name        TEXT NOT NULL,
              quantity    INT NOT NULL,
              price_cents BIGINT NOT NULL,
              PRIMARY KEY (order_id, product_id)
            );
            CREATE TABLE IF NOT EXISTS payments (
              id           UUID PRIMARY KEY,
              order_ref    UUID NOT NULL,
              user_id      INT NOT NULL,
              amount_cents BIGINT NOT NULL,
              status       TEXT NOT NULL,
              reason       TEXT,
              card_brand   TEXT NOT NULL,
              card_last4   TEXT NOT NULL,
              created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
            );
            CREATE INDEX IF NOT EXISTS payments_order_ref ON payments (order_ref);
            CREATE INDEX IF NOT EXISTS payments_created_at ON payments (created_at);
            CREATE INDEX IF NOT EXISTS orders_created_at ON orders (created_at);
            """;

    private Schema() {}

    static void migrate(DataSource db) throws SQLException {
        try (var c = db.getConnection(); var s = c.createStatement()) {
            c.setAutoCommit(false);
            s.execute(SQL);
            c.commit();
        }
    }
}
