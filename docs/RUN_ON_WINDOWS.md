# Running KELA on Windows (server + CYD touchscreen)

The Mac commands map to Windows like this.

| Mac command | Port | Windows replacement |
|---|---|---|
| `npm run serve:gemma` (MLX, Apple only) | 8200 | Ollama serving `gemma3:4b` on **11434** (`scripts\windows\start-tutor.ps1`) |
| `npm run serve:speech` | 8100 | `scripts\windows\start-tts.ps1` (Khmer text-to-speech) |
| `npm run serve:qwen-asr` | 8101 | `scripts\windows\start-asr.ps1` |
| `npm start` | 8000 | same, with `HOST=0.0.0.0` so the board can reach it |

The fine-tuned Gemma 4 adapter in `models/kela-gemma4-lora-v4` is MLX-only, so Windows uses the base `gemma3:4b`.

## One-time setup
1. **Node 20.6+**: `npm install`
2. **Ollama**: install, then `ollama pull gemma3:4b`
3. **Speech recognition** (optional, about 3 GB): `npm run win:setup-asr`. It installs ffmpeg (then reopen PowerShell and run it again), a venv, CUDA torch and `qwen-asr`.
4. **`.env`** (keep your existing lines, add or check these):
   ```
   DEVICE_KEY=<a long random string; the board must use the same one>
   TUTOR_BACKEND=openai-compatible
   GEMMA_BASE_URL=http://127.0.0.1:11434/v1
   GEMMA_MODEL=gemma3:4b
   TTS_PROVIDERS=local
   TTS_BASE_URL=http://127.0.0.1:8100/v1
   STT_PROVIDERS=local,gemini
   STT_TRANSCRIBE_URL=http://127.0.0.1:8101/v1/audio/transcriptions
   GEMINI_API_KEY=<optional: used as a fallback>
   ```
   Without the ASR setup, use `STT_PROVIDERS=gemini` and a `GEMINI_API_KEY`.
5. **Firewall** (PowerShell as administrator), so the board can reach port 8000:
   ```powershell
   New-NetFirewallRule -DisplayName "KELA 8000" -Direction Inbound -Protocol TCP -LocalPort 8000 -Action Allow -Profile Private
   ```

## Every time
```powershell
cd D:\School\Extra\KELA\KELA
npm run win:start          # add  -- -NoAsr  to skip the speech recognition window
```
It opens the tutor, speech and ASR windows in order, waits for each port, then starts the web app. Open <http://localhost:8000> to check it.

## CYD firmware (touchscreen + mic + speaker)
Use `device\esp32-cyd`. It matches the current server (`/api/device/lessons`, `/questions`, `/km`, `/talk`, with the `X-Device-Key` header).
The older copy in `D:\School\Extra\KELA\firmware\cyd` calls `/api/device/text`, `/mascot`, `/courses` and `/quiz`, which the current server does not have.

1. **Wire** (from `firmware\cyd\WIRING.md`; no ESP32-S3 or amp needed):
   INMP441 VDD to CN1 3.3V, GND to CN1 GND, SCK to IO22, WS to IO27, SD to P3 IO35, L/R to GND. Speaker JST into SPEAK. Never use IO21, IO1 or IO3.
2. **Install PlatformIO**: VS Code extension "PlatformIO IDE", or `pip install platformio`.
3. **Edit `device\esp32-cyd\include\secrets.h`**: Wi-Fi name and password (2.4 GHz), `KELA_HOST` = your PC's IPv4 from `ipconfig`, `KELA_PORT 8000`, `KELA_HTTPS 0`, `DEVICE_KEY` = the same value as in `.env`.
4. **Flash**: connect the board by USB, then
   ```powershell
   cd D:\School\Extra\KELA\KELA\device\esp32-cyd
   pio run -t upload
   pio device monitor
   ```
   Hold the BOOT button while it says "Connecting..." if the upload does not start.
5. **Check**: the monitor should show `GET /api/device/lessons -> 200`.

If the colours are inverted or the screen is blank, switch the display driver in `platformio.ini` (see the README in that folder). If the touch is mirrored, set `TOUCH_DEBUG 1` and calibrate.
