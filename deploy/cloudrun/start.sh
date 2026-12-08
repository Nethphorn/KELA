#!/usr/bin/env bash
# Container entry point: start the model servers, wait until they are ready, then run the web app on $PORT.
# Cloud Run sends traffic only once $PORT is open, so the first request never hits a half-loaded model.
set -uo pipefail
cd /app

ollama serve &
(cd speech && /opt/py/bin/python tts_server.py --port 8100) &
/opt/py/bin/python speech/qwen_asr_server.py --port 8101 &

wait_port() {  # $1 port, $2 name
  for _ in $(seq 1 240); do
    if (exec 3<>/dev/tcp/127.0.0.1/"$1") 2>/dev/null; then echo "$2 ready on :$1"; return 0; fi
    sleep 1
  done
  echo "WARNING: $2 did not open :$1 in 240 s"
}
wait_port 11434 Ollama
# Load Gemma into GPU memory now (keep_alive -1 = never unload) instead of on the first question.
curl -s http://127.0.0.1:11434/api/generate -d "{\"model\":\"$GEMMA_MODEL\",\"keep_alive\":-1}" >/dev/null && echo "Gemma loaded"
wait_port 8100 TTS
wait_port 8101 ASR

exec node server.js
