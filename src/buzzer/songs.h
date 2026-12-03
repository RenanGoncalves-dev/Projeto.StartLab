#pragma once

#include <Arduino.h>

// Frequências das notas musicais (Hz)
constexpr uint16_t REST = 0;

constexpr uint16_t NOTE_C4 = 262;
constexpr uint16_t NOTE_D4 = 294;
constexpr uint16_t NOTE_E4 = 330;
constexpr uint16_t NOTE_F4 = 349;
constexpr uint16_t NOTE_FS4 = 370;
constexpr uint16_t NOTE_G4 = 392;
constexpr uint16_t NOTE_GS4 = 415;
constexpr uint16_t NOTE_A4 = 440;
constexpr uint16_t NOTE_AS4 = 466;
constexpr uint16_t NOTE_B4 = 494;

constexpr uint16_t NOTE_C5 = 523;
constexpr uint16_t NOTE_CS5 = 554;
constexpr uint16_t NOTE_D5 = 587;
constexpr uint16_t NOTE_DS5 = 622;
constexpr uint16_t NOTE_E5 = 659;
constexpr uint16_t NOTE_F5 = 698;
constexpr uint16_t NOTE_FS5 = 740;
constexpr uint16_t NOTE_G5 = 784;
constexpr uint16_t NOTE_GS5 = 831;
constexpr uint16_t NOTE_A5 = 880;
constexpr uint16_t NOTE_AS5 = 932;
constexpr uint16_t NOTE_C6 = 1047;

struct Note {
  uint16_t freq;
  uint16_t durationMs;
  uint16_t gapMs;
};

struct Song {
  const char* id;
  const char* title;
  const char* subtitle;
  const Note* notes;
  size_t length;
};

// 1. Final Fantasy - Victory Fanfare
constexpr Note MELODY_FF_VICTORY[] = {
  {NOTE_C5, 130, 20}, {NOTE_C5, 130, 20}, {NOTE_C5, 130, 20}, {NOTE_C5, 400, 50},
  {NOTE_GS4, 400, 50}, {NOTE_AS4, 400, 50},
  {NOTE_C5, 150, 120}, {NOTE_AS4, 130, 20}, {NOTE_C5, 750, 0},
};

// 2. Star Wars - Marcha Imperial
constexpr Note MELODY_IMPERIAL_MARCH[] = {
  {NOTE_A4, 480, 40}, {NOTE_A4, 480, 40}, {NOTE_A4, 480, 40},
  {NOTE_F4, 340, 25}, {NOTE_C5, 140, 25},
  {NOTE_A4, 480, 40}, {NOTE_F4, 340, 25}, {NOTE_C5, 140, 25}, {NOTE_A4, 900, 80},

  {NOTE_E5, 480, 40}, {NOTE_E5, 480, 40}, {NOTE_E5, 480, 40},
  {NOTE_F5, 340, 25}, {NOTE_C5, 140, 25},
  {NOTE_GS4, 480, 40}, {NOTE_F4, 340, 25}, {NOTE_C5, 140, 25}, {NOTE_A4, 900, 0},
};

// 3. Zelda: Ocarina of Time - Zelda's Lullaby
constexpr Note MELODY_ZELDA_LULLABY[] = {
  {NOTE_B4, 580, 30}, {NOTE_D5, 290, 30}, {NOTE_A4, 850, 40},
  {NOTE_G4, 145, 20}, {NOTE_A4, 145, 20},
  {NOTE_B4, 580, 30}, {NOTE_D5, 290, 30}, {NOTE_A4, 850, 60},

  {NOTE_B4, 580, 30}, {NOTE_D5, 290, 30}, {NOTE_A5, 580, 30},
  {NOTE_G5, 290, 30}, {NOTE_D5, 850, 40},
  {NOTE_C5, 145, 20}, {NOTE_B4, 145, 20}, {NOTE_A4, 900, 0},
};

