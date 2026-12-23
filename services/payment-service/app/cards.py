"""Test cards and signed card tokens.

The browser swaps card details for a token here, so no other service ever sees
a card number. Only test cards are accepted: a real card is refused, not stored.
"""
import base64
import hashlib
import hmac
import json
import time

TOKEN_SECONDS = 15 * 60
# number -> (brand, reason for declining, or None when approved)
TEST_CARDS = {
    "4242424242424242": ("Visa", None),
    "5555555555554444": ("Mastercard", None),
    "4000000000000002": ("Visa", "The card was declined."),
    "4000000000009995": ("Visa", "The card has insufficient funds."),
}


class CardError(ValueError):
    """A problem the shopper can fix."""


def check_card(number: str, month: int, year: int, cvc: str, now: time.struct_time | None = None) -> str:
    """Returns the bare card number, or raises CardError."""
    now = now or time.gmtime()
    digits = number.replace(" ", "").replace("-", "")
    if digits not in TEST_CARDS:
        raise CardError("Only test cards work in this demo. Try 4242 4242 4242 4242.")
    if not 1 <= month <= 12:
        raise CardError("Enter a valid expiry date.")
    if (year, month) < (now.tm_year, now.tm_mon):
        raise CardError("This card has expired.")
    if not (cvc.isascii() and cvc.isdigit() and len(cvc) == 3):
        raise CardError("Enter the 3-digit security code.")
    return digits


def _mac(body: str, key: str) -> str:
    # The prefix keeps card tokens and login sessions from being interchangeable.
    return hmac.new(key.encode(), f"card:{body}".encode(), hashlib.sha256).hexdigest()


def create_token(digits: str, key: str, now: float | None = None) -> dict:
    brand, reason = TEST_CARDS[digits]
    card = {"brand": brand, "last4": digits[-4:], "reason": reason, "exp": int(now or time.time()) + TOKEN_SECONDS}
    body = base64.urlsafe_b64encode(json.dumps(card).encode()).decode()
    return {"token": f"{body}.{_mac(body, key)}", "brand": brand, "last4": digits[-4:]}


def read_token(token: str, key: str, now: float | None = None) -> dict | None:
    body, _, mac = token.partition(".")
    if not hmac.compare_digest(mac.encode(), _mac(body, key).encode()):
        return None
    card = json.loads(base64.urlsafe_b64decode(body))
    return card if card["exp"] > (now or time.time()) else None
