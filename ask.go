package main

import (
	"bufio"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"
)

var questions = []string{"Why is the sky blue?", "What does a load balancer do?", "Give me a name for a coffee shop.", "How do I boil an egg?", "What is Kubernetes?", "Write one sentence about the sea.", "Why do cats purr?", "What is a good breakfast?"}

type asked struct {
	At     float64 `json:"at"`     // seconds since the start
	First  float64 `json:"first"`  // seconds to the first word
	Took   float64 `json:"took"`   // seconds to the last one
	Tokens int     `json:"tokens"` // all tokens, question and answer
	Status int     `json:"status"`
}

// ask plays people who ask one question after the other. The plan "1:40,6:120" is one person for 40 seconds, then six for 120.
func ask(url, plan string) {
	var all []asked
	var mu sync.Mutex
	var wait sync.WaitGroup
	start, n := time.Now(), 0
	for _, step := range strings.Split(plan, ",") {
		var people, seconds int
		fmt.Sscanf(step, "%d:%d", &people, &seconds)
		end := time.Now().Add(time.Duration(seconds) * time.Second)
		for range people {
			n++
			at := n
			wait.Go(func() {
				time.Sleep(time.Duration(at%7) * 150 * time.Millisecond) // people don't start in step
				for ; time.Now().Before(end); at++ {
					a := one(url, questions[at%len(questions)], start)
					mu.Lock()
					all = append(all, a)
					mu.Unlock()
					time.Sleep(500 * time.Millisecond)
				}
			})
		}
		time.Sleep(time.Until(end))
	}
	wait.Wait()
	json.NewEncoder(os.Stdout).Encode(all)
}

func one(url, question string, start time.Time) (a asked) {
	from := time.Now()
	a.At = from.Sub(start).Seconds()
	body, _ := json.Marshal(map[string]any{"messages": []any{map[string]string{"role": "system", "content": "Answer in one short sentence."}, map[string]string{"role": "user", "content": question}}, "max_tokens": 48, "stream": true, "temperature": 0.2})
	req, _ := http.NewRequest("POST", url, strings.NewReader(string(body)))
	req.Header.Set("X-Team", "demo")
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return a
	}
	defer res.Body.Close()
	a.Status = res.StatusCode
	for lines := bufio.NewScanner(res.Body); lines.Scan(); {
		var part struct {
			Choices []struct{ Delta struct{ Content string } }
			Usage   *struct {
				Total int `json:"total_tokens"`
			}
		}
		if json.Unmarshal([]byte(strings.TrimPrefix(lines.Text(), "data: ")), &part) != nil {
			continue
		}
		if a.First == 0 && len(part.Choices) > 0 && part.Choices[0].Delta.Content != "" {
			a.First = time.Since(from).Seconds()
		}
		if part.Usage != nil {
			a.Tokens = part.Usage.Total
		}
	}
	a.Took = time.Since(from).Seconds()
	return a
}
