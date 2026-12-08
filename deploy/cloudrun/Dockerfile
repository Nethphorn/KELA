# KELA on Google Cloud Run with one NVIDIA L4: web app + Gemma tutor (Ollama) + Qwen3 Khmer ASR + Khmer TTS
# in one container, so the services talk over 127.0.0.1 exactly like on the Windows PC.
# Models are baked into the image: a cold start only loads them from disk, nothing is downloaded.
# Built by deploy/cloudrun/deploy.ps1 (Cloud Build), not on this PC.

FROM ollama/ollama:latest AS ollama

FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-venv ffmpeg curl ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# Ollama binary + its bundled CUDA libraries. Cloud Run provides the NVIDIA driver.
COPY --from=ollama /usr/bin/ollama /usr/bin/ollama
COPY --from=ollama /usr/lib/ollama /usr/lib/ollama

# Python for ASR + TTS (same versions as .venv-qwenasr / .venv-tts on the PC).
RUN python3 -m venv /opt/py && /opt/py/bin/pip install --no-cache-dir --upgrade pip \
    && /opt/py/bin/pip install --no-cache-dir torch==2.6.0 torchaudio==2.6.0 --index-url https://download.pytorch.org/whl/cu124 \
    && /opt/py/bin/pip install --no-cache-dir qwen-asr==0.0.6 onnxruntime==1.23.2 huggingface_hub numpy soundfile

ARG GEMMA_MODEL=gemma3:4b
ARG QWEN_ASR_MODEL=seanghay/Qwen3-ASR-0.6B-Khmer
ARG TTS_MODEL_ID=sengtha/khmer-tts-female-v2
ENV OLLAMA_MODELS=/models/ollama HF_HOME=/models/hf \
    GEMMA_MODEL=${GEMMA_MODEL} QWEN_ASR_MODEL=${QWEN_ASR_MODEL} TTS_MODEL_ID=${TTS_MODEL_ID}

# Bake the models into the image.
RUN (ollama serve >/tmp/ollama.log 2>&1 &) && sleep 5 && ollama pull "$GEMMA_MODEL"
RUN /opt/py/bin/python -c "from huggingface_hub import snapshot_download as s; import os; \
s(os.environ['QWEN_ASR_MODEL']); s(os.environ['TTS_MODEL_ID'], allow_patterns=['tts_meta.json','khmer_tts_v3.onnx'])"

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY . .
RUN sed -i 's/\r$//' deploy/cloudrun/start.sh && chmod +x deploy/cloudrun/start.sh && mkdir -p var

ENV NODE_ENV=production HOST=0.0.0.0 HF_HUB_OFFLINE=1 QWEN_ASR_DEVICE=cuda OLLAMA_KEEP_ALIVE=-1
CMD ["deploy/cloudrun/start.sh"]
