package main

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

// A model that writes two words, slowly
func model(t *testing.T, busy *atomic.Int32, most *atomic.Int32) string {
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if n := busy.Add(1); n > most.Load() {
			most.Store(n)
		}
		defer busy.Add(-1)
		for _, word := range []string{"Hello", " you"} {
			time.Sleep(20 * time.Millisecond)
			fmt.Fprintf(w, "data: {\"choices\":[{\"delta\":{\"content\":%q}}]}\n\n", word)
			w.(http.Flusher).Flush()
		}
		fmt.Fprint(w, "data: {\"choices\":[],\"usage\":{\"total_tokens\":12}}\n\ndata: [DONE]\n\n")
	}))
	t.Cleanup(s.Close)
	return strings.TrimPrefix(s.URL, "http://")
}

func send(d *door, stream string) *httptest.ResponseRecorder {
	r := httptest.NewRequest("POST", "/v1/chat/completions", strings.NewReader(`{"messages":[]`+stream+`}`))
	r.Header.Set("X-Team", "red")
	w := httptest.NewRecorder()
	d.ServeHTTP(w, r)
	return w
}

func TestAnswers(t *testing.T) {
	var busy, most atomic.Int32
	d := newDoor(8, 1, 0)
	d.see([]string{model(t, &busy, &most)})
	if got := send(d, "").Body.String(); !strings.Contains(got, `"content":"Hello you"`) || !strings.Contains(got, `"total_tokens":12`) {
		t.Error("whole answer:", got)
	}
	if got := send(d, `,"stream":true`).Body.String(); !strings.Contains(got, "data: [DONE]") {
		t.Error("streamed answer:", got)
	}
	if x := d.team("red"); x.Answers != 2 || x.Tokens != 24 || d.queue != 0 {
		t.Errorf("counted %+v, queue %d", x, d.queue)
	}
	w := httptest.NewRecorder()
	d.metrics(w, nil)
	if b, _ := io.ReadAll(w.Body); !strings.Contains(string(b), `door_tokens_total{team="red"} 24`) {
		t.Error(string(b))
	}
}

func TestNoCopyGetsMoreThanItCanWrite(t *testing.T) {
	var busyA, busyB, mostA, mostB atomic.Int32
	d := newDoor(20, 1, 0)
	d.see([]string{model(t, &busyA, &mostA), model(t, &busyB, &mostB)})
	done := make(chan int, 10)
	for range 10 {
		go func() { done <- send(d, "").Code }()
	}
	for range 10 {
		if code := <-done; code != 200 {
			t.Error("status", code)
		}
	}
	if mostA.Load() != 1 || mostB.Load() != 1 {
		t.Error("most at once:", mostA.Load(), mostB.Load())
	}
}

func TestSaysNoAtOnce(t *testing.T) {
	d := newDoor(1, 1, 0) // no copies yet, so the first question waits
	ctx, stop := context.WithCancel(context.Background())
	left := make(chan int)
	go func() { _, code, _ := d.enter(ctx, "blue"); left <- code }()
	for d.mu.Lock(); d.queue == 0; d.mu.Lock() {
		d.mu.Unlock()
		time.Sleep(time.Millisecond)
	}
	d.mu.Unlock()
	if w := send(d, ""); w.Code != 503 || w.Header().Get("Retry-After") == "" {
		t.Error("a full queue answers", w.Code)
	}
	stop()
	if code := <-left; code != 499 || d.queue != 0 {
		t.Error("left with", code, "queue", d.queue)
	}
	d = newDoor(5, 1, 10)
	d.team("red").Tokens = 10
	if w := send(d, ""); w.Code != 429 {
		t.Error("a team over its limit gets", w.Code)
	}
}
