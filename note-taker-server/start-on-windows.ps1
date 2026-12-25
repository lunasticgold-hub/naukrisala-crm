# Starts "NaukriSala Notes" on a Windows laptop. Opened by START-ON-WINDOWS.bat.
param([switch]$DryRun)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
function Stop-With($m) { Write-Host ''; Write-Host $m -ForegroundColor Yellow; if (-not $DryRun) { Read-Host 'Press Enter to close' | Out-Null }; exit 1 }

Write-Host 'NaukriSala Notes: starting' -ForegroundColor Cyan
# Windows keeps some memory for itself, so an 8 GB laptop shows about 7.4 here.
$gb = [math]::Round((Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory / 1GB, 1)
Write-Host "This computer has $gb GB of usable memory."
if ($gb -lt 7) { Stop-With 'The note taker needs a computer with at least 8 GB of memory.' }
if ($gb -lt 12) {
  Write-Host 'That is enough, but only just. Before a meeting:' -ForegroundColor Yellow
  Write-Host '  - close Chrome, WhatsApp and every other program on this laptop' -ForegroundColor Yellow
  Write-Host '  - join the Google Meet yourself from your PHONE, not from this laptop' -ForegroundColor Yellow
}
$env:COMPOSE_PARALLEL_LIMIT = '1' # build one part after the other: slower, but it fits in 8 GB

if (-not $DryRun) {
  if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { Stop-With 'Docker Desktop is not installed yet. Install it, restart the laptop, then open this file again.' }
  $ErrorActionPreference = 'Continue'; docker info *> $null; $up = $LASTEXITCODE -eq 0; $ErrorActionPreference = 'Stop'
  if (-not $up) { Stop-With 'Docker Desktop is not running. Open it, wait until it says "Engine running", then open this file again.' }
}

$file = Join-Path $PSScriptRoot '.env'
if (-not (Test-Path $file)) {
  if ($DryRun) { $key = 'nsnt_' + ('0' * 64) } else {
    Write-Host ''; Write-Host 'Paste the server key from the CRM (Settings, Note taker, Make server key).'
    Write-Host 'It stays on this laptop. It does not show while you paste. Never send it to anyone.'
    $s = Read-Host 'Server key' -AsSecureString
    $key = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s)).Trim()
  }
  if ($key -notmatch '^nsnt_[0-9a-f]{64}$') { Stop-With 'That is not the server key. It starts with nsnt_ . Copy it again from the CRM and open this file again.' }
  $text = (Get-Content (Join-Path $PSScriptRoot '.env.example') -Raw) -replace '(?m)^NOTE_TAKER_KEY=\r?$', "NOTE_TAKER_KEY=$key"
  [IO.File]::WriteAllText($file, ($text -replace "`r", ''), (New-Object Text.UTF8Encoding $false))
}
if ($DryRun) { Write-Host 'Dry run: ready.'; exit 0 }

Write-Host ''; Write-Host 'Getting everything ready. The first time this takes 15 to 40 minutes, depending on your internet.'
$ErrorActionPreference = 'Continue'
docker compose build bot; if ($LASTEXITCODE -eq 0) { docker compose build stt }
if ($LASTEXITCODE -eq 0) { docker compose up -d }
if ($LASTEXITCODE -ne 0) { Stop-With 'It did not start. Take a photo of this window and send it to Claude. No key is shown in it.' }
Write-Host 'Checking itself...'
for ($i = 0; $i -lt 60; $i++) { Start-Sleep 5; $line = docker compose logs bot 2>&1 | Select-String ' check ' | Select-Object -Last 1; if ($line) { break } }
if ("$line" -match '"ok":true') { Write-Host 'READY. Speech, browser and Google Meet all work. Keep this laptop on, awake and online.' -ForegroundColor Green }
else { Write-Host "Not ready yet: $line" -ForegroundColor Yellow; docker compose logs bot --tail 8 }
Read-Host 'Press Enter to close this window (the note taker keeps running)' | Out-Null
