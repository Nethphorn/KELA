# KELA on Google Cloud (all models on one GPU VM)

```
ESP32-2432S028 ──HTTPS──┐
browser ────────HTTPS───┤
                        ▼
        Google Compute Engine VM  (g2-standard-8: 8 vCPU, 32 GB RAM, 1x NVIDIA L4 24 GB, Singapore)
        ┌─────────────────────────────────────────────────────────────────────────────┐
        │ Caddy :443  (Let's Encrypt HTTPS, the only open port besides :80)           │
        │   └─▶ kela-web      Node app + API + /api/device/*           127.0.0.1:8000 │
        │         ├─▶ kela-gemma     Gemma 4 E2B + KELA LoRA v4 (merged) 127.0.0.1:8200 │
        │         ├─▶ kela-speech    CTC ASR (khm-asr-ft) + Khmer TTS   127.0.0.1:8100 │
        │         └─▶ kela-qwen-asr  Qwen3-ASR-0.6B-Khmer               127.0.0.1:8101 │
        └─────────────────────────────────────────────────────────────────────────────┘
```

GPU memory: Gemma about 10 GB (bf16), the two ASR models about 4 GB. That fits on one L4 with room to spare.

**Cost.** A GPU VM is billed by the hour while it runs, roughly in the range of a dollar per hour for g2-standard-8.
Check the current price for your region in the [pricing calculator](https://cloud.google.com/products/calculator). A
Spot VM (`SPOT=1`) is much cheaper, but Google can stop it. Stop the VM when nobody is using it:
`gcloud compute instances stop kela --zone asia-southeast1-b`.

## 0. Once: Google Cloud account

1. Create a project at console.cloud.google.com and turn on billing.
2. **Ask for GPU quota.** New projects have none. Go to IAM & Admin → Quotas, find **GPUs (all regions)** and request 1,
   and **NVIDIA L4 GPUs** in `asia-southeast1` and request 1. Approval can take minutes to a day.
3. Install the CLI on your Mac: `brew install --cask google-cloud-sdk && gcloud auth login`.

## 1. Once: make the cloud version of the tutor model (on the Mac)

MLX only runs on Apple silicon, so the LoRA is merged into a normal Hugging Face model (8.7 GB) that runs on CUDA:

```bash
.venv-mlx/bin/python -m mlx_lm fuse --model mlx-community/gemma-4-e2b-it-4bit \
    --adapter-path models/kela-gemma4-lora-v4 --dequantize --save-path models/kela-gemma4-v4-fused
python3 serve/export_gemma4_text.py models/kela-gemma4-v4-fused   # MLX names -> transformers' Gemma4ForCausalLM
```

Repeat this after every retrain. It was checked on 2026-11-30: transformers 5.22.1 loads the folder as `Gemma4ForCausalLM`
with all 540 tensors, and its reply to a held-out test prompt matches the training target.

## 2. Create the VM

```bash
PROJECT=your-project-id ./deploy/gcp/create-vm.sh
```

It prints the VM's static IP and a free HTTPS hostname such as `34-87-12-34.sslip.io`. You can use your own domain
instead: point an A record at the IP.

## 3. Configure and upload

```bash
cp deploy/gcp/env.cloud.example .env.cloud     # gitignored
#   KELA_DOMAIN=<hostname from step 2>
#   DEVICE_KEY=$(openssl rand -hex 16)           <- also goes into the ESP32's secrets.h
PROJECT=your-project-id ./deploy/gcp/push.sh    # ~11 GB the first time; resumable; later pushes send only changes
```

## 4. Install and start (on the VM)

```bash
gcloud compute ssh kela --zone asia-southeast1-b -- sudo bash /opt/kela/deploy/gcp/setup-vm.sh
# the first run installs the NVIDIA driver and reboots the VM: wait ~1 min, then run the same command again
gcloud compute ssh kela --zone asia-southeast1-b -- sudo bash /opt/kela/deploy/gcp/check.sh
```

`check.sh` shows each service, a Khmer hint from Gemma, the device API over HTTPS, and GPU memory.
Then open `https://<KELA_DOMAIN>` in a browser. The ESP32 setup is in `device/esp32-cyd/README.md`.

## Day to day

| Task | Command |
|---|---|
| Logs | `sudo journalctl -fu kela-web -u kela-gemma -u kela-speech -u kela-qwen-asr` |
| Deploy code changes | `./deploy/gcp/push.sh` then on the VM `sudo systemctl restart kela-web` |
| New Gemma adapter | step 1 again, `push.sh`, then `sudo systemctl restart kela-gemma` |
| Use your Qwen ASR fine-tune | `WITH_QWEN_FT=1 ./deploy/gcp/push.sh`, uncomment `QWEN_ASR_MODEL` in `kela-qwen-asr.service`, rerun `setup-vm.sh` |
| Stop paying for the GPU | `gcloud compute instances stop kela --zone asia-southeast1-b` (the disk and IP stay, at a small cost) |

## Notes

* **No Gemini by default.** `GEMINI_DISABLED=1` means children's audio and messages never leave the VM. To use Gemini as
  a fallback, follow the comment in `.env.cloud`.
* **Security.** Only ports 80 and 443 are open. The model servers listen on 127.0.0.1 and have no authentication.
  `/api/device/*` requires `X-Device-Key`. The browser app itself is public, as it is locally. Put it behind a login
  (for example Cloud IAP) before real children use it.
* **CPU-only VM** (`MACHINE=e2-standard-8`): `setup-vm.sh` detects that there is no GPU and runs everything on the CPU.
  It's fine for testing, but Gemma will take several seconds per reply.
* **If `kela-speech` fails on CUDA**, set `SPEECH_DEVICE=cpu` in `/etc/kela-device.env` and
  `sudo systemctl restart kela-speech`. The CTC model is small enough for the CPU (about 0.2 s per clip).
