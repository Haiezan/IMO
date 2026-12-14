# Install in the current user's Startup folder. Keep personal credentials out of the repository.
param(
    [Parameter(Mandatory)][string]$ServerAlias,
    [ValidateRange(1024,65535)][int]$RemotePort = 11435,
    [switch]$WithOwner
)
$ErrorActionPreference = 'Stop'
if ($ServerAlias -notmatch '^[a-zA-Z0-9][a-zA-Z0-9.-]*$') { throw 'Expected a configured SSH alias' }
$folder = Join-Path $env:LOCALAPPDATA 'IMO\AI'
$root = Split-Path $PSScriptRoot -Parent
New-Item -ItemType Directory -Force -Path $folder | Out-Null
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'start-ai-node.ps1') -Destination $folder
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'launch-ai-node.pyw') -Destination $folder
if ($WithOwner) {
    if (-not (Test-Path -LiteralPath "$folder\bridge.key")) { throw 'Provision a dedicated bridge.key first' }
    foreach ($file in @('ai_nodes.py','ai_owner.py','model_usage.py','ink_vision.py','explanation.py')) {
        Copy-Item -LiteralPath (Join-Path $root $file) -Destination $folder
    }
    $client = Join-Path $folder 'dist\client'
    New-Item -ItemType Directory -Force -Path $client | Out-Null
    Copy-Item -LiteralPath "$root\dist\client\bank.js" -Destination $client
    Copy-Item -LiteralPath "$root\dist\client\questions" -Recurse -Force -Destination $client
}
$startup = [Environment]::GetFolderPath('Startup')
$link = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path $startup 'IMO AI Node.lnk'))
$link.WorkingDirectory = $folder
$nodeArgs = ' -ServerAlias ' + $ServerAlias + ' -RemotePort ' + $RemotePort
if ($WithOwner) { $nodeArgs += ' -WithOwner' }
$pythonw = Get-Command pythonw.exe -CommandType Application -ErrorAction SilentlyContinue |
    Where-Object { $_.Source -notlike '*\Microsoft\WindowsApps\*' } | Select-Object -First 1
if ($pythonw) {
    $link.TargetPath = $pythonw.Source
    $link.Arguments = '-I -B "' + $folder + '\launch-ai-node.pyw"' + $nodeArgs
} else {
    # Ollama-only machines can run without Python.
    $link.TargetPath = (Get-Command powershell.exe -CommandType Application | Select-Object -First 1).Source
    $link.Arguments = '-NoLogo -NoProfile -NonInteractive -WindowStyle Hidden -File "' + $folder + '\start-ai-node.ps1"' + $nodeArgs
}
$link.WindowStyle = 7
$link.Description = 'IMO household AI node'
$link.Save()
Write-Output "Registered IMO AI Node for this user: $startup"
