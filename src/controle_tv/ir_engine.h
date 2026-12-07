#pragma once

#include <Arduino.h>
#include <IRremoteESP8266.h>
#include <IRsend.h>
#include <Preferences.h>
#include <cstring>
#include "ir_codes.h"

constexpr uint16_t IR_LED_PIN = 4; // Base do BC547 via resistor de 1 kOhm
constexpr char NVS_NAMESPACE[] = "philips_ir";

static IRsend irsend(IR_LED_PIN);
static Preferences preferences;

static uint8_t activeProfile = PROFILE_RC6;
static uint8_t activeNecSub = NEC_SUB_02FD;
static bool rc5Toggle = false;
static bool rc6Toggle = false;
static bool tvPowerOn = false;
static bool tvPowerKnown = false;
static char lastSignalSummary[128] = "Nenhum comando enviado ainda.";

inline void copyStr(char* dst, size_t dstSize, const char* src) {
  if (!dst || dstSize == 0) return;
  if (!src) {
    dst[0] = '\0';
    return;
  }
  snprintf(dst, dstSize, "%s", src);
}

inline void formatHex(uint64_t value, uint8_t minDigits, char* out, size_t outSize) {
  if (!out || outSize == 0) return;
  snprintf(out, outSize, "0x%0*llX", minDigits, static_cast<unsigned long long>(value));
}

inline void jsonEscapeTo(const char* src, char* dst, size_t dstSize) {
  if (!dst || dstSize == 0) return;
  if (!src) {
    dst[0] = '\0';
    return;
  }

  size_t outIdx = 0;
  for (size_t i = 0; src[i] != '\0'; ++i) {
    uint8_t uc = static_cast<uint8_t>(src[i]);
    if (uc == '"' || uc == '\\') {
      if (outIdx + 2 >= dstSize) break;
      dst[outIdx++] = '\\';
      dst[outIdx++] = static_cast<char>(uc);
    } else if (uc == '\n') {
      if (outIdx + 2 >= dstSize) break;
      dst[outIdx++] = '\\';
      dst[outIdx++] = 'n';
    } else if (uc == '\r') {
      if (outIdx + 2 >= dstSize) break;
      dst[outIdx++] = '\\';
      dst[outIdx++] = 'r';
    } else if (uc == '\t') {
      if (outIdx + 2 >= dstSize) break;
      dst[outIdx++] = '\\';
      dst[outIdx++] = 't';
    } else if (uc < 0x20) {
      continue;
    } else {
      if (outIdx + 1 >= dstSize) break;
      dst[outIdx++] = static_cast<char>(uc);
    }
  }
  dst[outIdx] = '\0';
}

inline const char* getProfileLabel(uint8_t profile, uint8_t necSub) {
  switch (profile) {
    case PROFILE_RC5:
      return "Perfil A - RC5 (12-bit)";
    case PROFILE_RC6:
      return "Philips 58PUG6654/78 (RC6 20-bit)";
    case PROFILE_NEC:
      return (necSub == NEC_SUB_02FD)
                 ? "Perfil C1 - NEC (0x02FD)"
                 : "Perfil C2 - NEC (0x20DF)";
    default:
      return "Desconhecido";
  }
}

inline const char* getTvPowerStateCode() {
  if (!tvPowerKnown) return "unknown";
  return tvPowerOn ? "on" : "off";
}

inline void setTvPowerState(bool on, bool known, bool updateSummary = false) {
  bool nextOn = known ? on : false;
  bool changed = (tvPowerOn != nextOn || tvPowerKnown != known);
  tvPowerOn = nextOn;
  tvPowerKnown = known;

  if (changed && preferences.begin(NVS_NAMESPACE, false)) {
    preferences.putBool("tv_known", tvPowerKnown);
    preferences.putBool("tv_power", tvPowerOn);
    preferences.end();
  }

  if (updateSummary) {
    if (!tvPowerKnown) {
      copyStr(lastSignalSummary, sizeof(lastSignalSummary), "Estado da TV: nao informado");
    } else if (tvPowerOn) {
      copyStr(lastSignalSummary, sizeof(lastSignalSummary), "Estado informado: TV LIGADA (sem IR)");
    } else {
      copyStr(lastSignalSummary, sizeof(lastSignalSummary), "Estado informado: TV DESLIGADA (sem IR)");
    }
  }

  if (changed && Serial) {
    Serial.printf("[TV] Estado atualizado: %s\n", getTvPowerStateCode());
  }
}

