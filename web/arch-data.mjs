// The parts, the steps and the setup that arch.mjs shows
export default {
 "lead": "Apps talk to one address. Behind it, copies of an open AI model come and go with the number of questions.",
 "parts": {
  "budget": {
   "at": "2 1",
   "name": "Teams and limits",
   "what": "The door counts the tokens of every team. A team that used up its share for today gets a clear no, and the others are not slowed down.",
   "code": {
    "file": "door.go",
    "line": 70,
    "lines": 8,
    "text": "if d.budget > 0 && t.Tokens >= d.budget {\n    t.Refused++\n    return \"\", http.StatusTooManyRequests, \"this team has used its tokens for today\"\n}\nif d.queue >= d.full {\n    t.Refused++\n    return \"\", http.StatusServiceUnavailable, \"too many questions at the moment, please try again\"\n}"
   }
  },
  "names": {
   "at": "3 1",
   "name": "List of copies",
   "what": "A service without an address of its own. A lookup returns every copy that is ready, and the door asks once a second.",
   "code": {
    "file": "k8s/platform.yaml",
    "line": 30,
    "lines": 1,
    "text": "spec: { clusterIP: None, selector: { app: model }, ports: [{ port: 8080 }] } # no single address: the door sees every copy"
   },
   "try": "kubectl get endpointslices -n ai"
  },
  "image": {
   "at": "4 1",
   "name": "Model image",
   "what": "The model travels inside the image. A new copy starts with it and does not download it first.",
   "code": {
    "file": "model.Dockerfile",
    "line": 2,
    "lines": 2,
    "text": "FROM ghcr.io/ggml-org/llama.cpp:server\nADD --chmod=644 https://huggingface.co/ggml-org/Qwen3-0.6B-GGUF/resolve/main/Qwen3-0.6B-Q4_0.gguf /model.gguf"
   }
  },
  "app": {
   "at": "1 2",
   "name": "Your app",
   "what": "Asks the way it would ask OpenAI. Only the address is different, and the header `X-Team` says who pays.",
   "try": "kubectl port-forward -n ai svc/door 8000:80 &\ncurl localhost:8000/v1/chat/completions -H 'X-Team: checkout' -d '{\"messages\":[{\"role\":\"user\",\"content\":\"What is a pod?\"}]}'"
  },
  "door": {
   "at": "2 2",
   "name": "Door",
   "what": "A small Go program. It gives each question to the copy with the least work, and lets nobody wait behind a long answer while another copy is free.",
   "code": {
    "file": "door.go",
    "line": 86,
    "lines": 5,
    "text": "for a, busy := range d.copies {\n    if busy < d.slots && (best == \"\" || busy < d.copies[best]) {\n        best = a\n    }\n}"
   },
   "try": "kubectl logs -n ai deploy/door"
  },
  "model": {
   "at": "4 2",
   "name": "Copies of the model",
   "what": "llama.cpp with Qwen3 0.6B, which is small enough for a processor. Each copy writes one answer at a time.",
   "code": {
    "file": "k8s/platform.yaml",
    "line": 22,
    "lines": 4,
    "text": "startupProbe: { httpGet: { path: /health, port: 8080 }, periodSeconds: 1, failureThreshold: 120 }\nreadinessProbe: { httpGet: { path: /health, port: 8080 }, periodSeconds: 3, timeoutSeconds: 3 }\nlifecycle: { preStop: { sleep: { seconds: 15 } } } # let it finish its last answer\nresources: { requests: { cpu: 900m, memory: 700Mi }, limits: { cpu: \"1\", memory: 1200Mi } }"
   },
   "try": "kubectl get pods -n ai --watch"
  },
  "numbers": {
   "at": "2 3",
   "name": "Numbers",
   "what": "Seconds until the first word, tokens and refusals for every team, ready for Prometheus.",
   "code": {
    "file": "door.go",
    "line": 208,
    "lines": 1,
    "text": "fmt.Fprintf(w, \"door_first_word_seconds_bucket{le=\\\"%g\\\"} %g\\n\", b, sum)"
   },
   "try": "kubectl get --raw /api/v1/namespaces/ai/services/door/proxy/metrics"
  },
  "scaler": {
   "at": "3 3",
   "name": "Autoscaler",
   "what": "KEDA looks at the number of questions and not at the processor. A model is always busy when it answers, so the processor says nothing about the queue.",
   "code": {
    "file": "k8s/autoscaler.yaml",
    "line": 15,
    "lines": 3,
    "text": "triggers:\n  - type: metrics-api\n    metadata: { url: http://door.ai/queue, valueLocation: questions, targetValue: \"2\" }"
   },
   "try": "kubectl get scaledobject -n ai"
  }
 },
 "links": [
  "app door",
  "door budget",
  "door names",
  "names model",
  "door model",
  "image model",
  "scaler door",
  "scaler model",
  "door numbers"
 ],
 "flows": [
  {
   "name": "Follow a question",
   "steps": [
    {
     "path": "app door",
     "say": "An app sends a question in the format of OpenAI."
    },
    {
     "path": "door budget",
     "say": "Has this team used up its tokens? Are too many questions inside? Then the door says so at once, and nobody waits for nothing.",
     "code": {
      "file": "door.go",
      "line": 74,
      "lines": 4,
      "text": "if d.queue >= d.full {\n    t.Refused++\n    return \"\", http.StatusServiceUnavailable, \"too many questions at the moment, please try again\"\n}"
     }
    },
    {
     "path": "door names",
     "say": "The door knows which copies exist, because it looks them up every second.",
     "code": {
      "file": "door.go",
      "line": 226,
      "lines": 7,
      "text": "go func() { // the copies come and go, so look them up every second\n    host, port, _ := net.SplitHostPort(cmp.Or(os.Getenv(\"MODELS\"), \"model:8080\"))\n    for ; ; time.Sleep(time.Second) {\n        ips, err := net.LookupHost(host)\n        if e, ok := err.(*net.DNSError); err != nil && !(ok && e.IsNotFound) {\n            continue\n        }"
     }
    },
    {
     "path": "door model",
     "say": "The question goes to the copy with the least work. If all are busy, it waits at the door for the first one that is free."
    },
    {
     "path": "model door app",
     "say": "The answer comes back word by word. The door notes when the first word arrives, because that is what people feel.",
     "code": {
      "file": "door.go",
      "line": 186,
      "lines": 3,
      "text": "if first == 0 {\n    first = time.Since(from).Seconds()\n}"
     }
    },
    {
     "path": "door numbers",
     "say": "Tokens and seconds are added to the team's account.",
     "code": {
      "file": "door.go",
      "line": 107,
      "lines": 2,
      "text": "t.Tokens += tokens\nt.Seconds += took"
     }
    }
   ]
  },
  {
   "name": "Follow a rush",
   "steps": [
    {
     "path": "app door",
     "say": "Six people ask at once, and there is one copy. Five of them wait."
    },
    {
     "path": "scaler door",
     "say": "Every five seconds, the autoscaler asks the door how many questions are inside.",
     "code": {
      "file": "door.go",
      "line": 242,
      "lines": 5,
      "text": "http.HandleFunc(\"GET /queue\", func(w http.ResponseWriter, _ *http.Request) { // for the autoscaler\n    d.mu.Lock()\n    defer d.mu.Unlock()\n    json.NewEncoder(w).Encode(map[string]int{\"questions\": d.queue, \"copies\": len(d.copies)})\n})"
     }
    },
    {
     "path": "scaler model",
     "say": "It wants one copy for every two questions, and never more than three.",
     "code": {
      "file": "k8s/autoscaler.yaml",
      "line": 7,
      "lines": 3,
      "text": "minReplicaCount: 1\nmaxReplicaCount: 3\npollingInterval: 5"
     }
    },
    {
     "path": "image model",
     "say": "Two more copies start. The model is already in the image."
    },
    {
     "path": "names model",
     "say": "As soon as a new copy is ready, it appears in the list, and the door gives it the next question."
    },
    {
     "path": "scaler model",
     "say": "After a quiet minute the extra copies go away. Each one finishes its last answer first.",
     "code": {
      "file": "k8s/platform.yaml",
      "line": 24,
      "lines": 1,
      "text": "lifecycle: { preStop: { sleep: { seconds: 15 } } } # let it finish its last answer"
     }
    }
   ]
  }
 ],
 "setup": [
  {
   "has": "app",
   "say": "Get the code. You need docker, kind, kubectl, and four processor cores for three copies.",
   "run": "git clone https://github.com/githubajaydhage/ai-model-platform\ncd ai-model-platform"
  },
  {
   "has": "image",
   "say": "Build two images: the door, and the model with everything in it.",
   "run": "docker build -t door:demo .\ndocker build -t model:demo -f model.Dockerfile ."
  },
  {
   "has": "",
   "say": "Start a cluster and put the images into it.",
   "run": "kind create cluster --wait 90s\nkind load docker-image door:demo model:demo"
  },
  {
   "has": "scaler",
   "say": "Install KEDA, the autoscaler.",
   "run": "kubectl apply --server-side -f https://github.com/kedacore/keda/releases/download/v2.21.2/keda-2.21.2.yaml\nkubectl wait -n keda --for=condition=Available deploy --all --timeout=240s"
  },
  {
   "has": "door model names budget numbers",
   "say": "Start the platform.",
   "run": "kubectl apply -f k8s/platform.yaml -f k8s/autoscaler.yaml\nkubectl rollout status -n ai deploy/model"
  },
  {
   "has": "app door",
   "say": "Ask something.",
   "run": "kubectl port-forward -n ai svc/door 8000:80 &\ncurl localhost:8000/v1/chat/completions -d '{\"messages\":[{\"role\":\"user\",\"content\":\"What is a pod?\"}]}'"
  }
 ],
 "real": [
  "With GPUs, change the image to vLLM or a bigger model and set the price of your machine on this page. The door and the autoscaler stay the same.",
  "The door keeps its counts in memory. For budgets that survive a restart, read the numbers from Prometheus or put them in a database.",
  "Put a login in front of the door. The header `X-Team` is only a name and not a proof."
 ],
 "repo": "ai-model-platform",
 "commit": "56e7d7be9534"
};
