#!/usr/bin/env bash
# Step 3 (on the VM, as root): install drivers, Python environments, Node, Caddy and the 4 KELA services.
#   gcloud compute ssh kela --zone asia-southeast1-b -- sudo bash /opt/kela/deploy/gcp/setup-vm.sh
# Safe to run again. On a GPU VM the first run installs the NVIDIA driver and reboots; run it once more after that.
set -euo pipefail
APP=/opt/kela
cd "$APP"
[[ -f .env ]] || { echo "No $APP/.env: run deploy/gcp/push.sh from your Mac first"; exit 1; }
set -a; . ./.env; set +a
: "${KELA_DOMAIN:?set KELA_DOMAIN in .env.cloud}"
export DEBIAN_FRONTEND=noninteractive

echo "== system packages"
apt-get update -qq
apt-get install -y -qq ffmpeg libsndfile1 git curl ca-certificates build-essential python3 debian-keyring debian-archive-keyring apt-transport-https gnupg >/dev/null

HAS_GPU=0
if lspci | grep -qi nvidia; then
  HAS_GPU=1
  if ! command -v nvidia-smi >/dev/null || ! nvidia-smi >/dev/null 2>&1; then
    echo "== NVIDIA driver (Google's installer). The VM reboots when done: then run this script again."
    curl -fsSL https://storage.googleapis.com/compute-gpu-installation-us/installer/latest/cuda_installer.pyz -o /root/cuda_installer.pyz
    python3 /root/cuda_installer.pyz install_driver
    exit 0
  fi
  nvidia-smi --query-gpu=name,memory.total,driver_version --format=csv
fi
DEVICE=$([[ $HAS_GPU == 1 ]] && echo cuda || echo cpu)

echo "== Node.js 22, uv, Caddy"
if ! command -v node >/dev/null || [[ $(node -p 'process.versions.node.split(".")[0]') -lt 22 ]]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash - >/dev/null
  apt-get install -y -qq nodejs >/dev/null
fi
command -v uv >/dev/null || { curl -LsSf https://astral.sh/uv/install.sh | env UV_INSTALL_DIR=/usr/local/bin sh; }
if ! command -v caddy >/dev/null; then
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/gpg.key | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -qq && apt-get install -y -qq caddy >/dev/null
fi

id kela >/dev/null 2>&1 || useradd --system --home "$APP" --shell /usr/sbin/nologin kela
export UV_CACHE_DIR=/var/cache/uv UV_PYTHON_INSTALL_DIR=/opt/uv-python

echo "== speech vendor code (Omnilingual-ASR-Khm @ 219e43a)"
if [[ ! -d speech/vendor/Omnilingual-ASR-Khm/.git ]]; then
  git clone -q https://github.com/NDarayut/Omnilingual-ASR-Khm speech/vendor/Omnilingual-ASR-Khm
fi
git -C speech/vendor/Omnilingual-ASR-Khm checkout -q 219e43a

echo "== .venv-speech (CTC ASR + Khmer TTS)"
[[ -x .venv-speech/bin/python ]] || uv venv -q --python 3.12 .venv-speech
if [[ $HAS_GPU == 1 ]]; then   # fairseq2 is compiled against one exact torch + CUDA build: take both from the matching indexes
  uv pip install -q --python .venv-speech/bin/python --index-strategy unsafe-best-match \
    --index-url https://download.pytorch.org/whl/cu126 \
    --extra-index-url https://fair.pkg.atmeta.com/fairseq2/whl/pt2.9.1/cu126 \
    --extra-index-url https://pypi.org/simple -r speech/requirements.txt
else
  uv pip install -q --python .venv-speech/bin/python --index-strategy unsafe-best-match \
    --index-url https://download.pytorch.org/whl/cpu \
    --extra-index-url https://fair.pkg.atmeta.com/fairseq2/whl/pt2.9.1/cpu \
    --extra-index-url https://pypi.org/simple -r speech/requirements.txt
fi
uv pip install -q --python .venv-speech/bin/python --no-deps omnilingual-asr==0.1.0

echo "== .venv-qwenasr (Qwen3-ASR Khmer)"
[[ -x .venv-qwenasr/bin/python ]] || uv venv -q --python 3.12 .venv-qwenasr
uv pip install -q --python .venv-qwenasr/bin/python qwen-asr==0.0.6

echo "== .venv-gemma (fine-tuned Gemma 4 tutor)"
[[ -x .venv-gemma/bin/python ]] || uv venv -q --python 3.12 .venv-gemma
uv pip install -q --python .venv-gemma/bin/python torch "transformers==5.22.1" "accelerate==1.12.0"

echo "== Node app"
npm ci --omit=dev --no-audit --no-fund >/dev/null

mkdir -p var .cache/hf
chown -R kela:kela "$APP"
chmod 600 .env

echo "== services"
cat > /etc/kela-device.env <<EOF
SPEECH_DEVICE=$DEVICE
QWEN_ASR_DEVICE=$DEVICE
EOF
cp deploy/gcp/systemd/*.service /etc/systemd/system/
sed "s/{\$KELA_DOMAIN}/$KELA_DOMAIN/" deploy/gcp/Caddyfile > /etc/caddy/Caddyfile
systemctl daemon-reload
systemctl enable --now kela-gemma kela-speech kela-qwen-asr
systemctl enable kela-web && systemctl restart kela-web
systemctl restart caddy

echo
echo "Done. The models load for 1-3 minutes (first start also downloads ~3 GB from Hugging Face)."
echo "Watch:  sudo journalctl -fu kela-gemma -u kela-speech -u kela-qwen-asr -u kela-web"
echo "Check:  sudo bash $APP/deploy/gcp/check.sh"
echo "Open:   https://$KELA_DOMAIN"
