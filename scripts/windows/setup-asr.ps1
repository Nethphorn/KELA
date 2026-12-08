# One-time setup for the Khmer speech recognition server (Qwen3-ASR) on Windows. Downloads about 3 GB.
#   powershell -ExecutionPolicy Bypass -File scripts\windows\setup-asr.ps1
$ErrorActionPreference = 'Stop'
$root = Resolve-Path (Join-Path $PSScriptRoot '..\..')
Set-Location $root

if (-not (Get-Command ffmpeg -ErrorAction SilentlyContinue)) {
  Write-Host 'Installing ffmpeg (the ASR server needs it to read audio)...'
  winget install --id Gyan.FFmpeg -e --accept-source-agreements --accept-package-agreements
  Write-Warning 'Close and reopen PowerShell so ffmpeg is on PATH, then run this script again.'
  exit 0
}
if (-not (Test-Path '.venv-qwenasr')) { python -m venv .venv-qwenasr }
$py = '.\.venv-qwenasr\Scripts\python.exe'
& $py -m pip install --upgrade pip
# CUDA build of torch for the RTX GPU; qwen-asr then reuses it.
& $py -m pip install torch torchaudio --index-url https://download.pytorch.org/whl/cu124
& $py -m pip install qwen-asr numpy
& $py -c "import torch; print('CUDA available:', torch.cuda.is_available())"
Write-Host 'Done. Start it with scripts\windows\start-asr.ps1'