// 4. Zelda: Ocarina of Time - Song of Storms
constexpr Note MELODY_SONG_OF_STORMS[] = {
  {NOTE_D4, 150, 20}, {NOTE_F4, 150, 20}, {NOTE_D5, 580, 40},
  {NOTE_D4, 150, 20}, {NOTE_F4, 150, 20}, {NOTE_D5, 580, 40},
  {NOTE_E5, 440, 30}, {NOTE_F5, 150, 20}, {NOTE_E5, 150, 20},
  {NOTE_F5, 150, 20}, {NOTE_E5, 150, 20}, {NOTE_C5, 150, 20}, {NOTE_A4, 580, 40},

  {NOTE_A4, 290, 20}, {NOTE_D4, 290, 20}, {NOTE_F4, 150, 20},
  {NOTE_G4, 150, 20}, {NOTE_A4, 580, 40},
  {NOTE_A4, 290, 20}, {NOTE_D4, 290, 20}, {NOTE_F4, 150, 20},
  {NOTE_G4, 150, 20}, {NOTE_E4, 650, 0},
};

// 5. Super Mario Bros - Tema Principal
constexpr Note MELODY_MARIO[] = {
  {NOTE_E5, 140, 20}, {NOTE_E5, 140, 150}, {NOTE_E5, 140, 150},
  {NOTE_C5, 140, 20}, {NOTE_E5, 280, 30}, {NOTE_G5, 280, 300}, {NOTE_G4, 280, 300},

  {NOTE_C5, 280, 140}, {NOTE_G4, 280, 140}, {NOTE_E4, 280, 140},
  {NOTE_A4, 280, 20}, {NOTE_B4, 280, 20}, {NOTE_AS4, 140, 20}, {NOTE_A4, 280, 30},

  {NOTE_G4, 190, 20}, {NOTE_E5, 190, 20}, {NOTE_G5, 190, 20},
  {NOTE_A5, 280, 20}, {NOTE_F5, 140, 20}, {NOTE_G5, 140, 140},
  {NOTE_E5, 280, 20}, {NOTE_C5, 140, 20}, {NOTE_D5, 140, 20}, {NOTE_B4, 320, 0},
};

// 6. Tetris - Korobeiniki
constexpr Note MELODY_TETRIS[] = {
  {NOTE_E5, 380, 20}, {NOTE_B4, 190, 15}, {NOTE_C5, 190, 15},
  {NOTE_D5, 380, 20}, {NOTE_C5, 190, 15}, {NOTE_B4, 190, 15},
  {NOTE_A4, 380, 20}, {NOTE_A4, 190, 15}, {NOTE_C5, 190, 15},
  {NOTE_E5, 380, 20}, {NOTE_D5, 190, 15}, {NOTE_C5, 190, 15},

  {NOTE_B4, 380, 20}, {NOTE_B4, 190, 15}, {NOTE_C5, 190, 15},
  {NOTE_D5, 380, 20}, {NOTE_E5, 380, 20}, {NOTE_C5, 380, 20},
  {NOTE_A4, 380, 20}, {NOTE_A4, 420, 0},
};

// 7. Zelda: Ocarina of Time - Song of Time (Tema Classico da Ocarina)
constexpr Note MELODY_SONG_OF_TIME[] = {
  {NOTE_A4, 400, 30}, {NOTE_D4, 780, 40}, {NOTE_F4, 400, 30},
  {NOTE_A4, 400, 30}, {NOTE_D4, 780, 40}, {NOTE_F4, 400, 30},
  {NOTE_A4, 200, 20}, {NOTE_C5, 200, 20}, {NOTE_B4, 400, 30}, {NOTE_G4, 400, 30},
  {NOTE_F4, 200, 20}, {NOTE_G4, 200, 20}, {NOTE_A4, 400, 30}, {NOTE_D4, 400, 30},
  {NOTE_C4, 200, 20}, {NOTE_E4, 200, 20}, {NOTE_D4, 900, 0},
};

