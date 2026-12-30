# The model travels inside the image, so a new copy does not have to download it first.
FROM ghcr.io/ggml-org/llama.cpp:server
ADD --chmod=644 https://huggingface.co/ggml-org/Qwen3-0.6B-GGUF/resolve/main/Qwen3-0.6B-Q4_0.gguf /model.gguf
