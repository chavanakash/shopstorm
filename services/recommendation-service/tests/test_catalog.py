import unittest

import httpx
from fastapi.testclient import TestClient

from app import main

PRODUCTS = {"products": [{"id": 1, "tags": ["a"]}, {"id": 2, "tags": ["a"]}]}


class CatalogTest(unittest.TestCase):
    def use(self, handler):
        main.app.state.http = httpx.AsyncClient(transport=httpx.MockTransport(handler), base_url="http://products")

    def broken(self, request):
        raise httpx.ReadError("connection closed", request=request)

    def test_uses_the_cached_catalog_when_refresh_fails(self):
        with TestClient(main.app) as client:
            self.use(lambda r: httpx.Response(200, json=PRODUCTS))
            self.assertEqual(client.get("/api/recommendations/1").status_code, 200)
            main.app.state.cache = (float("-inf"), main.app.state.cache[1])  # expire it
            self.use(self.broken)
            self.assertEqual(client.get("/api/recommendations/1").status_code, 200)

    def test_reports_503_without_any_catalog(self):
        with TestClient(main.app) as client:
            self.use(self.broken)
            self.assertEqual(client.get("/api/recommendations/1").status_code, 503)
