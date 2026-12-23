package com.shopstorm.orders;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;

/** JSON-over-HTTP calls to the other services. */
class ServiceClient {
    private final HttpClient http = HttpClient.newBuilder()
            .version(HttpClient.Version.HTTP_1_1).connectTimeout(Duration.ofSeconds(2)).build();
    private final ObjectMapper json;

    ServiceClient(ObjectMapper json) {
        this.json = json;
    }

    JsonNode call(String method, String url, Object body) {
        return call(method, url, body, null);
    }

    /** Passes the shopper's session cookie on, for services that check it. */
    JsonNode call(String method, String url, Object body, Session session) {
        try {
            var publisher = body == null ? HttpRequest.BodyPublishers.noBody()
                    : HttpRequest.BodyPublishers.ofByteArray(json.writeValueAsBytes(body));
            var request = HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofSeconds(5))
                    .header("Content-Type", "application/json").method(method, publisher);
            if (session != null) request.header("Cookie", session.cookie());
            var response = http.send(request.build(), HttpResponse.BodyHandlers.ofByteArray());
            int status = response.statusCode();
            if (status < 300) return json.readTree(response.body());
            // Business outcomes pass through; anything else is an upstream failure.
            if (status == 402) throw new PaymentDeclined(json.readTree(response.body()));
            if (status == 409) throw new ApiException(409, json.readTree(response.body()).path("error").asText("out of stock"));
            throw new ApiException(502, "upstream service failed");
        } catch (IOException e) {
            throw new ApiException(503, "upstream service unavailable");
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new ApiException(503, "interrupted");
        }
    }
}
