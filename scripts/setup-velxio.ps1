$ErrorActionPreference = 'Stop'
Set-Location "$PSScriptRoot/.."
function Check-SetupStep {
    if ($LASTEXITCODE) { throw "Setup failed with exit code $LASTEXITCODE" }
}
$revision = '8132e1058608fe00058e926bd7c6018023191578'
if (!(Test-Path .venv/Scripts/python.exe)) {
    py -3.12 -m venv .venv
    Check-SetupStep
}
if (!(Test-Path .tools/velxio)) {
    git clone --no-checkout https://github.com/davidmonterocrespo24/velxio.git .tools/velxio
    Check-SetupStep
    git -C .tools/velxio checkout --detach $revision
    Check-SetupStep
}
if ((git -C .tools/velxio rev-parse HEAD) -ne $revision) { throw "Expected Velxio $revision" }
.venv/Scripts/python.exe -m pip install -r requirements.txt
Check-SetupStep
.venv/Scripts/python.exe -m pip install --target .tools/wasm wasmtime==36.0.0
Check-SetupStep
npm.cmd --prefix apps/console ci
Check-SetupStep
Push-Location .tools/velxio/frontend
try {
    npm.cmd install --ignore-scripts --legacy-peer-deps
    Check-SetupStep
    node scripts/copy-monaco.mjs
    Check-SetupStep
} finally { Pop-Location }
& .\scripts\editor.ps1 -PrepareOnly
