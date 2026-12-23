"""payment-service: a simulated card processor. No real payments happen."""
import asyncio
import os
import random
import uuid

from fastapi import FastAPI, HTTPException
from fastapi.responses import JSONResponse
from prometheus_client import Counter
from pydantic import BaseModel, Field

from .cards import CardError, check_card, create_token, read_token
from .platform import install

AUTH_KEY = os.environ["AUTH_KEY"]
MIN_MS = int(os.getenv("PAYMENT_MIN_LATENCY_MS", "20"))
MAX_MS = int(os.getenv("PAYMENT_MAX_LATENCY_MS", "80"))

app = FastAPI(title="payment-service", docs_url=None, redoc_url=None, openapi_url=None)
install(app)
PAYMENTS = Counter("payments_total", "Payments processed", ["result"])


class Card(BaseModel):
    number: str = Field(max_length=30)
    expMonth: int
    expYear: int
    cvc: str = Field(max_length=4)


class Payment(BaseModel):
    orderRef: str = Field(min_length=1, max_length=64)
    amountCents: int = Field(gt=0)
    token: str = Field(min_length=1, max_length=1000)


@app.get("/readyz")
async def readyz():
    return "ok"


# The only public route. Card details stop here: they are not logged or stored.
@app.post("/api/payments/tokens", status_code=201)
async def tokenize(card: Card):
    try:
        digits = check_card(card.number, card.expMonth, card.expYear, card.cvc)
    except CardError as e:
        raise HTTPException(400, str(e)) from None
    return create_token(digits, AUTH_KEY)


# Internal route: it is not exposed by the ingress.
@app.post("/internal/payments")
async def pay(payment: Payment):
    card = read_token(payment.token, AUTH_KEY)
    if card is None:
        PAYMENTS.labels("invalid").inc()
        return JSONResponse({"error": "The card details have expired. Enter them again."}, 402)
    await asyncio.sleep(random.uniform(MIN_MS, MAX_MS) / 1000)
    result = {"paymentId": str(uuid.uuid4()), "brand": card["brand"], "last4": card["last4"]}
    if card["reason"]:
        PAYMENTS.labels("declined").inc()
        return JSONResponse({**result, "status": "declined", "error": card["reason"]}, 402)
    PAYMENTS.labels("approved").inc()
    return {**result, "status": "approved"}
