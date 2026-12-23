package main

import "testing"

func TestRequestValid(t *testing.T) {
	cases := map[string]struct {
		in   request
		want bool
	}{
		"ok":        {request{[]line{{1, 2}, {2, 1}}}, true},
		"empty":     {request{}, false},
		"negative":  {request{[]line{{1, -5}}}, false},
		"duplicate": {request{[]line{{1, 1}, {1, 1}}}, false},
	}
	for name, c := range cases {
		if got := c.in.valid(); got != c.want {
			t.Errorf("%s: valid = %v, want %v", name, got, c.want)
		}
	}
}
