param([string]$Python = 'python.exe', [switch]$OnlineXiaoxiao, [switch]$OnlineEnglish)

$ErrorActionPreference = 'Stop'
$onlineVoices = @($env:MATHATLAS_HOME_VOICES -split ',' | Where-Object { $_ })
if ($OnlineXiaoxiao) { $onlineVoices += 'zh-CN-XiaoxiaoNeural' }
if ($OnlineEnglish) { $onlineVoices += 'en-US-JennyNeural','en-US-GuyNeural','en-GB-SoniaNeural' }
if ($onlineVoices) { $env:MATHATLAS_HOME_VOICES = ($onlineVoices | Select-Object -Unique) -join ',' }
$workerPath = Join-Path (Split-Path -Parent $PSScriptRoot) 'home_speech.py'
$pythonPath = (Get-Command $Python -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
$sshPath = (Get-Command ssh.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
$sshArguments = @(
    '-N', '-T',
    '-o', 'BatchMode=yes',
    '-o', 'StrictHostKeyChecking=yes',
    '-o', 'IdentitiesOnly=yes',
    '-o', 'ExitOnForwardFailure=yes',
    '-o', 'ConnectTimeout=10',
    '-o', 'ServerAliveInterval=30',
    '-o', 'ServerAliveCountMax=3',
    '-R', '127.0.0.1:18779:127.0.0.1:18779',
    'mathatlas-model'
)
$worker = $null
$connection = $null
try {
    while ($true) {
        if (-not $worker -or $worker.HasExited) {
            if ($worker) { $worker.Dispose() }
            $worker = Start-Process -FilePath $pythonPath -ArgumentList ('-B "{0}"' -f $workerPath) -WindowStyle Hidden -PassThru
        }
        if (-not $connection -or $connection.HasExited) {
            if ($connection) { $connection.Dispose() }
            $connection = Start-Process -FilePath $sshPath -ArgumentList $sshArguments -WindowStyle Hidden -PassThru
        }
        Start-Sleep -Seconds 10
    }
} finally {
    foreach ($child in @($worker, $connection)) {
        if ($child) {
            if (-not $child.HasExited) { $child.Kill() }
            $child.Dispose()
        }
    }
}
