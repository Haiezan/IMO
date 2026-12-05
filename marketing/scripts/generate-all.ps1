$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$env:PYTHONIOENCODING='utf-8'
Push-Location $root
try {
    function Invoke-Python([string]$script) {
        & python $script
        if ($LASTEXITCODE -ne 0) { throw "Failed: $script" }
    }
    Invoke-Python 'marketing/scripts/capture.py'
    Invoke-Python 'marketing/scripts/flight.py'
    Invoke-Python 'marketing/scripts/details.py'
    Invoke-Python 'marketing/scripts/outline.py'
    Invoke-Python 'marketing/presentation/source/build.py'
    & (Join-Path $PSScriptRoot 'export.ps1')
    Invoke-Python 'marketing/scripts/posters.py'
    Invoke-Python 'marketing/video/source/render.py'
    Invoke-Python 'marketing/scripts/verify.py'
} finally { Pop-Location }
