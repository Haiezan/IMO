param(
    [Parameter(Mandatory)][string]$ServerAlias,
    [ValidateRange(1024,65535)][int]$RemotePort = 11435,
    [ValidateRange(1024,65535)][int]$OwnerPort = 19435,
    [switch]$WithOwner,
    [string]$HomeDir = (Join-Path $env:LOCALAPPDATA 'IMO\AI')
)
$ErrorActionPreference = 'Stop'
if ($ServerAlias -notmatch '^[a-zA-Z0-9][a-zA-Z0-9.-]*$') { throw 'Expected an SSH alias' }
$ssh = (Get-Command ssh.exe -CommandType Application | Select-Object -First 1).Source
New-Item -ItemType Directory -Path $HomeDir -Force | Out-Null
$guard = [IO.File]::Open((Join-Path $HomeDir 'node.lock'), 'OpenOrCreate', 'ReadWrite', 'None')
$options = @('-N','-T','-o','BatchMode=yes','-o','StrictHostKeyChecking=yes',
    '-o','ExitOnForwardFailure=yes','-o','ConnectTimeout=10',
    '-o','ServerAliveInterval=15','-o','ServerAliveCountMax=3')
$env:PYTHONUTF8 = '1'
$bin = Join-Path $env:LOCALAPPDATA 'OpenAI\Codex\bin'
$cli = Get-ChildItem -Path "$bin\*\codex.exe" -File -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1
if ($cli) { $env:Path = $cli.DirectoryName + ';' + $env:Path }
$jobs = @{}
function Start-AtlasBridgeProcess($Name, $Executable, $Arguments) {
    if ($jobs[$Name] -and -not $jobs[$Name].HasExited) { return }
    $jobs[$Name] = Start-Process -FilePath $Executable -WindowStyle Hidden -PassThru -WorkingDirectory $HomeDir -ArgumentList $Arguments -RedirectStandardError (Join-Path $HomeDir "$Name.err")
}
try {
    while ($true) {
        Start-AtlasBridgeProcess 'ollama-link' $ssh ($options + @('-R',"127.0.0.1:$($RemotePort):127.0.0.1:11434",$ServerAlias))
        if ($WithOwner) {
            try {
                $python = (Get-Command python.exe -CommandType Application | Select-Object -First 1).Source
                Start-AtlasBridgeProcess 'owner' $python @('-B','-u','ai_owner.py','--key-file','bridge.key','--port',$OwnerPort)
                Start-AtlasBridgeProcess 'owner-link' $ssh ($options + @('-R',"127.0.0.1:$($OwnerPort):127.0.0.1:$OwnerPort",$ServerAlias))
            } catch { Write-Warning 'Could not start personal lesson service' }
        }
        Start-Sleep -Seconds 10
    }
} finally {
    foreach ($child in $jobs.Values) {
        if (-not $child.HasExited) { $child.Kill() }
    }
    $guard.Dispose()
}
