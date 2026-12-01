# The mathatlas-model alias and its pinned host key belong to this Windows user.
$ErrorActionPreference = 'Stop'
$ssh = (Get-Command ssh.exe -CommandType Application -ErrorAction Stop).Source
$sshArguments = @(
    '-N', '-T',
    '-o', 'BatchMode=yes',
    '-o', 'StrictHostKeyChecking=yes',
    '-o', 'IdentitiesOnly=yes',
    '-o', 'ExitOnForwardFailure=yes',
    '-o', 'ConnectTimeout=10',
    '-o', 'ServerAliveInterval=30',
    '-o', 'ServerAliveCountMax=3',
    '-R', '127.0.0.1:11434:127.0.0.1:11434',
    'mathatlas-model'
)

while ($true) {
    & $ssh @sshArguments
    Write-Warning "SSH exited with code $LASTEXITCODE. Reconnecting in 10 seconds."
    Start-Sleep -Seconds 10
}
