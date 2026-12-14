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
try {
    $guard = [IO.File]::Open((Join-Path $HomeDir 'node.lock'), 'OpenOrCreate', 'ReadWrite', 'None')
} catch [IO.IOException] {
    if (($_.Exception.HResult -band 0xffff) -eq 32) { exit 0 }
    throw
}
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
    if ($jobs[$Name]) {
        $jobs[$Name].Dispose()
        $jobs.Remove($Name)
    }
    try {
        $jobs[$Name] = Start-Process -FilePath $Executable -WindowStyle Hidden -PassThru -WorkingDirectory $HomeDir -ArgumentList $Arguments -RedirectStandardError (Join-Path $HomeDir "$Name.err")
    } catch {
        Write-Warning "Could not start $Name. Retrying in 10 seconds."
    }
}
function Test-AtlasOllamaListener {
    $client = New-Object System.Net.Sockets.TcpClient
    try {
        return ($client.ConnectAsync('127.0.0.1', 11434).Wait(1000) -and $client.Connected)
    } catch {
        return $false
    } finally {
        $client.Dispose()
    }
}
$missingOllama = 0
try {
    while ($true) {
        # Give Ollama's normal login app 30 seconds to start before recovering a missing service.
        if (Test-AtlasOllamaListener) { $missingOllama = 0 } else { $missingOllama++ }
        if ($missingOllama -ge 4) {
            $ollama = Get-Command ollama.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
            if ($ollama) { Start-AtlasBridgeProcess 'ollama' $ollama.Source @('serve') }
        }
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
        try { if (-not $child.HasExited) { $child.Kill() } } finally { $child.Dispose() }
    }
    $guard.Dispose()
}
