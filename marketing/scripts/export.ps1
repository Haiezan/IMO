$ErrorActionPreference = 'Stop'
$dir = Join-Path $PSScriptRoot '../presentation'
$ppt = Get-ChildItem -LiteralPath $dir -Filter '*.pptx' | Select-Object -First 1
$app = New-Object -ComObject PowerPoint.Application
try {
    $deck = $app.Presentations.Open($ppt.FullName, -1, 0, 0)
    try {
        $deck.SaveAs([IO.Path]::ChangeExtension($ppt.FullName,'.pdf'),32)
        $preview = New-Item -ItemType Directory -Path (Join-Path $dir 'preview') -Force
        foreach ($slide in $deck.Slides) {
            foreach ($shape in $slide.Shapes) {
                if ($shape.HasTextFrame -and $shape.TextFrame.HasText) {
                    $range = $shape.TextFrame.TextRange
                    if ($range.BoundHeight -gt ($shape.Height + 5) -or $range.BoundWidth -gt ($shape.Width + 5)) {
                        throw ("Text exceeds box on slide {0}, shape {1}" -f $slide.SlideIndex, $shape.Name)
                    }
                }
            }
            $slide.Export((Join-Path $preview.FullName ('{0:D2}.png' -f $slide.SlideIndex)), 'PNG', 1600, 900)
        }
    } finally { $deck.Close() }
} finally { $app.Quit() }
