"""payment-service: a simulated card processor. No real payments happen."""
import asyncio
import os
import random
import uuid

from fastapi import FastAPI, HTTPException
from prometheus_client import Counter
from pydantic import BaseModel, Field

from .platform import install

DECLINE_RATE = float(os.getenv("PAYMENT_DECLINE_RATE", "0.01"))
MIN_MS = int(os.getenv("PAYMENT_MIN_LATENCY_MS", "20"))
MAX_MS = int(os.getenv("PAYMENT_MAX_LATENCY_MS", "80"))

app = FastAPI(title="payment-service")
install(app)
PAYMENTS = Counter("payments_total", "Payments processed", ["result"])


class Payment(BaseModel):
    orderRef: str = Field(min_length=1, max_length=64)
    amountCents: int = Field(gt=0)


@app.get("/readyz")
async def readyz():
    return "ok"


# Internal route: it is not exposed by the ingress.
@app.post("/internal/payments")
async def pay(payment: Payment):
    await asyncio.sleep(random.uniform(MIN_MS, MAX_MS) / 1000)
    if random.random() < DECLINE_RATE:
        PAYMENTS.labels("declined").inc()
        raise HTTPException(402, "payment declined")
    PAYMENTS.labels("approved").inc()
    return {"paymentId": str(uuid.uuid4()), "status": "approved"}
