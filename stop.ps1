<#
.SYNOPSIS
  Detiene limpiamente el Frontend y el Puente Local de LegoAgent Corp usando taskkill /T /F.
.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\stop.ps1
#>

$ErrorActionPreference = "SilentlyContinue"
$Root = $PSScriptRoot
$PidFile = Join-Path $Root ".legoagent.pids.json"

if (-not (Test-Path $PidFile)) {
    Write-Host "No se encontró .legoagent.pids.json. Nada que detener." -ForegroundColor Yellow
    exit 0
}

$data = Get-Content -Path $PidFile -Raw | ConvertFrom-Json

foreach ($procId in @($data.bridgePid, $data.webPid)) {
    if ($procId) {
        Write-Host "Deteniendo árbol de procesos PID $procId..." -ForegroundColor DarkCyan
        & taskkill.exe /PID $procId /T /F | Out-Null
    }
}

Remove-Item -Path $PidFile -Force
Write-Host "LegoAgent Corp detenido correctamente (sin procesos colgados)." -ForegroundColor Green
