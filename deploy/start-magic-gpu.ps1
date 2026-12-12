# Run as the signed-in operator. Only the family worker's loopback port is
# forwarded. The cloud never mounts the PC's model directory or SQLite file.
param(
    [Parameter(Mandatory)][string]$ServerAlias,
    [string]$Bridge = (Join-Path $env:LOCALAPPDATA 'IMO\Paintbrush\family-bridge'),
    [string]$Runtime = (Join-Path $env:LOCALAPPDATA 'IMO\Paintbrush\sd15-v1')
)
$ErrorActionPreference = 'Stop'
if ($ServerAlias -notmatch '^[a-zA-Z0-9][a-zA-Z0-9.-]*$') { throw 'Expected a configured SSH alias.' }
$ssh = (Get-Command ssh.exe -CommandType Application -ErrorAction Stop).Source
$python = Join-Path $Runtime 'runtime\Scripts\python.exe'
$env:MATHATLAS_MAGIC_DIFFUSERS = Join-Path $Runtime 'sd15'
$env:MATHATLAS_MAGIC_SD_MODEL = 'c83908253f'
$env:MATHATLAS_MAGIC_GPU_LINK = $null
$env:HF_HUB_OFFLINE = '1'
$env:PYTHONUTF8 = '1'
$app = Join-Path $Bridge 'app'
foreach ($path in @($python, $env:MATHATLAS_MAGIC_DIFFUSERS, (Join-Path $app 'magic_gpu_host.py'), (Join-Path $Bridge 'bridge.key'))) {
    if (-not (Test-Path -LiteralPath $path)) { throw "Missing GPU worker prerequisite: $path" }
}
$options = @(
    '-N', '-T', '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes',
    '-o', 'ExitOnForwardFailure=yes', '-o', 'ConnectTimeout=12',
    '-o', 'ServerAliveInterval=20', '-o', 'ServerAliveCountMax=3',
    '-R', '127.0.0.1:18786:127.0.0.1:18786', $ServerAlias
)
$guard = [IO.File]::Open((Join-Path $Bridge 'worker.lock'), 'OpenOrCreate', 'ReadWrite', 'None')
$worker = $null
$tunnel = $null
try {
    while ($true) {
        if (-not $worker -or $worker.HasExited) {
            $worker = Start-Process -FilePath $python -WindowStyle Hidden -WorkingDirectory $app -PassThru -ArgumentList @('-B','-u','magic_gpu_host.py','--key-file','..\bridge.key') -RedirectStandardOutput (Join-Path $Bridge 'worker.log') -RedirectStandardError (Join-Path $Bridge 'worker.err')
        }
        if (-not $tunnel -or $tunnel.HasExited) {
            $tunnel = Start-Process -FilePath $ssh -WindowStyle Hidden -WorkingDirectory $Bridge -PassThru -ArgumentList $options -RedirectStandardError (Join-Path $Bridge 'tunnel.err')
        }
        Start-Sleep -Seconds 15
    }
} finally {
    foreach ($child in @($worker, $tunnel)) {
        if ($child -and -not $child.HasExited) { $child.Kill() }
    }
    $guard.Dispose()
}