inline void loadSettingsFromNVS() {
  uint8_t savedProfile = PROFILE_RC6;
  uint8_t savedNecSub = NEC_SUB_02FD;
  bool savedKnown = false;
  bool savedPower = false;
  if (preferences.begin(NVS_NAMESPACE, false)) {
    savedProfile = preferences.getUChar("profile", PROFILE_RC6);
    savedNecSub = preferences.getUChar("nec_sub", NEC_SUB_02FD);
    savedKnown = preferences.getBool("tv_known", false);
    savedPower = preferences.getBool("tv_power", false);
    preferences.end();
  }

  activeProfile = (savedProfile <= PROFILE_NEC) ? savedProfile : PROFILE_RC6;
  activeNecSub = (savedNecSub <= NEC_SUB_20DF) ? savedNecSub : NEC_SUB_02FD;
  tvPowerKnown = savedKnown;
  tvPowerOn = savedKnown ? savedPower : false;

  if (Serial) {
    Serial.printf("[NVS] Perfil carregado: %s | TV: %s\n",
                  getProfileLabel(activeProfile, activeNecSub),
                  getTvPowerStateCode());
  }
}

inline void saveSettingsToNVS(uint8_t profile, uint8_t necSub) {
  activeProfile = (profile <= PROFILE_NEC) ? profile : PROFILE_RC6;
  activeNecSub = (necSub <= NEC_SUB_20DF) ? necSub : NEC_SUB_02FD;

  preferences.begin(NVS_NAMESPACE, false);
  preferences.putUChar("profile", activeProfile);
  preferences.putUChar("nec_sub", activeNecSub);
  preferences.end();

  Serial.printf("[NVS] Perfil salvo: %s\n", getProfileLabel(activeProfile, activeNecSub));
}

inline IrSendReport sendRC5Code(uint8_t cmd, const char* btnLabel) {
  IrSendReport rep;
  rep.ok = true;
  copyStr(rep.button, sizeof(rep.button), btnLabel);

  if (cmd < 0x40) {
    uint64_t code = (static_cast<uint64_t>(cmd) & 0x3FULL) | (rc5Toggle ? 0x800ULL : 0x000ULL);
    irsend.sendRC5(code, kRC5Bits);
    copyStr(rep.protocol, sizeof(rep.protocol), "RC5");
    rep.bits = kRC5Bits;
    formatHex(code, 3, rep.hexCode, sizeof(rep.hexCode));
    snprintf(rep.message, sizeof(rep.message),
             "Enviado RC5 12-bit (toggle=%d)", rc5Toggle ? 1 : 0);
  } else {
    uint64_t code = irsend.encodeRC5X(0x00, cmd, false);
    if (rc5Toggle) code = irsend.toggleRC5(code);
    irsend.sendRC5(code, kRC5XBits);
    copyStr(rep.protocol, sizeof(rep.protocol), "RC5X");
    rep.bits = kRC5XBits;
    formatHex(code, 4, rep.hexCode, sizeof(rep.hexCode));
    snprintf(rep.message, sizeof(rep.message),
             "Enviado RC5X 13-bit (toggle=%d)", rc5Toggle ? 1 : 0);
  }

  rc5Toggle = !rc5Toggle;
  return rep;
}

inline IrSendReport sendRC6Code(uint8_t cmd, const char* btnLabel) {
  IrSendReport rep;
  rep.ok = true;
  copyStr(rep.button, sizeof(rep.button), btnLabel);
  copyStr(rep.protocol, sizeof(rep.protocol), "RC6");
  rep.bits = kRC6Mode0Bits;

  uint64_t code = irsend.encodeRC6(0x00, cmd, kRC6Mode0Bits);
  if (rc6Toggle) code = irsend.toggleRC6(code, kRC6Mode0Bits);
  irsend.sendRC6(code, kRC6Mode0Bits);

  formatHex(code, 5, rep.hexCode, sizeof(rep.hexCode));
  snprintf(rep.message, sizeof(rep.message),
           "Enviado RC6 Mode 0 20-bit (toggle=%d)", rc6Toggle ? 1 : 0);

  rc6Toggle = !rc6Toggle;
  return rep;
}

