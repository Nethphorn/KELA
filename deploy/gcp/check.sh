#!/usr/bin/env bash
# On the VM: is every KELA service up and answering?   sudo bash /opt/kela/deploy/gcp/check.sh
set -uo pipefail
cd /opt/kela
set -a; . ./.env; set +a
ok() { printf '  %-28s %s\n' "$1" "$2"; }

for s in kela-gemma kela-speech kela-qwen-asr kela-web caddy; do ok "$s" "$(systemctl is-active $s)"; done
echo
ok "gemma   :8200/health"   "$(curl -s -m 5 127.0.0.1:8200/health || echo DOWN)"
ok "speech  :8100/v1/health" "$(curl -s -m 5 127.0.0.1:8100/v1/health || echo DOWN)"
ok "qwen-asr:8101/v1/health" "$(curl -s -m 5 127.0.0.1:8101/v1/health || echo DOWN)"
ok "web     :8000"          "$(curl -s -m 5 -o /dev/null -w '%{http_code}' 127.0.0.1:8000/api/courses/1)"
echo
echo "Tutor reply (Gemma, through the app):"
curl -s -m 60 127.0.0.1:8000/api/tutor -H 'Content-Type: application/json' -d '{"mode":"hint","questionId":"1-01","hintLevel":1,"lang":"km"}' | head -c 400; echo
echo
echo "Device API over HTTPS (what the ESP32 calls):"
curl -s -m 20 "https://$KELA_DOMAIN/api/device/lessons" -H "X-Device-Key: $DEVICE_KEY" | head -c 300; echo
curl -s -m 60 -o /tmp/say.pcm -w '  /api/device/say -> %{http_code}, %{size_download} bytes of 16 kHz audio\n' \
  "https://$KELA_DOMAIN/api/device/say" -H "X-Device-Key: $DEVICE_KEY" -H 'Content-Type: application/json' -d '{"text":"សួស្តី"}'
command -v nvidia-smi >/dev/null && { echo; nvidia-smi --query-gpu=memory.used,memory.total,utilization.gpu --format=csv; }
