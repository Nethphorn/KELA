#!/usr/bin/env bash
# Step 1 (on your Mac): create the Google Cloud VM that runs KELA + all its models. See deploy/gcp/README.md.
#
#   PROJECT=my-gcp-project ./deploy/gcp/create-vm.sh            # GPU VM: g2-standard-8 = 8 vCPU, 32 GB, 1x NVIDIA L4
#   PROJECT=my-gcp-project SPOT=1 ./deploy/gcp/create-vm.sh     # same, as a Spot VM (much cheaper, can be stopped by Google)
#   PROJECT=my-gcp-project MACHINE=e2-standard-8 ./deploy/gcp/create-vm.sh   # CPU only (cheap, slow tutor: testing)
#
# Costs money while the VM is running. Stop it when not in use:  gcloud compute instances stop kela --zone $ZONE
set -euo pipefail

: "${PROJECT:?set PROJECT=<your GCP project id>}"
NAME=${NAME:-kela}
ZONE=${ZONE:-asia-southeast1-b}         # Singapore: closest region with L4 GPUs to Cambodia
REGION=${ZONE%-*}
MACHINE=${MACHINE:-g2-standard-8}       # g2-* machine types come with their L4 GPU attached
DISK_GB=${DISK_GB:-100}

gcloud config set project "$PROJECT" >/dev/null
gcloud services enable compute.googleapis.com

# Static IP, so the HTTPS address the ESP32 uses never changes.
if ! gcloud compute addresses describe "$NAME-ip" --region "$REGION" >/dev/null 2>&1; then
  gcloud compute addresses create "$NAME-ip" --region "$REGION"
fi
IP=$(gcloud compute addresses describe "$NAME-ip" --region "$REGION" --format='value(address)')

# Only HTTP/HTTPS are open to the internet (Caddy). The model servers listen on 127.0.0.1 inside the VM.
if ! gcloud compute firewall-rules describe "$NAME-web" >/dev/null 2>&1; then
  gcloud compute firewall-rules create "$NAME-web" --allow tcp:80,tcp:443 --target-tags "$NAME-web" --direction INGRESS
fi

EXTRA=()
[[ "${SPOT:-0}" == 1 ]] && EXTRA+=(--provisioning-model=SPOT --instance-termination-action=STOP)
[[ "$MACHINE" == g2-* || "$MACHINE" == a2-* ]] && EXTRA+=(--maintenance-policy=TERMINATE)   # GPU VMs cannot live-migrate

gcloud compute instances create "$NAME" \
  --zone "$ZONE" --machine-type "$MACHINE" \
  --image-family ubuntu-2204-lts --image-project ubuntu-os-cloud \
  --boot-disk-size "${DISK_GB}GB" --boot-disk-type pd-balanced \
  --address "$IP" --tags "$NAME-web" \
  "${EXTRA[@]}"

DOMAIN="${IP//./-}.sslip.io"
cat <<EOF

VM created: $NAME in $ZONE ($MACHINE), static IP $IP
Free HTTPS hostname (no domain needed): $DOMAIN   (sslip.io resolves it to $IP)

Next:
  1. cp deploy/gcp/env.cloud.example .env.cloud   and fill it in (KELA_DOMAIN=$DOMAIN, DEVICE_KEY=\$(openssl rand -hex 16))
  2. PROJECT=$PROJECT ZONE=$ZONE ./deploy/gcp/push.sh
  3. gcloud compute ssh $NAME --zone $ZONE -- sudo bash /opt/kela/deploy/gcp/setup-vm.sh
EOF
