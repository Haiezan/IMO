param([Parameter(Mandatory=$true)][string]$Manifest)
$ErrorActionPreference='Stop'
$voice=New-Object -ComObject SAPI.SpVoice
$selected=@($voice.GetVoices() | Where-Object { $_.GetDescription() -match 'Huihui|Chinese' })
if (!$selected.Count) { throw 'Install a local Simplified Chinese SAPI voice.' }
$voice.Voice=$selected[0]
$voice.Rate=0
$items=Get-Content -Raw -Encoding UTF8 -LiteralPath $Manifest | ConvertFrom-Json
foreach ($item in $items) {
    $stream=New-Object -ComObject SAPI.SpFileStream
    $stream.Format.Type=22
    $stream.Open($item.path,3,$false)
    try {
        $voice.AudioOutputStream=$stream
        [void]$voice.Speak($item.text)
    } finally {$stream.Close()}
}
