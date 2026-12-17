// =============================================================================
// Tappy Heroes — Stock quest-timeout encourage phrases (16 kHz mono PCM)
// Natural human voice synthesis — do not edit by hand.
// =============================================================================
#pragma once

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef struct {
    const int16_t* pcm;
    size_t sampleCount;
    const char* phrase;
} EncourageSound;

#define kEncourageSoundCount 6
#define kEncourageSampleRate 16000

extern const int16_t encourage_no_worries_next_time_pcm[];
extern const size_t encourage_no_worries_next_time_pcm_len;
extern const int16_t encourage_thats_okay_next_time_pcm[];
extern const size_t encourage_thats_okay_next_time_pcm_len;
extern const int16_t encourage_nice_try_soon_pcm[];
extern const size_t encourage_nice_try_soon_pcm_len;
extern const int16_t encourage_youve_got_this_pcm[];
extern const size_t encourage_youve_got_this_pcm_len;
extern const int16_t encourage_keep_going_next_pcm[];
extern const size_t encourage_keep_going_next_pcm_len;
extern const int16_t encourage_dont_worry_try_again_pcm[];
extern const size_t encourage_dont_worry_try_again_pcm_len;

extern const EncourageSound kEncourageSounds[kEncourageSoundCount];

#ifdef __cplusplus
}
#endif