// 8. Zelda: Ocarina of Time - Saria's Song (Lost Woods)
constexpr Note MELODY_SARIAS_SONG[] = {
  {NOTE_F4, 170, 20}, {NOTE_A4, 170, 20}, {NOTE_B4, 340, 30},
  {NOTE_F4, 170, 20}, {NOTE_A4, 170, 20}, {NOTE_B4, 340, 30},
  {NOTE_F4, 170, 20}, {NOTE_A4, 170, 20}, {NOTE_B4, 170, 20}, {NOTE_E5, 170, 20},
  {NOTE_D5, 340, 30}, {NOTE_B4, 170, 20}, {NOTE_C5, 170, 20}, {NOTE_B4, 170, 20},
  {NOTE_G4, 170, 20}, {NOTE_E4, 520, 40},
  {NOTE_D4, 170, 20}, {NOTE_E4, 170, 20}, {NOTE_G4, 170, 20}, {NOTE_E4, 650, 0},
};

// 9. Zelda: Breath of the Wild - Main Theme (Opening)
constexpr Note MELODY_BOTW_OPENING[] = {
  {NOTE_CS5, 240, 20}, {NOTE_FS5, 680, 40}, {NOTE_E5, 240, 20}, {NOTE_D5, 240, 20},
  {NOTE_CS5, 480, 30}, {NOTE_B4, 240, 20}, {NOTE_CS5, 240, 20}, {NOTE_A4, 720, 50},

  {NOTE_A4, 240, 20}, {NOTE_B4, 240, 20}, {NOTE_CS5, 440, 30}, {NOTE_D5, 240, 20},
  {NOTE_E5, 440, 30}, {NOTE_CS5, 240, 20}, {NOTE_B4, 720, 50},

  {NOTE_CS5, 240, 20}, {NOTE_FS5, 680, 40}, {NOTE_E5, 240, 20}, {NOTE_D5, 240, 20},
  {NOTE_CS5, 480, 30}, {NOTE_B4, 240, 20}, {NOTE_CS5, 240, 20}, {NOTE_A4, 720, 50},

  {NOTE_FS4, 240, 20}, {NOTE_A4, 240, 20}, {NOTE_B4, 440, 30}, {NOTE_CS5, 240, 20},
  {NOTE_B4, 240, 20}, {NOTE_A4, 240, 20}, {NOTE_GS4, 240, 20}, {NOTE_FS4, 900, 0},
};

// 10. O Rei Leao - Hoje a Noite na Grande Selva (The Lion Sleeps Tonight)
constexpr Note MELODY_LION_SLEEPS[] = {
  // Parte 1: "Na selva, a grande selva, o leao dorme em paz"
  {NOTE_C5, 210, 25}, {NOTE_D5, 210, 25}, {NOTE_E5, 210, 25}, {NOTE_D5, 640, 280}, {NOTE_E5, 210, 25},
  {NOTE_F5, 430, 35}, {NOTE_E5, 210, 25}, {NOTE_D5, 210, 25}, {NOTE_C5, 850, 80},
  {NOTE_D5, 210, 25}, {NOTE_E5, 210, 25}, {NOTE_D5, 430, 35}, {NOTE_C5, 430, 35}, {NOTE_E5, 430, 35},
  {NOTE_D5, 1280, 580},

  // Parte 2: refrao agudo ("Weee-ee-ee-ee / A-wim-o-weh")
  {NOTE_G5, 430, 35}, {NOTE_E5, 210, 25}, {NOTE_D5, 640, 280}, {NOTE_E5, 210, 25},
  {NOTE_G5, 210, 25}, {NOTE_F5, 430, 35}, {NOTE_E5, 210, 25}, {NOTE_D5, 210, 25}, {NOTE_C5, 640, 60},
  {NOTE_D5, 210, 25}, {NOTE_E5, 210, 25}, {NOTE_D5, 430, 35}, {NOTE_C5, 430, 35}, {NOTE_E5, 430, 35},
  {NOTE_D5, 850, 80}, {NOTE_C5, 900, 0},
};

