"""Cross-cutting concerns: latency metrics and the liveness probe."""
import time

from fastapi import FastAPI, Request, Response
from prometheus_client import CONTENT_TYPE_LATEST, Histogram, generate_latest

DURATION = Histogram(
    "http_request_duration_seconds",
    "HTTP request latency",
    ["method", "route", "status"],
    buckets=(0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5),
)
UNTRACKED = {"/healthz", "/readyz", "/metrics"}


def install(app: FastAPI) -> None:
    @app.middleware("http")
    async def observe(request: Request, call_next):
        start = time.perf_counter()
        status = 500
        try:
            response = await call_next(request)
            status = response.status_code
            return response
        finally:
            if request.url.path not in UNTRACKED:
                route = request.scope.get("route")
                DURATION.labels(
                    request.method, getattr(route, "path", "unmatched"), status
                ).observe(time.perf_counter() - start)

    @app.get("/healthz")
    async def healthz():
        return "ok"

    @app.get("/metrics")
    async def metrics():
        return Response(generate_latest(), media_type=CONTENT_TYPE_LATEST)
