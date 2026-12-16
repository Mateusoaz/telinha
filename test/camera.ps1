param(
  [string]$OutDir = "$env:TEMP\telinha-camera"
)

$projectFolder = Split-Path -Parent $PSScriptRoot
$electron = Join-Path $projectFolder "node_modules\electron\dist\electron.exe"
New-Item -ItemType Directory -Force $OutDir | Out-Null
Get-ChildItem $OutDir -File | Remove-Item

function Start-TestInstance([string]$Role, [string]$Mode) {
  $arguments = @("`"$projectFolder`"", "--profile=$Role", "--autotest=$Mode", "--testdir=`"$OutDir`"")
  Start-Process $electron -ArgumentList $arguments -RedirectStandardOutput "$OutDir\$Role.log" -RedirectStandardError "$OutDir\$Role.err" -PassThru
}

$hostInstance = Start-TestInstance "camera-host" "camera-host"
Start-Sleep -Seconds 3
$viewerInstance = Start-TestInstance "camera-viewer" "camera-viewer"
foreach ($instance in @($viewerInstance, $hostInstance)) { $instance.WaitForExit(90000) | Out-Null }
foreach ($instance in @($hostInstance, $viewerInstance)) { if (-not $instance.HasExited) { Stop-Process -Id $instance.Id -Force } }

$failures = 0
foreach ($role in @("camera-host", "camera-viewer")) {
  "===== $role ====="
  Get-Content "$OutDir\$role.log" | Where-Object { $_ -match '\[autotest\] (resultado|ERRO)' } | ForEach-Object {
    if ($_ -match '\[autotest\] ERRO') { $failures += 1; $_; return }
    $result = ($_ -replace '^.*\[autotest\] resultado: ', '') | ConvertFrom-Json
    if (-not $result.passed) { $failures += 1 }
    "{0}  {1}  {2}" -f $(if ($result.passed) { 'ok   ' } else { 'FALHA' }), $result.name, $result.details
  }
}
$lastHostSample = Get-Content "$OutDir\camera-host.log" | Where-Object { $_ -match '\[autotest\] envio: .*"cameraViewers":1' } | Select-Object -Last 1
"Ultimo envio do host com alguem vendo a camera: $($lastHostSample -replace '^.*envio: ', '')"
"Capturas: $OutDir"
if ($failures) { "FALHAS: $failures"; exit 1 } else { "TUDO OK" }
