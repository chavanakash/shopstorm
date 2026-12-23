import os
import time
import unittest

os.environ.setdefault("AUTH_KEY", "test-key")

from fastapi.testclient import TestClient

from app import cards, main

client = TestClient(main.app)
CARD = {"number": "4242 4242 4242 4242", "expMonth": 12, "expYear": time.gmtime().tm_year + 1, "cvc": "123"}


def token(**changes):
    return client.post("/api/payments/tokens", json={**CARD, **changes})


def pay(value, amount=1000):
    return client.post("/internal/payments", json={"orderRef": "abc", "amountCents": amount, "token": value})


class PaymentTest(unittest.TestCase):
    def test_approved(self):
        card = token()
        self.assertEqual((card.status_code, card.json()["last4"]), (201, "4242"))
        res = pay(card.json()["token"])
        self.assertEqual((res.status_code, res.json()["status"], res.json()["brand"]), (200, "approved", "Visa"))

    def test_declined_with_a_reason(self):
        res = pay(token(number="4000000000009995").json()["token"])
        self.assertEqual((res.status_code, res.json()["error"]), (402, "The card has insufficient funds."))
        self.assertEqual(res.json()["last4"], "9995")

    def test_refuses_anything_but_test_cards(self):
        # A valid card number that is not a test card, then other mistakes.
        for bad in ({"number": "4111111111111111"}, {"cvc": "12"}, {"cvc": "12a"}, {"expMonth": 13}, {"expYear": 2020}):
            res = token(**bad)
            self.assertEqual(res.status_code, 400, bad)
            self.assertNotIn("4111", res.text)

    def test_forged_and_expired_tokens(self):
        good = token().json()["token"]
        self.assertEqual(pay("x" + good).status_code, 402)
        self.assertEqual(pay("nonsense").status_code, 402)
        old = cards.create_token("4242424242424242", "k", now=1000)["token"]
        self.assertIsNotNone(cards.read_token(old, "k", now=1001))
        self.assertIsNone(cards.read_token(old, "k", now=1000 + cards.TOKEN_SECONDS))

    def test_rejects_non_positive_amount(self):
        self.assertEqual(pay(token().json()["token"], amount=0).status_code, 422)

    def test_metrics_use_route_label(self):
        pay("nonsense")
        self.assertIn('route="/internal/payments"', client.get("/metrics").text)
