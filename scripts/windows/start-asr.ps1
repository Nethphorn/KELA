# Khmer speech recognition (Qwen3-ASR) on port 8101. Windows version of `npm run serve:qwen-asr`.
# Uses the GPU when CUDA is available, otherwise the CPU (slower).
$root = Resolve-Path (Join-Path $PSScriptRoot '..\..')
$py = Join-Path $root '.venv-qwenasr\Scripts\python.exe'
if (-not (Test-Path $py)) { Write-Error 'Run scripts\windows\setup-asr.ps1 first.'; exit 1 }
# Reload PATH from the registry: terminals opened before ffmpeg was installed do not see it, and the server calls ffmpeg.
$env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
if (-not (Get-Command ffmpeg -ErrorAction SilentlyContinue)) { Write-Error 'ffmpeg not found. Run scripts\windows\setup-asr.ps1 first.'; exit 1 }
$cuda = & $py -c "import torch; print(torch.cuda.is_available())"
$env:QWEN_ASR_DEVICE = if ($cuda -eq 'True') { 'cuda' } else { 'cpu' }
Write-Host "ASR device: $env:QWEN_ASR_DEVICE"
Set-Location $root
& $py speech\qwen_asr_server.py --port 8101
