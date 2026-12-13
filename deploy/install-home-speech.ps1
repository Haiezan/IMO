# One speech worker per signed-in Windows computer, one cloud port per computer.
param(
    [Parameter(Mandatory)][ValidatePattern('^[a-zA-Z0-9][a-zA-Z0-9.-]*$')][string]$ServerAlias,
    [Parameter(Mandatory)][ValidateRange(1024,65535)][int]$RemotePort,
    [string]$Python = 'python.exe'
)
$ErrorActionPreference = 'Stop'
$pythonPath = (Get-Command $Python -CommandType Application | Select-Object -First 1).Source
$root = Split-Path $PSScriptRoot -Parent
$folder = Join-Path $env:LOCALAPPDATA 'IMO\Speech'
$deploy = Join-Path $folder 'deploy'
New-Item -ItemType Directory -Force -Path $deploy | Out-Null
foreach ($file in @('home_speech.py','host_speech.py','host-speech.ps1')) {
    Copy-Item -LiteralPath (Join-Path $root $file) -Destination $folder
}
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'start-home-speech.ps1') -Destination $deploy
Push-Location $folder
try {
    & $pythonPath -B -c 'import host_speech as s,home_speech; assert s.edge_tts and s.FFMPEG'
    if ($LASTEXITCODE -ne 0) { throw 'Missing speech dependencies' }
} finally { Pop-Location }
$startup = [Environment]::GetFolderPath('Startup')
$path = Join-Path $startup 'IMO Speech.lnk'
$link = (New-Object -ComObject WScript.Shell).CreateShortcut($path)
$link.TargetPath = (Get-Command powershell.exe -CommandType Application | Select-Object -First 1).Source
$link.WorkingDirectory = $folder
$link.Arguments = '-NoProfile -WindowStyle Hidden -File "' + $deploy + '\start-home-speech.ps1" -ServerAlias ' + $ServerAlias + ' -RemotePort ' + $RemotePort + ' -OnlineXiaoxiao -OnlineEnglish -Python "' + $pythonPath + '"'
$link.WindowStyle = 7
$link.Description = 'IMO household speech'
$link.Save()
Write-Output $path
