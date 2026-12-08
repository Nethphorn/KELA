# Deploy KELA to Google Cloud Run (Singapore, 1x NVIDIA L4), from Windows.
#   powershell -ExecutionPolicy Bypass -File deploy\cloudrun\deploy.ps1 -Project <your-project-id>
#   ... -SkipBuild        redeploy settings only, reuse the last image
#   ... -MinInstances 1   keep one instance warm (no cold start, but billed all the time)
#
# Costs money: Cloud Build minutes and, while an instance runs, the L4 GPU + 8 vCPU + 32 GB.
# With -MinInstances 0 (default) it shuts down when idle and costs nothing until the next request.
param(
  [Parameter(Mandatory = $true)][string]$Project,
  [string]$Region = 'asia-southeast1',
  [string]$Service = 'kela',
  [int]$MinInstances = 0,
  [switch]$SkipBuild
)
$ErrorActionPreference = 'Stop'
$root = Resolve-Path (Join-Path $PSScriptRoot '..\..')
Set-Location $root
function Run { & gcloud @args; if ($LASTEXITCODE -ne 0) { throw "gcloud $($args -join ' ') failed" } }

Run config set project $Project
Write-Host '1/5 Turning on the APIs (Cloud Run, Cloud Build, Artifact Registry, Secret Manager)'
Run services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com secretmanager.googleapis.com

Write-Host '2/5 Image repository'
& gcloud artifacts repositories describe kela --location $Region *> $null
if ($LASTEXITCODE -ne 0) { Run artifacts repositories create kela --repository-format docker --location $Region }
$image = "$Region-docker.pkg.dev/$Project/kela/kela:latest"

Write-Host '3/5 DEVICE_KEY secret (from .env, never put in the image)'
$key = (Select-String -Path .env -Pattern '^\s*DEVICE_KEY\s*=\s*(\S+)').Matches[0].Groups[1].Value
if (-not $key) { throw 'DEVICE_KEY not found in .env' }
& gcloud secrets describe kela-device-key *> $null
if ($LASTEXITCODE -ne 0) {
  $tmp = New-TemporaryFile; [IO.File]::WriteAllText($tmp, $key)
  Run secrets create kela-device-key --data-file $tmp; Remove-Item $tmp
}
$num = (& gcloud projects describe $Project --format 'value(projectNumber)')
Run secrets add-iam-policy-binding kela-device-key --member "serviceAccount:$num-compute@developer.gserviceaccount.com" --role roles/secretmanager.secretAccessor --quiet | Out-Null

if (-not $SkipBuild) {
  Write-Host '4/5 Building the image in Cloud Build (first time ~20-30 min: downloads PyTorch and the models)'
  Run builds submit --config deploy/cloudrun/cloudbuild.yaml --substitutions "_IMAGE=$image" --region $Region .
} else { Write-Host '4/5 Build skipped' }

Write-Host '5/5 Deploying to Cloud Run with an NVIDIA L4'
$envVars = @(
  'TUTOR_BACKEND=openai-compatible', 'GEMMA_BASE_URL=http://127.0.0.1:11434/v1', 'GEMMA_MODEL=gemma3:4b',
  'TALK_PIPELINE=modular', 'STT_PROVIDERS=local', 'TTS_PROVIDERS=local',
  'STT_BASE_URL=http://127.0.0.1:8100/v1', 'STT_TRANSCRIBE_URL=http://127.0.0.1:8101/v1', 'TTS_BASE_URL=http://127.0.0.1:8100/v1',
  'GEMINI_DISABLED=1'
) -join ','
Run run deploy $Service --image $image --region $Region `
  --gpu 1 --gpu-type nvidia-l4 --no-gpu-zonal-redundancy `
  --cpu 8 --memory 32Gi --no-cpu-throttling `
  --min-instances $MinInstances --max-instances 1 --concurrency 20 --timeout 3600 `
  --startup-probe 'tcpSocket.port=8080,periodSeconds=10,failureThreshold=24,timeoutSeconds=5' `
  --set-env-vars $envVars --set-secrets 'DEVICE_KEY=kela-device-key:latest' `
  --allow-unauthenticated

$url = (& gcloud run services describe $Service --region $Region --format 'value(status.url)')
Write-Host ""
Write-Host "KELA is live at $url"
Write-Host "Board secrets.h:  KELA_HOST `"$($url -replace '^https://','')`"  KELA_PORT 443  KELA_HTTPS 1"
