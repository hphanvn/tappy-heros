# Synthesize phrases using Windows.Media.SpeechSynthesis (Microsoft Linda)
[System.Reflection.Assembly]::LoadWithPartialName('System.Runtime.WindowsRuntime') | Out-Null
Add-Type -AssemblyName System.IO

$synth = New-Object Windows.Media.SpeechSynthesis.SpeechSynthesizer
$voice = [Windows.Media.SpeechSynthesis.SpeechSynthesizer, Windows.Media, ContentType=WindowsRuntime]::AllVoices | Where-Object { $_.DisplayName -like "*Linda*" } | Select-Object -First 1
if (-not $voice) {
    $voice = [Windows.Media.SpeechSynthesis.SpeechSynthesizer, Windows.Media, ContentType=WindowsRuntime]::AllVoices | Where-Object { $_.DisplayName -like "*Zira*" } | Select-Object -First 1
}
Write-Host "Using voice: $($voice.DisplayName)"
$synth.Voice = $voice

$asTaskGeneric = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.IsGenericMethod } | Select-Object -First 1
$asTaskStream = $asTaskGeneric.MakeGenericMethod([Windows.Media.SpeechSynthesis.SpeechSynthesisStream])

$outDir = ".tmp/synthesized"
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

$items = @(
    @{ slug = "cheer_good_job"; text = "Good job!" },
    @{ slug = "cheer_well_done"; text = "Well done!" },
    @{ slug = "cheer_you_did_it"; text = "You did it!" },
    @{ slug = "cheer_awesome"; text = "Awesome!" },
    @{ slug = "cheer_nice_work"; text = "Nice work!" },
    @{ slug = "cheer_way_to_go"; text = "Way to go!" },
    @{ slug = "cheer_high_five"; text = "High five!" },
    @{ slug = "cheer_super_star"; text = "Super star!" },
    @{ slug = "encourage_no_worries_next_time"; text = "No worries, try again next time!" },
    @{ slug = "encourage_thats_okay_next_time"; text = "That's okay, you'll get it next time!" },
    @{ slug = "encourage_nice_try_soon"; text = "Nice try! Try again soon!" },
    @{ slug = "encourage_youve_got_this"; text = "You've got this next time!" },
    @{ slug = "encourage_keep_going_next"; text = "Keep going, try again next time!" },
    @{ slug = "encourage_dont_worry_try_again"; text = "Don't worry, try again next time!" }
)

foreach ($item in $items) {
    $slug = $item.slug
    $text = $item.text
    Write-Host "Synthesizing '$slug': `"$text`""
    $op = $synth.SynthesizeTextToStreamAsync($text)
    $task = $asTaskStream.Invoke($null, @($op))
    $stream = $task.GetAwaiter().GetResult()

    $netStream = [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($stream)
    $outPath = Join-Path $outDir "$slug.wav"
    $fileStream = [System.IO.File]::Create($outPath)
    $netStream.CopyTo($fileStream)
    $fileStream.Close()
    $netStream.Close()
    Write-Host "  -> Wrote $outPath ($($stream.Size) bytes)"
}

Write-Host "All phrases synthesized successfully!"

