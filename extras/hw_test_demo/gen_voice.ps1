Add-Type -AssemblyName System.Speech
$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
$synth.SetOutputToWaveFile("extras/hw_test_demo/voice.wav")
$synth.Speak("Welcome to Tappy Heroes.")
$synth.Dispose()
Write-Host "Voice WAV successfully generated!"

