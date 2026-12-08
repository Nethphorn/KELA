# Tutor model on Windows. The Mac setup (MLX, port 8200) cannot run here; Ollama serves Gemma on port 11434,
# and .env already points to it (TUTOR_BACKEND=openai-compatible, GEMMA_BASE_URL=http://127.0.0.1:11434/v1).
$model = if ($env:GEMMA_MODEL) { $env:GEMMA_MODEL } else { 'gemma3:4b' }
# Keep the model in GPU memory: Ollama unloads it after 5 idle minutes by default, and the next question then waits for a reload.
if (-not $env:OLLAMA_KEEP_ALIVE) { $env:OLLAMA_KEEP_ALIVE = '-1' }
$exe = (Get-Command ollama -ErrorAction SilentlyContinue).Source
if (-not $exe) { $p = Join-Path $env:LOCALAPPDATA 'Programs\Ollama\ollama.exe'; if (Test-Path $p) { $exe = $p } }
if (-not $exe) {
  Write-Error 'Ollama is not installed. Install it from https://ollama.com/download/windows (or: winget install Ollama.Ollama), then run this again.'
  exit 1
}
if (-not (Get-NetTCPConnection -State Listen -LocalPort 11434 -ErrorAction SilentlyContinue)) {
  Start-Process $exe -ArgumentList 'serve' -WindowStyle Hidden
  Start-Sleep 4
}
if (-not ((& $exe list) -match [regex]::Escape($model))) { & $exe pull $model }
Write-Host "Ollama is serving $model on http://127.0.0.1:11434"

