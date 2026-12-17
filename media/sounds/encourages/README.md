# Quest-timeout encourage phrases

Kid-safe spoken encouragement when a quest estimate window expires
(Time's up miss overlay) — warm support, never shame.

| File | Phrase |
| --- | --- |
| `no_worries_next_time.wav` | No worries, try again next time! |
| `thats_okay_next_time.wav` | That's okay, you'll get it next time! |
| `nice_try_soon.wav` | Nice try! Try again soon! |
| `youve_got_this.wav` | You've got this next time! |
| `keep_going_next.wav` | Keep going, try again next time! |
| `dont_worry_try_again.wav` | Don't worry, try again next time! |

Format: **16 kHz mono PCM WAV** (same as cheer bank / parent voice notes).

Regenerate hub PCM bank + PWA TS bank:

```bash
python3 scripts/generate_encourage_sounds.py
```

Hub CLI smoke: `SOUND 9` (or `SOUND ENCOURAGE`).
