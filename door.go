// The front door of the models. It sends each question to the least busy copy, counts what every team uses,
// and keeps the promise about waiting: a full queue says "try again" at once and does not let people wait for nothing.
package main

import (
	"bufio"
	"bytes"
	"cmp"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"os"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
)

type team struct {
	Answers, Tokens, Refused int
	Seconds                  float64
}

type door struct {
	mu     sync.Mutex
	copies map[string]int // address of a copy and how many answers it is writing
	queue  int            // questions inside, waiting or being answered
	full   int            // more than this many are sent away
	slots  int            // answers one copy writes at the same time
	budget int            // tokens a team may use in a day, 0 for no limit
	teams  map[string]*team
	first  []float64 // seconds to the first word, one per bucket below
	day    int
	freed  *sync.Cond
}

var buckets = []float64{0.25, 0.5, 1, 2, 4, 8, 16, 32}

func newDoor(full, slots, budget int) *door {
	d := &door{copies: map[string]int{}, full: full, slots: slots, budget: budget, teams: map[string]*team{}, first: make([]float64, len(buckets)+1), day: time.Now().YearDay()}
	d.freed = sync.NewCond(&d.mu)
	return d
}

// see replaces the list of copies. Answers that are being written keep their count.
func (d *door) see(addresses []string) {
	d.mu.Lock()
	defer d.mu.Unlock()
	now := map[string]int{}
	for _, a := range addresses {
		now[a] = d.copies[a]
	}
	d.copies = now
	d.freed.Broadcast()
}

// enter waits for a free place at the least busy copy. It says why if there is none to wait for.
func (d *door) enter(ctx context.Context, name string) (copy string, refused int, why string) {
	d.mu.Lock()
	defer d.mu.Unlock()
	if today := time.Now().YearDay(); today != d.day {
		d.day, d.teams = today, map[string]*team{}
	}
	t := d.team(name)
	if d.budget > 0 && t.Tokens >= d.budget {
		t.Refused++
		return "", http.StatusTooManyRequests, "this team has used its tokens for today"
	}
	if d.queue >= d.full {
		t.Refused++
		return "", http.StatusServiceUnavailable, "too many questions at the moment, please try again"
	}
	d.queue++
	defer context.AfterFunc(ctx, d.freed.Broadcast)()
	for {
		if ctx.Err() != nil {
			d.queue--
			return "", 499, "the caller went away"
		}
		best := ""
		for a, busy := range d.copies {
			if busy < d.slots && (best == "" || busy < d.copies[best]) {
				best = a
			}
		}
		if best != "" {
			d.copies[best]++
			return best, 0, ""
		}
		d.freed.Wait()
	}
}

func (d *door) leave(copy, name string, tokens int, first, took float64) {
	d.mu.Lock()
	defer d.mu.Unlock()
	d.queue--
	if _, there := d.copies[copy]; there {
		d.copies[copy]--
	}
	t := d.team(name)
	t.Tokens += tokens
	t.Seconds += took
	if first > 0 {
		t.Answers++
		at, found := slices.BinarySearch(buckets, first)
		_ = found
		d.first[at]++
	}
	d.freed.Signal()
}

func (d *door) team(name string) *team {
	if d.teams[name] == nil {
		d.teams[name] = &team{}
	}
	return d.teams[name]
}

