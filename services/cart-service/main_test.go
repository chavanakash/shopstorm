package main

import "testing"

func TestItemValid(t *testing.T) {
	for _, c := range []struct {
		in   item
		want bool
	}{{item{1, 1}, true}, {item{1, 20}, true}, {item{1, 21}, false}, {item{1, 0}, false}, {item{0, 1}, false}} {
		if got := c.in.valid(); got != c.want {
			t.Errorf("%+v valid = %v, want %v", c.in, got, c.want)
		}
	}
}

func TestToItemsSortsAndSkipsGarbage(t *testing.T) {
	got := toItems(map[string]string{"3": "1", "1": "2", "x": "9"})
	if len(got) != 2 || got[0] != (item{1, 2}) || got[1] != (item{3, 1}) {
		t.Fatalf("unexpected items: %v", got)
	}
}
