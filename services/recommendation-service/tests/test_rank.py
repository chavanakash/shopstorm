import unittest

from app.main import rank

PRODUCTS = [
    {"id": 1, "tags": ["audio", "wireless"]},
    {"id": 2, "tags": ["kitchen"]},
    {"id": 3, "tags": ["audio", "wireless"]},
    {"id": 4, "tags": ["audio"]},
]


class RankTest(unittest.TestCase):
    def test_orders_by_shared_tags_and_excludes_self(self):
        self.assertEqual([p["id"] for p in rank(PRODUCTS, 1)], [3, 4, 2])

    def test_unknown_product(self):
        with self.assertRaises(KeyError):
            rank(PRODUCTS, 99)
