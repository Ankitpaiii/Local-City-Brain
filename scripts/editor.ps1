param([switch]$PrepareOnly)
$ErrorActionPreference='Stop'
Set-Location "$PSScriptRoot/.."
$editor='.tools/velxio/frontend'
Copy-Item virtual-hardware/*.vlx "$editor/public" -Force
Copy-Item virtual-hardware/meshView.ts "$editor/src/" -Force
Copy-Item virtual-hardware/civicLink.ts "$editor/src/" -Force
Copy-Item virtual-hardware/civicProxy.ts "$editor/" -Force
$canvas = "$editor/src/components/simulator/SimulatorCanvas.tsx"
$code = Get-Content $canvas -Raw -Encoding utf8
$anchor = 'const prevComponentCountRef = useRef(-1);'
if (!$code.Contains("civic:focus")) {
 if (!$code.Contains($anchor)) { throw 'Velxio canvas integration point changed' }
 $hook = Get-Content virtual-hardware/focus.ts.inc -Raw -Encoding utf8
 Set-Content $canvas $code.Replace($anchor,$hook + [Environment]::NewLine + $anchor) -Encoding utf8
}
$config = "$editor/vite.config.ts"
$source = Get-Content $config -Raw
if (!$source.Contains('...civicProxy')) {
 if (!$source.Contains('proxy: {')) { throw 'Velxio proxy configuration changed' }
 $source = "import { civicProxy } from './civicProxy';`n" + $source.Replace('proxy: {', 'proxy: { ...civicProxy,')
 Set-Content $config $source -Encoding UTF8
}
if (!(Select-String -Path "$editor/src/main.tsx" -Pattern 'civicLink')) {
 Add-Content "$editor/src/main.tsx" "\nif (new URLSearchParams(location.search).has('civic')) void import('./civicLink');".Replace('\n', [Environment]::NewLine)
}
if ($PrepareOnly) { return }
Set-Location $editor
.\node_modules\.bin\vite.cmd --host 127.0.0.1 --port 5178 --strictPort
