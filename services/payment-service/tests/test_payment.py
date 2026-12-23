import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

from app import main

client = TestClient(main.app)
BODY = {"orderRef": "abc", "amountCents": 1000}


class PaymentTest(unittest.TestCase):
    def test_approved(self):
        with patch.object(main, "DECLINE_RATE", 0):
            res = client.post("/internal/payments", json=BODY)
        self.assertEqual((res.status_code, res.json()["status"]), (200, "approved"))

    def test_declined(self):
        with patch.object(main, "DECLINE_RATE", 1):
            self.assertEqual(client.post("/internal/payments", json=BODY).status_code, 402)

    def test_rejects_non_positive_amount(self):
        res = client.post("/internal/payments", json={**BODY, "amountCents": 0})
        self.assertEqual(res.status_code, 422)

    def test_metrics_use_route_label(self):
        client.post("/internal/payments", json=BODY)
        self.assertIn('route="/internal/payments"', client.get("/metrics").text)
