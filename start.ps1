<#
.SYNOPSIS
  Inicia LegoAgent Corp (Frontend Next.js + Puente Local Node.js) en 127.0.0.1 para Windows 10/11.
.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\start.ps1
#>

$ErrorActionPreference = "Stop"
$Root = $PSScriptRoot
$PidFile = Join-Path $Root ".legoagent.pids.json"

Write-Host "=== Iniciando LegoAgent Corp (127.0.0.1) ===" -ForegroundColor Yellow

# Detener instancias previas si existen
if (Test-Path $PidFile) {
    Write-Host "Detectado archivo de PIDs previo. Ejecutando stop.ps1..." -ForegroundColor DarkYellow
    & (Join-Path $Root "stop.ps1")
}

# 1. Iniciar Puente Local (WebSocket 55211 + REST 55212)
$bridgeProc = Start-Process -FilePath "npm.cmd" `
    -ArgumentList "run", "dev:bridge" `
    -WorkingDirectory $Root `
    -WindowStyle Hidden `
    -PassThru

# 2. Iniciar Frontend Next.js (127.0.0.1:3000)
$webProc = Start-Process -FilePath "npm.cmd" `
    -ArgumentList "run", "dev" `
    -WorkingDirectory $Root `
    -WindowStyle Hidden `
    -PassThru

@{
    bridgePid = $bridgeProc.Id
    webPid    = $webProc.Id
    startedAt = (Get-Date).ToString("o")
} | ConvertTo-Json | Set-Content -Path $PidFile -Encoding UTF8

Write-Host "Puente Local iniciado (PID $($bridgeProc.Id)) -> ws://127.0.0.1:55211 | http://127.0.0.1:55212/api/health" -ForegroundColor Green
Write-Host "Frontend Next.js iniciado (PID $($webProc.Id)) -> http://localhost:3000" -ForegroundColor Cyan
Write-Host "Para detener ambos servicios ejecuta: powershell -ExecutionPolicy Bypass -File .\stop.ps1" -ForegroundColor Gray
