package com.shopstorm.orders;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.util.Base64;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

/** The signed-in shopper, read from the cookie that user-service signed. */
record Session(int userId, String cookie) {
    private static final ObjectMapper JSON = new ObjectMapper();

    /** Finds and checks the session in a Cookie header. */
    static Session require(String cookieHeader, String key, long nowSeconds) {
        for (String part : (cookieHeader == null ? "" : cookieHeader).split(";")) {
            String cookie = part.trim();
            if (cookie.startsWith("session=")) {
                int id = verify(cookie.substring("session=".length()), key, nowSeconds);
                if (id > 0) return new Session(id, cookie);
            }
        }
        throw new ApiException(401, "not signed in");
    }

    /** Returns the user id, or 0 if the token is forged, broken or expired. */
    private static int verify(String token, String key, long nowSeconds) {
        String[] parts = token.split("\\.", -1);
        if (parts.length != 3) return 0;
        try {
            var mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(key.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            byte[] expected = mac.doFinal((parts[0] + "." + parts[1]).getBytes(StandardCharsets.UTF_8));
            var decoder = Base64.getUrlDecoder();
            if (!MessageDigest.isEqual(expected, decoder.decode(parts[2]))) return 0;
            var payload = JSON.readTree(decoder.decode(parts[1]));
            return payload.path("exp").asLong() > nowSeconds ? payload.path("sub").asInt() : 0;
        } catch (IllegalArgumentException | IOException e) {
            return 0;
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException(e);
        }
    }
}
