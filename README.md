# AI model platform

**Results: https://githubajaydhage.github.io/ai-model-platform/**

AI features are often slow at the worst moment, and nobody can say what an answer costs. This is a small platform that answers both questions: an open model on Kubernetes, a front door that shares the questions out, and an autoscaler that watches the queue.

## Architecture

Apps talk to one address. Behind it, copies of an open AI model come and go with the number of questions. On the page you can click through the same map, with the code behind every part: https://githubajaydhage.github.io/ai-model-platform/#architecture

```mermaid
flowchart LR
  budget["Teams and limits"]
  names["List of copies"]
  image["Model image"]
  app["Your app"]
  door["Door"]
  model["Copies of the model"]
  numbers["Numbers"]
  scaler["Autoscaler"]
  app --> door
  door --> budget
  door --> names
  names --> model
  door --> model
  image --> model
  scaler --> door
  scaler --> model
  door --> numbers
```

**Follow a question, step by step**

1. An app sends a question in the format of OpenAI.
2. Has this team used up its tokens? Are too many questions inside? Then the door says so at once, and nobody waits for nothing.
3. The door knows which copies exist, because it looks them up every second.
4. The question goes to the copy with the least work. If all are busy, it waits at the door for the first one that is free.
5. The answer comes back word by word. The door notes when the first word arrives, because that is what people feel.
6. Tokens and seconds are added to the team's account.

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
