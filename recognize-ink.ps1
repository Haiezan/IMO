$ErrorActionPreference = "Stop"
Add-Type -Path (Join-Path $env:CommonProgramFiles 'Microsoft Shared\Ink\Microsoft.Ink.dll')
Add-Type -AssemblyName System.Drawing
$recognizer = (New-Object Microsoft.Ink.Recognizers) | Where-Object { $_.Languages -contains 2052 } | Select-Object -First 1
if (!$recognizer) { exit 2 }
$ink = New-Object Microsoft.Ink.Ink
$payload = [Console]::In.ReadToEnd() | ConvertFrom-Json
foreach ($line in $payload.strokes) {
    [System.Drawing.Point[]]$points = foreach ($point in $line) {
        New-Object System.Drawing.Point ([int]($point[0] * 20)), ([int]($point[1] * 20))
    }
    $null = $ink.CreateStroke($points)
}
$context = $recognizer.CreateRecognizerContext()
$context.Strokes = $ink.Strokes
$status = [Microsoft.Ink.RecognitionStatus]::NoError
$result = $context.Recognize([ref]$status)
if ($status -eq 'NoError' -and $result.TopString.Trim().Length -eq 1) {
    # Emit a numeric code point independent of the host console encoding.
    [int][char]$result.TopString.Trim()
}
