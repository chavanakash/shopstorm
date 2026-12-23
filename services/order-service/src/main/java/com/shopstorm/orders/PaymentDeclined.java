package com.shopstorm.orders;

import com.fasterxml.jackson.databind.JsonNode;

/** A refused payment. The message is the reason, written for the shopper. */
class PaymentDeclined extends ApiException {
    final JsonNode payment;

    PaymentDeclined(JsonNode payment) {
        super(402, payment.path("error").asText("The card was declined."));
        this.payment = payment;
    }
}