inline IrSendReport sendNECCode(uint32_t code, const char* btnLabel) {
  IrSendReport rep;
  rep.ok = true;
  copyStr(rep.button, sizeof(rep.button), btnLabel);
  copyStr(rep.protocol, sizeof(rep.protocol), "NEC");
  rep.bits = kNECBits;

  irsend.sendNEC(code, kNECBits);

  formatHex(code, 8, rep.hexCode, sizeof(rep.hexCode));
  copyStr(rep.message, sizeof(rep.message), "Enviado NEC 32-bit");
  return rep;
}

inline IrSendReport dispatchProfileCommand(uint8_t profile, uint8_t necSub, const char* btn) {
  IrSendReport rep;
  rep.ok = false;
  copyStr(rep.button, sizeof(rep.button), btn);

  if (profile == PROFILE_RC5) {
    uint8_t cmd = 0;
    if (getRC5Command(btn, cmd)) rep = sendRC5Code(cmd, btn);
    else copyStr(rep.message, sizeof(rep.message), "Botão não mapeado no Perfil A (RC5).");
  } else if (profile == PROFILE_RC6) {
    uint8_t cmd = 0;
    if (getRC6Command(btn, cmd)) rep = sendRC6Code(cmd, btn);
    else copyStr(rep.message, sizeof(rep.message), "Botão não mapeado no Perfil B (RC6).");
  } else if (profile == PROFILE_NEC) {
    uint32_t code = 0;
    if (getNECCommand(btn, necSub, code)) rep = sendNECCode(code, btn);
    else copyStr(rep.message, sizeof(rep.message), "Botão não mapeado no Perfil C (NEC).");
  } else {
    copyStr(rep.message, sizeof(rep.message), "Perfil inválido.");
  }

  if (rep.ok) {
    if (strcmp(btn, "power") == 0) {
      setTvPowerState(tvPowerKnown ? !tvPowerOn : true, true, false);
    } else if (strcmp(btn, "power_on") == 0) {
      setTvPowerState(true, true, false);
    } else if (strcmp(btn, "power_off") == 0) {
      setTvPowerState(false, true, false);
    } else if (strcmp(btn, "youtube") == 0 || strcmp(btn, "netflix") == 0 ||
               strcmp(btn, "prime") == 0 || strcmp(btn, "home") == 0 ||
               strcmp(btn, "smarttv") == 0) {
      if (!tvPowerKnown || !tvPowerOn) {
        setTvPowerState(true, true, false);
      }
    }
    snprintf(lastSignalSummary, sizeof(lastSignalSummary),
             "%s %s (%u bits) [%s]",
             rep.protocol, rep.hexCode, rep.bits, rep.button);
    if (Serial) {
      Serial.printf("[IR] %s\n", lastSignalSummary);
    }
  }
  return rep;
}

// Digitador nao-bloqueante para a grade do YouTube (7x4 + espaco) via IR
static bool typingActive = false;
static bool typingFirstStep = true;
static char typingText[41] = "";
static size_t typingLength = 0;
static size_t typingCharIdx = 0;
static int typingCurRow = 0;
static int typingCurCol = 0;
static uint16_t typingDelayMs = 180;
static uint32_t typingLastStepMs = 0;
static int typingTotalSteps = 0;

