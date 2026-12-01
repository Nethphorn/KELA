#!/usr/bin/env bash
# Step 2 (on your Mac): copy the app, the models and .env.cloud to the VM. Resumable: just run it again if it stops.
# Re-run after every code change, then on the VM: sudo systemctl restart kela-web (or the service you changed).
#
#   PROJECT=my-gcp-project ZONE=asia-southeast1-b ./deploy/gcp/push.sh
#   WITH_QWEN_FT=1 ...   also upload your Qwen ASR fine-tune (models/qwen-asr-kela-v1/merged-ep3, 1.5 GB)
set -euo pipefail
cd "$(dirname "$0")/../.."

: "${PROJECT:?set PROJECT}"
NAME=${NAME:-kela}
ZONE=${ZONE:-asia-southeast1-b}
HOST="$NAME.$ZONE.$PROJECT"            # alias written into ~/.ssh/config by `gcloud compute config-ssh`

[[ -f .env.cloud ]] || { echo "Missing .env.cloud: cp deploy/gcp/env.cloud.example .env.cloud and fill it in"; exit 1; }
FUSED=models/kela-gemma4-v4-fused
if ! grep -q '"Gemma4ForCausalLM"' "$FUSED/config.json" 2>/dev/null; then
  cat <<EOF
$FUSED is missing or not converted yet. Make it once with:
  .venv-mlx/bin/python -m mlx_lm fuse --model mlx-community/gemma-4-e2b-it-4bit \\
      --adapter-path models/kela-gemma4-lora-v4 --dequantize --save-path $FUSED
  python3 serve/export_gemma4_text.py $FUSED
EOF
  exit 1
fi

gcloud compute config-ssh --project "$PROJECT" >/dev/null
ssh -o StrictHostKeyChecking=accept-new "$HOST" 'sudo mkdir -p /opt/kela && sudo apt-get -qq install -y rsync >/dev/null'

# The code (tracked + new files), without local-only folders. Models are sent separately below.
rsync -az --info=progress2 --rsync-path="sudo rsync" --delete \
  --exclude .git --exclude node_modules --exclude '.venv*' --exclude var --exclude .env --exclude '.env.*' --exclude .cache \
  --exclude models --exclude finetune/out --exclude finetune/data --exclude datasets --exclude 'data/asr/*/' \
  --exclude speech/vendor --exclude eval --exclude '__pycache__' --exclude .DS_Store --exclude device \
  ./ "$HOST:/opt/kela/"

# Only the models the cloud uses (the old Gemma 3 merges and the LoRA checkpoints stay on the Mac).
MODELS=(models/kela-gemma4-v4-fused models/khm-asr-ft models/asr-lm models/recommender.json models/recommender.parity.json)
[[ "${WITH_QWEN_FT:-0}" == 1 ]] && MODELS+=(models/qwen-asr-kela-v1/merged-ep3)
rsync -azR --info=progress2 --partial --rsync-path="sudo rsync" "${MODELS[@]}" "$HOST:/opt/kela/"

# Secrets: copied over SSH, never through git.
rsync -a --rsync-path="sudo rsync" --chmod=F600 .env.cloud "$HOST:/opt/kela/.env"
echo "Pushed to $HOST:/opt/kela"