// 11. Neon Genesis Evangelion - A Cruel Angel's Thesis
constexpr Note MELODY_EVANGELION[] = {
  {NOTE_C5, 420, 40}, {NOTE_DS5, 420, 40}, {NOTE_F5, 315, 30}, {NOTE_DS5, 315, 30}, {NOTE_F5, 210, 20},
  {NOTE_F5, 210, 20}, {NOTE_F5, 210, 20}, {NOTE_AS5, 210, 20}, {NOTE_GS5, 210, 20}, {NOTE_G5, 105, 10}, {NOTE_F5, 210, 20}, {NOTE_G5, 530, 45},
  {NOTE_G5, 420, 40}, {NOTE_AS5, 420, 40}, {NOTE_C6, 315, 30}, {NOTE_F5, 315, 30}, {NOTE_DS5, 210, 20},
  {NOTE_AS5, 210, 20}, {NOTE_AS5, 210, 20}, {NOTE_G5, 210, 20}, {NOTE_AS5, 210, 20}, {NOTE_AS5, 315, 30}, {NOTE_C6, 530, 120},

  {NOTE_C5, 420, 40}, {NOTE_DS5, 420, 40}, {NOTE_F5, 315, 30}, {NOTE_DS5, 315, 30}, {NOTE_F5, 210, 20},
  {NOTE_F5, 210, 20}, {NOTE_F5, 210, 20}, {NOTE_AS5, 210, 20}, {NOTE_GS5, 210, 20}, {NOTE_G5, 105, 10}, {NOTE_F5, 210, 20}, {NOTE_G5, 530, 45},
  {NOTE_G5, 420, 40}, {NOTE_AS5, 420, 40}, {NOTE_C6, 315, 30}, {NOTE_F5, 315, 30}, {NOTE_DS5, 210, 20},
  {NOTE_AS5, 210, 20}, {NOTE_AS5, 210, 20}, {NOTE_G5, 210, 20}, {NOTE_AS5, 210, 20}, {NOTE_AS5, 315, 30}, {NOTE_C6, 920, 0},
};

constexpr Song SONGS[] = {
  {"imperial", "Marcha Imperial", "Star Wars", MELODY_IMPERIAL_MARCH, sizeof(MELODY_IMPERIAL_MARCH) / sizeof(Note)},
  {"song_of_time", "Song of Time", "Zelda: Ocarina of Time (Classico)", MELODY_SONG_OF_TIME, sizeof(MELODY_SONG_OF_TIME) / sizeof(Note)},
  {"sarias_song", "Saria's Song (Lost Woods)", "Zelda: Ocarina of Time", MELODY_SARIAS_SONG, sizeof(MELODY_SARIAS_SONG) / sizeof(Note)},
  {"zelda_lullaby", "Zelda's Lullaby", "Zelda: Ocarina of Time", MELODY_ZELDA_LULLABY, sizeof(MELODY_ZELDA_LULLABY) / sizeof(Note)},
  {"song_of_storms", "Song of Storms", "Zelda: Ocarina of Time", MELODY_SONG_OF_STORMS, sizeof(MELODY_SONG_OF_STORMS) / sizeof(Note)},
  {"botw_opening", "Breath of the Wild", "Zelda: Opening / Main Theme", MELODY_BOTW_OPENING, sizeof(MELODY_BOTW_OPENING) / sizeof(Note)},
  {"rei_leao", "Hoje à Noite na Grande Selva", "O Rei Leão", MELODY_LION_SLEEPS, sizeof(MELODY_LION_SLEEPS) / sizeof(Note)},
  {"evangelion", "A Cruel Angel's Thesis", "Neon Genesis Evangelion", MELODY_EVANGELION, sizeof(MELODY_EVANGELION) / sizeof(Note)},
  {"final_fantasy", "Victory Fanfare", "Final Fantasy", MELODY_FF_VICTORY, sizeof(MELODY_FF_VICTORY) / sizeof(Note)},
  {"mario", "Super Mario Bros", "Tema Principal", MELODY_MARIO, sizeof(MELODY_MARIO) / sizeof(Note)},
  {"tetris", "Tetris (Korobeiniki)", "Tema Classico", MELODY_TETRIS, sizeof(MELODY_TETRIS) / sizeof(Note)},
};

constexpr size_t SONG_COUNT = sizeof(SONGS) / sizeof(Song);
