package com.shopstorm.orders;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import com.zaxxer.hikari.HikariConfig;
import com.zaxxer.hikari.HikariDataSource;
import io.prometheus.client.CollectorRegistry;
import io.prometheus.client.Histogram;
import io.prometheus.client.exporter.common.TextFormat;
import io.prometheus.client.hotspot.DefaultExports;
import java.io.IOException;
import java.io.StringWriter;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.concurrent.Executors;

public class Main {
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final Histogram DURATION = Histogram.build("http_request_duration_seconds", "HTTP request latency")
            .labelNames("method", "route", "status")
            .buckets(0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5).register();

    private record Result(int status, String route, Object body) {}

    public static void main(String[] args) throws IOException {
        // Without this, the JDK server can hold small responses back for ~40 ms.
        System.setProperty("sun.net.httpserver.nodelay", "true");
        String authKey = OrderService.env("AUTH_KEY", "");
        if (authKey.isEmpty()) throw new IllegalStateException("AUTH_KEY is not set");
        DefaultExports.initialize();
        var config = new HikariConfig();
        config.setJdbcUrl("jdbc:postgresql://" + OrderService.env("PGHOST", "localhost") + ":5432/" + OrderService.env("PGDATABASE", "shop"));
        config.setUsername(OrderService.env("PGUSER", "shop"));
        config.setPassword(OrderService.env("PGPASSWORD", ""));
        config.setMaximumPoolSize(4);
        config.setConnectionTimeout(3000);
        config.setInitializationFailTimeout(-1); // start even if the database is still booting
        var db = new HikariDataSource(config);
        var orders = new OrderService(db, new ServiceClient(JSON));

        var server = HttpServer.create(new InetSocketAddress(Integer.parseInt(OrderService.env("PORT", "8080"))), 256);
        server.setExecutor(Executors.newVirtualThreadPerTaskExecutor());
        server.createContext("/healthz", ex -> send(ex, 200, "text/plain", "ok"));
        server.createContext("/readyz", ex -> {
            boolean ok = orders.ready();
            send(ex, ok ? 200 : 503, "text/plain", ok ? "ok" : "not ready");
        });
        server.createContext("/metrics", ex -> {
            var out = new StringWriter();
            TextFormat.write004(out, CollectorRegistry.defaultRegistry.metricFamilySamples());
            send(ex, 200, TextFormat.CONTENT_TYPE_004, out.toString());
        });
        server.createContext("/api/orders", ex -> api(ex, orders, authKey));
        server.start();
        System.out.println("order-service listening");

        Runtime.getRuntime().addShutdownHook(new Thread(() -> {
            server.stop(10);
            db.close();
        }));
    }

    private static void api(HttpExchange ex, OrderService orders, String authKey) throws IOException {
        long start = System.nanoTime();
        Result r;
        try {
            r = route(ex, orders, authKey);
        } catch (ApiException e) {
            r = new Result(e.status, "/api/orders", Map.of("error", e.getMessage()));
        } catch (RuntimeException e) {
            e.printStackTrace();
            r = new Result(500, "/api/orders", Map.of("error", "internal error"));
        }
        send(ex, r.status, "application/json", JSON.writeValueAsString(r.body));
        DURATION.labels(ex.getRequestMethod(), r.route, String.valueOf(r.status)).observe((System.nanoTime() - start) / 1e9);
    }

    /** Shoppers only ever see and place their own orders: the user comes from the session. */
    private static Result route(HttpExchange ex, OrderService orders, String authKey) throws IOException {
        String method = ex.getRequestMethod();
        if (!ex.getRequestURI().getPath().equals("/api/orders") || !(method.equals("POST") || method.equals("GET"))) {
            return new Result(404, "unmatched", Map.of("error", "not found"));
        }
        var session = Session.require(ex.getRequestHeaders().getFirst("Cookie"), authKey, System.currentTimeMillis() / 1000);
        if (method.equals("GET")) return new Result(200, "/api/orders", Map.of("orders", orders.list(session.userId())));
        String paymentToken;
        try {
            paymentToken = JSON.readTree(ex.getRequestBody().readNBytes(10_240)).path("paymentToken").asText();
        } catch (JsonProcessingException e) {
            throw new ApiException(400, "invalid JSON body");
        }
        if (paymentToken.isEmpty()) throw new ApiException(400, "paymentToken is required");
        return new Result(201, "/api/orders", orders.place(session, paymentToken));
    }

    private static void send(HttpExchange ex, int status, String type, String body) throws IOException {
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        ex.getResponseHeaders().set("Content-Type", type);
        ex.sendResponseHeaders(status, bytes.length);
        try (var out = ex.getResponseBody()) {
            out.write(bytes);
        }
    }
}
