package main

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"testing"
	"time"
)

func token(payload, key string) string {
	data := "e30." + base64.RawURLEncoding.EncodeToString([]byte(payload))
	mac := hmac.New(sha256.New, []byte(key))
	mac.Write([]byte(data))
	return data + "." + base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
}

func TestReadSession(t *testing.T) {
	now := time.Unix(1000, 0)
	good := token(`{"sub":7,"role":"guest","exp":2000}`, "key")
	if s, ok := readSession(good, []byte("key"), now); !ok || s.UserID != 7 {
		t.Fatalf("valid session refused: %+v %v", s, ok)
	}
	for name, bad := range map[string]string{
		"wrong key": token(`{"sub":7,"exp":2000}`, "other"),
		"expired":   token(`{"sub":7,"exp":1000}`, "key"),
		"no user":   token(`{"exp":2000}`, "key"),
		"unsigned":  "e30.eyJzdWIiOjd9.",
		"empty":     "",
	} {
		if _, ok := readSession(bad, []byte("key"), now); ok {
			t.Errorf("%s: accepted", name)
		}
	}
}
