$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot
if (!(Test-Path .venv/Scripts/python.exe)) {
    py -3.12 -m venv .venv
    if ($LASTEXITCODE) { throw "Install Python 3.12 or provide a .venv" }
}
$python='.\.venv\Scripts\python.exe'
& $python scripts/start.py
exit $LASTEXITCODE
