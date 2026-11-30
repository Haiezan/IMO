$ErrorActionPreference = 'Stop'
$chunks = ConvertFrom-Json -InputObject ([Console]::In.ReadToEnd())
$speaker = New-Object -ComObject SAPI.SpVoice
$format = New-Object -ComObject SAPI.SpAudioFormat
$format.Type = 22  # SAFT22kHz16BitMono
foreach ($chunk in $chunks) {
    $token = New-Object -ComObject SAPI.SpObjectToken
    $token.SetId($chunk.token)
    $speaker.Voice = $token
    $speaker.Rate = $chunk.rate
    $stream = New-Object -ComObject SAPI.SpMemoryStream
    $stream.Format = $format
    $speaker.AudioOutputStream = $stream
    [void]$speaker.Speak($chunk.text, 16)  # SPF_IS_NOT_XML: treat all question text literally
    [IO.File]::WriteAllBytes((Join-Path (Get-Location) "$($chunk.index).pcm"), $stream.GetData())
}