func (d *door) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	from, name := time.Now(), cmp.Or(r.Header.Get("X-Team"), "nobody")
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 1<<20))
	var question map[string]any
	if err != nil || json.Unmarshal(body, &question) != nil {
		http.Error(w, `{"error":"this is not a question in the OpenAI format"}`, http.StatusBadRequest)
		return
	}
	wanted := question["stream"] == true
	question["stream"], question["stream_options"] = true, map[string]any{"include_usage": true} // to see the first word and the number of tokens
	body, _ = json.Marshal(question)
	copy, refused, why := d.enter(r.Context(), name)
	if refused != 0 {
		w.Header().Set("Retry-After", "5")
		http.Error(w, fmt.Sprintf(`{"error":%q}`, why), refused)
		return
	}
	tokens, first := 0, 0.0
	defer func() { d.leave(copy, name, tokens, first, time.Since(from).Seconds()) }()
	req, _ := http.NewRequestWithContext(r.Context(), "POST", "http://"+copy+"/v1/chat/completions", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		http.Error(w, `{"error":"the model stopped, please try again"}`, http.StatusBadGateway)
		return
	}
	defer res.Body.Close()
	if res.StatusCode != 200 {
		w.WriteHeader(res.StatusCode)
		io.Copy(w, res.Body)
		return
	}
	if wanted {
		w.Header().Set("Content-Type", "text/event-stream")
	}
	var text strings.Builder
	lines := bufio.NewScanner(res.Body)
	lines.Buffer(nil, 1<<20)
	for lines.Scan() {
		line := lines.Text()
		if wanted {
			fmt.Fprintln(w, line)
			http.NewResponseController(w).Flush()
		}
		var part struct {
			Choices []struct {
				Delta struct {
					Content string `json:"content"`
				} `json:"delta"`
			} `json:"choices"`
			Usage *struct {
				Total int `json:"total_tokens"`
			} `json:"usage"`
		}
		if json.Unmarshal([]byte(strings.TrimPrefix(line, "data: ")), &part) != nil {
			continue
		}
		if part.Usage != nil {
			tokens = part.Usage.Total
		}
		if len(part.Choices) > 0 && part.Choices[0].Delta.Content != "" {
			if first == 0 {
				first = time.Since(from).Seconds()
			}
			text.WriteString(part.Choices[0].Delta.Content)
		}
	}
	if !wanted {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]any{"object": "chat.completion", "choices": []any{map[string]any{"index": 0, "finish_reason": "stop", "message": map[string]string{"role": "assistant", "content": text.String()}}}, "usage": map[string]int{"total_tokens": tokens}})
	}
}

func (d *door) metrics(w http.ResponseWriter, _ *http.Request) {
	d.mu.Lock()
	defer d.mu.Unlock()
	fmt.Fprintf(w, "door_queue %d\ndoor_copies %d\n", d.queue, len(d.copies))
	for name, t := range d.teams {
		fmt.Fprintf(w, "door_answers_total{team=%q} %d\ndoor_tokens_total{team=%q} %d\ndoor_refused_total{team=%q} %d\n", name, t.Answers, name, t.Tokens, name, t.Refused)
	}
	sum := 0.0
	for i, b := range buckets {
		sum += d.first[i]
		fmt.Fprintf(w, "door_first_word_seconds_bucket{le=\"%g\"} %g\n", b, sum)
	}
	fmt.Fprintf(w, "door_first_word_seconds_bucket{le=\"+Inf\"} %g\n", sum+d.first[len(buckets)])
}

func number(name string, normal int) int {
	if n, err := strconv.Atoi(os.Getenv(name)); err == nil {
		return n
	}
	return normal
}

func main() {
	if len(os.Args) == 4 && os.Args[1] == "ask" {
		ask(os.Args[2], os.Args[3])
		return
	}
	d := newDoor(number("FULL", 32), number("SLOTS", 1), number("TOKENS_PER_DAY", 0))
	go func() { // the copies come and go, so look them up every second
		host, port, _ := net.SplitHostPort(cmp.Or(os.Getenv("MODELS"), "model:8080"))
		for ; ; time.Sleep(time.Second) {
			ips, err := net.LookupHost(host)
			if e, ok := err.(*net.DNSError); err != nil && !(ok && e.IsNotFound) {
				continue
			}
			for i := range ips {
				ips[i] = net.JoinHostPort(ips[i], port)
			}
			d.see(ips)
		}
	}()
	http.Handle("POST /v1/chat/completions", d)
	http.HandleFunc("GET /metrics", d.metrics)
	http.HandleFunc("GET /healthz", func(w http.ResponseWriter, _ *http.Request) { fmt.Fprintln(w, "ok") })
	http.HandleFunc("GET /queue", func(w http.ResponseWriter, _ *http.Request) { // for the autoscaler
		d.mu.Lock()
		defer d.mu.Unlock()
		json.NewEncoder(w).Encode(map[string]int{"questions": d.queue, "copies": len(d.copies)})
	})
	slog.Info("ready")
	slog.Error("server", "error", http.ListenAndServe(":8000", nil))
	os.Exit(1)
}
