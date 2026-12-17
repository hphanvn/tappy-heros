# Quest-complete cheer phrases

Kid-safe spoken cheers played on the hub after a successful quest tap
(when Adventure Art has no CDN congrats WAV).

| File | Phrase |
| --- | --- |
| `good_job.wav` | Good job! |
| `well_done.wav` | Well done! |
| `you_did_it.wav` | You did it! |
| `awesome.wav` | Awesome! |
| `nice_work.wav` | Nice work! |
| `way_to_go.wav` | Way to go! |
| `high_five.wav` | High five! |
| `super_star.wav` | Super star! |

Format: **16 kHz mono PCM WAV** (same as parent voice notes).

Regenerate hub PCM bank + PWA TS bank:

```bash
python3 scripts/generate_cheer_sounds.py
```

Hub CLI smoke: `SOUND 8` (or `SOUND CHEER`).
