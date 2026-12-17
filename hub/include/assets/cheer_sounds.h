// =============================================================================
// Tappy Heroes — Stock quest-complete cheer phrases (16 kHz mono PCM)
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
} CheerSound;

#define kCheerSoundCount 8
#define kCheerSampleRate 16000

extern const int16_t cheer_good_job_pcm[];
extern const size_t cheer_good_job_pcm_len;
extern const int16_t cheer_well_done_pcm[];
extern const size_t cheer_well_done_pcm_len;
extern const int16_t cheer_you_did_it_pcm[];
extern const size_t cheer_you_did_it_pcm_len;
extern const int16_t cheer_awesome_pcm[];
extern const size_t cheer_awesome_pcm_len;
extern const int16_t cheer_nice_work_pcm[];
extern const size_t cheer_nice_work_pcm_len;
extern const int16_t cheer_way_to_go_pcm[];
extern const size_t cheer_way_to_go_pcm_len;
extern const int16_t cheer_high_five_pcm[];
extern const size_t cheer_high_five_pcm_len;
extern const int16_t cheer_super_star_pcm[];
extern const size_t cheer_super_star_pcm_len;

extern const CheerSound kCheerSounds[kCheerSoundCount];

#ifdef __cplusplus
}
#endif
