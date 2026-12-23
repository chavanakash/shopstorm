package com.shopstorm.orders;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import org.junit.jupiter.api.Test;

class SessionTest {
    // User 7, valid until second 2000, signed outside this code with "key" and with "other".
    private static final String GOOD = "e30.eyJzdWIiOjcsImV4cCI6MjAwMH0.KFOfSVnCUGHFIVnBwRLFq5mzZq0tHBmBJyD-7WLuApw";
    private static final String FORGED = "e30.eyJzdWIiOjcsImV4cCI6MjAwMH0.8LcyPpBgzJhIgBWuXHTfMha9OV4Tt-39ofOvAVTS864";

    @Test
    void readsTheUserFromASignedCookie() {
        assertEquals(7, Session.require("a=1; session=" + GOOD, "key", 1000).userId());
    }

    @Test
    void refusesForgedExpiredAndMissingSessions() {
        for (String cookie : new String[] {null, "", "session=", "session=x.y.z", "session=" + FORGED, "mysession=" + GOOD}) {
            assertEquals(401, assertThrows(ApiException.class, () -> Session.require(cookie, "key", 1000)).status);
        }
        assertThrows(ApiException.class, () -> Session.require("session=" + GOOD, "key", 2000));
    }
}
