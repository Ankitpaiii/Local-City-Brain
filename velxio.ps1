param([switch]$Demo)
Set-Location $PSScriptRoot
$env:CIVIC_PORT='9201'
$env:CIVIC_DATA=if ($Demo) { '.test-gateway' } else { '.test-velxio' }
$env:CIVIC_VELXIO='1'
$env:CIVIC_MESH='1'
$env:CIVIC_LOCAL_DEMO=if ($Demo) { '1' } else { '0' }
.\.venv\Scripts\python.exe scripts/start.py
