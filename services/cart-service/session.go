package main

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"strings"
	"time"
)

type session struct {
	UserID  int   `json:"sub"`
	Expires int64 `json:"exp"`
}

// readSession checks the token that user-service signed when the user signed in.
func readSession(token string, key []byte, now time.Time) (session, bool) {
	var s session
	parts := strings.Split(token, ".")
	if len(parts) != 3 {
		return s, false
	}
	given, err := base64.RawURLEncoding.DecodeString(parts[2])
	if err != nil {
		return s, false
	}
	mac := hmac.New(sha256.New, key)
	mac.Write([]byte(parts[0] + "." + parts[1]))
	if !hmac.Equal(given, mac.Sum(nil)) {
		return s, false
	}
	body, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil || json.Unmarshal(body, &s) != nil {
		return s, false
	}
	return s, s.UserID > 0 && s.Expires > now.Unix()
}

func sessionFrom(r *http.Request, key []byte) (session, bool) {
	c, err := r.Cookie("session")
	if err != nil {
		return session{}, false
	}
	return readSession(c.Value, key, time.Now())
}
