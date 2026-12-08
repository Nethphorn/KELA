# Khmer text-to-speech server on port 8100 (uses the existing .venv-tts). Same job as `npm run serve:speech`
# for speech output; speech recognition runs separately (start-asr.ps1).
$root = Resolve-Path (Join-Path $PSScriptRoot '..\..')
$py = Join-Path $root '.venv-tts\Scripts\python.exe'
if (-not (Test-Path $py)) { Write-Error ".venv-tts not found at $py"; exit 1 }
Set-Location (Join-Path $root 'speech')
& $py tts_server.py --port 8100