inline size_t normalizeAsciiForYouTube(const char* raw, char* out, size_t maxChars) {
  if (!out || maxChars == 0) return 0;
  if (!raw) {
    out[0] = '\0';
    return 0;
  }

  size_t len = 0;
  for (size_t i = 0; raw[i] != '\0' && len < maxChars; ++i) {
    uint8_t b = static_cast<uint8_t>(raw[i]);
    char mapped = '\0';

    if (b == 0xC3 && raw[i + 1] != '\0') {
      uint8_t next = static_cast<uint8_t>(raw[++i]);
      if ((next >= 0x80 && next <= 0x85) || (next >= 0xA0 && next <= 0xA5)) mapped = 'A';
      else if ((next >= 0x88 && next <= 0x8B) || (next >= 0xA8 && next <= 0xAB)) mapped = 'E';
      else if ((next >= 0x8C && next <= 0x8F) || (next >= 0xAC && next <= 0xAF)) mapped = 'I';
      else if ((next >= 0x92 && next <= 0x96) || (next >= 0xB2 && next <= 0xB6)) mapped = 'O';
      else if ((next >= 0x99 && next <= 0x9C) || (next >= 0xB9 && next <= 0xBC)) mapped = 'U';
      else if (next == 0x87 || next == 0xA7) mapped = 'C';
    } else if (b >= 'a' && b <= 'z') {
      mapped = static_cast<char>(b - 32);
    } else if ((b >= 'A' && b <= 'Z') || b == ' ') {
      mapped = static_cast<char>(b);
    }

    if (mapped == '\0') continue;
    if (mapped == ' ' && len == 0) continue; // Ignora espacos iniciais
    out[len++] = mapped;
  }

  while (len > 0 && out[len - 1] == ' ') {
    --len;
  }
  out[len] = '\0';
  return len;
}

inline void startYouTubeTyping(const char* cleanText, uint16_t stepDelayMs) {
  copyStr(typingText, sizeof(typingText), cleanText);
  typingLength = strlen(typingText);
  typingCharIdx = 0;
  typingCurRow = 0;
  typingCurCol = 0;
  typingDelayMs = stepDelayMs;
  typingLastStepMs = millis();
  typingFirstStep = true;
  typingTotalSteps = 0;
  typingActive = (typingLength > 0);
}

inline void stopYouTubeTyping() {
  if (typingActive) {
    typingActive = false;
    copyStr(lastSignalSummary, sizeof(lastSignalSummary), "Digitação interrompida pelo usuário.");
    Serial.println("[IR] Digitacao interrompida.");
  }
}

inline void processYouTubeTypingStep() {
  if (!typingActive) return;

  uint32_t now = millis();
  if (!typingFirstStep && (now - typingLastStepMs) < typingDelayMs) return;
  typingFirstStep = false;
  typingLastStepMs = now;

  if (typingCharIdx >= typingLength) {
    typingActive = false;
    snprintf(lastSignalSummary, sizeof(lastSignalSummary),
             "Digitado '%s' (%d passos)", typingText, typingTotalSteps);
    return;
  }

  char c = typingText[typingCharIdx];
  int targetRow = (c == ' ') ? 4 : ((c - 'A') / 7);
  int targetCol = (c == ' ') ? 1 : ((c - 'A') % 7);

  if (typingCurRow == targetRow && typingCurCol == targetCol) {
    dispatchProfileCommand(activeProfile, activeNecSub, "ok");
    typingTotalSteps++;
    typingCharIdx++;
    if (typingCharIdx >= typingLength) {
      typingActive = false;
      snprintf(lastSignalSummary, sizeof(lastSignalSummary),
               "Digitado '%s' (%d passos)", typingText, typingTotalSteps);
    }
    return;
  }

  const char* dir = nullptr;
  if (typingCurRow == 4 && targetRow < 4) {
    dir = "up"; typingCurRow--;
  } else if (targetRow == 4 && typingCurCol != 1) {
    if (typingCurCol > 1) { dir = "left"; typingCurCol--; }
    else { dir = "right"; typingCurCol++; }
  } else if (targetRow == 4) {
    dir = "down"; typingCurRow++;
  } else if (typingCurRow == 3 && targetCol > 4) {
    dir = "up"; typingCurRow--;
  } else if (targetRow == 3 && typingCurCol > 4) {
    dir = "left"; typingCurCol--;
  } else if (targetRow > typingCurRow) {
    dir = "down"; typingCurRow++;
  } else if (targetRow < typingCurRow) {
    dir = "up"; typingCurRow--;
  } else if (targetCol > typingCurCol) {
    dir = "right"; typingCurCol++;
  } else {
    dir = "left"; typingCurCol--;
  }

  dispatchProfileCommand(activeProfile, activeNecSub, dir);
  typingTotalSteps++;
}
