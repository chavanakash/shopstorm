"""recommendation-service: suggests products that share the most tags."""
import asyncio
import logging
import os
import time
from contextlib import asynccontextmanager

import httpx
from fastapi import FastAPI, HTTPException

from .platform import install

PRODUCT_URL = os.getenv("PRODUCT_SERVICE_URL", "http://product-service:8080")
CACHE_SECONDS = 10


@asynccontextmanager
async def lifespan(app: FastAPI):
    async with httpx.AsyncClient(base_url=PRODUCT_URL, timeout=2) as client:
        app.state.http = client
        app.state.cache = (0.0, [])
        app.state.lock = asyncio.Lock()
        yield


app = FastAPI(title="recommendation-service", lifespan=lifespan)
install(app)


def rank(products: list[dict], product_id: int, limit: int = 3) -> list[dict]:
    """Order other products by Jaccard similarity of their tags."""
    target = next((p for p in products if p["id"] == product_id), None)
    if target is None:
        raise KeyError(product_id)
    tags = set(target["tags"])

    def score(p: dict) -> float:
        other = set(p["tags"])
        return len(tags & other) / (len(tags | other) or 1)

    others = [p for p in products if p["id"] != product_id]
    return sorted(others, key=lambda p: (-score(p), p["id"]))[:limit]


async def catalog() -> list[dict]:
    """Returns the cached catalog, refreshed by one request at a time.

    If the refresh fails, the old catalog is used: slightly stale suggestions
    are better than none while product-service restarts.
    """
    async with app.state.lock:
        fetched, products = app.state.cache
        if products and time.monotonic() - fetched <= CACHE_SECONDS:
            return products
        try:
            res = await app.state.http.get("/api/products")
            res.raise_for_status()
            products = res.json()["products"]
        except httpx.HTTPError as e:
            if not products:
                raise
            logging.warning("catalog refresh failed, using the cached copy: %r", e)
            # Try again in a second rather than on every request.
            app.state.cache = (time.monotonic() - CACHE_SECONDS + 1, products)
            return products
        app.state.cache = (time.monotonic(), products)
        return products


# Readiness does not depend on product-service: one slow dependency must not
# take every downstream service out of rotation as well.
@app.get("/readyz")
async def readyz():
    return "ok"


@app.get("/api/recommendations/{product_id}")
async def recommendations(product_id: int):
    try:
        return {"recommendations": rank(await catalog(), product_id)}
    except KeyError:
        raise HTTPException(404, "product not found") from None
    except httpx.HTTPError:
        raise HTTPException(503, "catalog unavailable") from None
