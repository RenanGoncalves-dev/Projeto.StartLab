#pragma once

#include <Arduino.h>
#include <cstring>
#include "../buzzer/songs.h"

constexpr uint8_t BUZZER_PIN = 23;
constexpr uint8_t BUZZER_LEDC_CHANNEL = 0;

static int buzzerSongIndex = -1;
static size_t buzzerNoteIndex = 0;
static bool buzzerInGap = false;
static uint32_t buzzerPhaseStartMs = 0;

inline void initBuzzer() {
  pinMode(BUZZER_PIN, OUTPUT);
  digitalWrite(BUZZER_PIN, LOW);
  ledcSetup(BUZZER_LEDC_CHANNEL, 1000, 8);
  ledcAttachPin(BUZZER_PIN, BUZZER_LEDC_CHANNEL);
  ledcWriteTone(BUZZER_LEDC_CHANNEL, 0);
}

inline void stopBuzzerPlayback() {
  ledcWriteTone(BUZZER_LEDC_CHANNEL, 0);
  buzzerSongIndex = -1;
  buzzerNoteIndex = 0;
  buzzerInGap = false;
}

inline void startBuzzerNote(const Note& note) {
  ledcWriteTone(BUZZER_LEDC_CHANNEL, (note.freq == REST) ? 0 : note.freq);
  buzzerInGap = false;
  buzzerPhaseStartMs = millis();
}

inline void advanceBuzzerNote(const Song& song) {
  buzzerNoteIndex++;
  if (buzzerNoteIndex >= song.length) {
    if (Serial) {
      Serial.println("[BUZZER] Musica finalizada.");
    }
    stopBuzzerPlayback();
    return;
  }
  startBuzzerNote(song.notes[buzzerNoteIndex]);
}

inline void startBuzzerSong(int index) {
  if (index < 0 || index >= static_cast<int>(SONG_COUNT) || SONGS[index].length == 0) {
    stopBuzzerPlayback();
    return;
  }
  buzzerSongIndex = index;
  buzzerNoteIndex = 0;
  startBuzzerNote(SONGS[buzzerSongIndex].notes[0]);
  if (Serial) {
    Serial.printf("[BUZZER] Tocando: %s (%s)\n",
                  SONGS[buzzerSongIndex].title,
                  SONGS[buzzerSongIndex].subtitle);
  }
}

inline bool startBuzzerSongById(const char* id) {
  if (!id || id[0] == '\0') return false;
  for (size_t i = 0; i < SONG_COUNT; ++i) {
    if (strcmp(id, SONGS[i].id) == 0) {
      startBuzzerSong(static_cast<int>(i));
      return true;
    }
  }
  return false;
}

inline void updateBuzzerPlayback() {
  if (buzzerSongIndex < 0) return;

  const Song& song = SONGS[buzzerSongIndex];
  const Note& note = song.notes[buzzerNoteIndex];
  uint32_t elapsed = millis() - buzzerPhaseStartMs;

  if (!buzzerInGap) {
    if (elapsed < note.durationMs) return;
    ledcWriteTone(BUZZER_LEDC_CHANNEL, 0);
    if (note.gapMs > 0) {
      buzzerInGap = true;
      buzzerPhaseStartMs = millis();
      return;
    }
    advanceBuzzerNote(song);
    return;
  }

  if (elapsed >= note.gapMs) {
    advanceBuzzerNote(song);
  }
}

inline bool isBuzzerPlaying() {
  return buzzerSongIndex >= 0;
}

inline const Song* getCurrentBuzzerSong() {
  if (buzzerSongIndex < 0 || buzzerSongIndex >= static_cast<int>(SONG_COUNT)) {
    return nullptr;
  }
  return &SONGS[buzzerSongIndex];
}
