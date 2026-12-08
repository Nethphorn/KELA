# Starts the whole KELA stack on Windows, each service in its own window, in order.
#   powershell -ExecutionPolicy Bypass -File scripts\windows\start-all.ps1
# Mac equivalents: serve:gemma -> Ollama (8200 is not used), serve:speech -> start-tts (8100),
#                  serve:qwen-asr -> start-asr (8101), npm start -> web app (8000).
param([switch]$NoAsr)
$ErrorActionPreference = 'Stop'
$root = Resolve-Path (Join-Path $PSScriptRoot '..\..')
$here = $PSScriptRoot

function Open-Window($title, $script) {
  # Never start a second copy: on Windows two Python servers can both bind one port and split the requests.
  $port = @{ 'KELA tutor' = 11434; 'KELA speech' = 8100; 'KELA ASR' = 8101 }[$title]
  if ($port -and (Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue)) { Write-Host "  $title already running on port $port, not starting another"; return }
  Start-Process powershell -ArgumentList '-NoExit', '-ExecutionPolicy', 'Bypass', '-Command', "`$host.UI.RawUI.WindowTitle='$title'; & '$script'" | Out-Null
}
function Wait-Port($port, $name, $seconds = 120) {
  $end = (Get-Date).AddSeconds($seconds)
  while ((Get-Date) -lt $end) {
    if (Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue) { Write-Host "  $name is up on port $port"; return }
    Start-Sleep 2
  }
  Write-Warning "$name did not open port $port within $seconds s (check its window)"
}

$plan = (powercfg /getactivescheme) -replace '.*\((.*)\).*','$1'
if ($plan -match 'Silent|saver') { Write-Warning "Windows power plan is '$plan': the GPU is throttled and speech becomes 3-5x slower. Use the Performance plan." }
Write-Host '1/4 Tutor (Ollama, port 11434)'
Open-Window 'KELA tutor' (Join-Path $here 'start-tutor.ps1'); Wait-Port 11434 'Ollama' 60

Write-Host '2/4 Speech: Khmer text-to-speech (port 8100)'
Open-Window 'KELA speech' (Join-Path $here 'start-tts.ps1'); Wait-Port 8100 'TTS' 120

if (-not $NoAsr) {
  Write-Host '3/4 Khmer speech recognition (port 8101)'
  Open-Window 'KELA ASR' (Join-Path $here 'start-asr.ps1'); Wait-Port 8101 'ASR' 300
} else { Write-Host '3/4 ASR skipped (-NoAsr): the app uses Gemini for speech recognition' }

Write-Host '4/4 Web app (port 8000, reachable from the board)'
Set-Location $root
$env:HOST = '0.0.0.0'
npm start
