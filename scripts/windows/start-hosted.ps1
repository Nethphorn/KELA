# Free hosting from this laptop: starts every KELA service that is not already running, then publishes the
# web app on the internet with Tailscale Funnel (https://<laptop>.<tailnet>.ts.net -> 127.0.0.1:8000).
# Runs at Windows logon (scheduled task "KELA hosted", made by setup-hosted.ps1). Safe to run again: skips what is up.
$root = Resolve-Path (Join-Path $PSScriptRoot '..\..')
$here = $PSScriptRoot
$log = Join-Path $root 'var\hosted.log'
New-Item -ItemType Directory -Force (Join-Path $root 'var') | Out-Null
function Log($m) { "$(Get-Date -Format s) $m" | Tee-Object -FilePath $log -Append }
function Up($port) { [bool](Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue) }
function Wait-Port($port, $name, $seconds) {
  $end = (Get-Date).AddSeconds($seconds)
  while ((Get-Date) -lt $end) { if (Up $port) { Log "$name up on :$port"; return }; Start-Sleep 2 }
  Log "WARNING: $name did not open :$port within $seconds s"
}
function Start-Hidden($script) {
  Start-Process powershell -WindowStyle Minimized -ArgumentList '-NoExit', '-ExecutionPolicy', 'Bypass', '-File', $script | Out-Null
}

if (-not (Up 11434)) { Start-Hidden (Join-Path $here 'start-tutor.ps1'); Wait-Port 11434 'Ollama' 90 } else { Log 'Ollama already up' }
if (-not (Up 8100))  { Start-Hidden (Join-Path $here 'start-tts.ps1');   Wait-Port 8100 'TTS' 120 }    else { Log 'TTS already up' }
if (-not (Up 8101))  { Start-Hidden (Join-Path $here 'start-asr.ps1');   Wait-Port 8101 'ASR' 300 }    else { Log 'ASR already up' }
if (-not (Up 8000)) {
  # The web app only needs localhost now: the internet reaches it through Tailscale, not the Wi-Fi network.
  Start-Process cmd -WindowStyle Minimized -WorkingDirectory $root -ArgumentList '/c', 'npm start >> var\server-run.log 2>&1'
  Wait-Port 8000 'Web app' 60
} else { Log 'Web app already up' }

$ts = 'C:\Program Files\Tailscale\tailscale.exe'
& $ts funnel --bg 8000 2>&1 | ForEach-Object { Log "funnel: $_" }
Log ("public address: " + ((& $ts funnel status 2>&1) -join ' '))
