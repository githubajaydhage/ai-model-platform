# AI model platform

**Results: https://githubajaydhage.github.io/ai-model-platform/**

AI features are often slow at the worst moment, and nobody can say what an answer costs. This is a small platform that answers both questions: an open model on Kubernetes, a front door that shares the questions out, and an autoscaler that watches the queue.

## What is inside

| | |
|---|---|
| `door.go` | The front door. Speaks the OpenAI format, gives each question to the least busy copy, says "try again" at once when it is full, counts answers and tokens for every team, and can limit them |
| `k8s/platform.yaml` | The model, the door and their addresses |
| `k8s/autoscaler.yaml` | One copy for every two questions inside, between one and three |
| `demo.mjs`, `ask.go` | The measurement: one person, then six at once, then one again. Twice, with one copy and with the autoscaler |

## Why not simply a Kubernetes service in front

A service hands out connections without looking. One copy gets three questions, another one none. A model needs seconds for each answer, so that hurts. The door knows what each copy is doing.

## Why not scale on the processor

A model uses its processor or GPU fully from the first question on. The load looks the same with one person and with twenty. The queue tells the truth.

## Run it

```
kind create cluster
docker build -t door:demo . && docker build -t model:demo -f model.Dockerfile .
kind load docker-image door:demo model:demo
kubectl apply --server-side -f https://github.com/kedacore/keda/releases/download/v2.21.2/keda-2.21.2.yaml
node demo.mjs
```

The model is Qwen3 0.6B. It fits on a processor, so the test runs for free in GitHub Actions. For a bigger model on GPUs, change the image, ask for `nvidia.com/gpu`, and raise `SLOTS`: a GPU writes many answers at the same time.

The numbers for each team are at `/metrics` for Prometheus.
