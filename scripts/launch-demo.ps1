param([switch]$NoBrowser)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $root
$dashboard = 'http://127.0.0.1:9201/'
$editor = 'http://127.0.0.1:5178/editor?civic=cascade'
$health = 9201..9204 | ForEach-Object { "http://127.0.0.1:$_/api/v1/health" }

function Test-CivicUrl([string]$Url) {
    try {
        $request = [Net.HttpWebRequest]::Create($Url)
        $request.Proxy = $null
        $request.Timeout = 1500
        $response = $request.GetResponse()
        try { return [int]$response.StatusCode -eq 200 }
        finally { $response.Dispose() }
    } catch { return $false }
}

function Start-CivicService([string]$Name, [string]$Command) {
    Write-Host "Starting $Name..."
    $log = Join-Path $root ".test-gateway\launcher-$Name"
    Start-Process -FilePath powershell.exe -WorkingDirectory $root -WindowStyle Hidden -PassThru `
        -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File $Command" `
        -RedirectStandardOutput "$log.log" -RedirectStandardError "$log-error.log"
}

$mutex = New-Object System.Threading.Mutex($false, 'Local\CivicDemoLauncher9201')
if (!$mutex.WaitOne(0)) { Write-Host 'CIVIC is already starting.'; exit 0 }
try {
    foreach ($file in '.venv\Scripts\python.exe','.tools\velxio\frontend\node_modules\.bin\vite.cmd') {
        if (!(Test-Path -LiteralPath $file)) { throw "Missing $file. Run scripts\setup-velxio.ps1 first." }
    }
    New-Item -ItemType Directory -Force -Path '.test-gateway' | Out-Null
    Write-Host 'Checking the four CIVIC gateways and Velxio...'
    $started = @()
    $online = @($health | Where-Object { Test-CivicUrl $_ })
    if (!$online.Count) { $started += Start-CivicService 'dashboard' '.\velxio.ps1 -Demo' }
    if (!(Test-CivicUrl $editor)) { $started += Start-CivicService 'hardware' '.\scripts\editor.ps1' }
    $deadline = (Get-Date).AddMinutes(3)
    do {
        $missing = @($health + @($dashboard,$editor) | Where-Object { !(Test-CivicUrl $_) })
        if (!$missing.Count) { break }
        if ((Get-Date) -gt $deadline -or ($started | Where-Object { $_.HasExited })) {
            throw "Unavailable: $($missing -join ', '). Check $root\.test-gateway\launcher-*.log"
        }
        Write-Host 'Waiting for the dashboard and hardware editor...'
        Start-Sleep -Seconds 2
    } while ($true)
    Write-Host "Ready: $dashboard and $editor"
    if (!$NoBrowser) {
        Start-Process $dashboard
        Start-Process $editor
    }
} finally {
    $mutex.ReleaseMutex()
    $mutex.Dispose()
}
