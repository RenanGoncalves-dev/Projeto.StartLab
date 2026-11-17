#pragma once

#include <Arduino.h>
#include <Preferences.h>
#include <IRremoteESP8266.h>
#include <IRsend.h>
#include "ir_codes.h"

constexpr uint16_t IR_LED_PIN = 4; // GPIO 4 conectado à base do BC547 (via 1 kΩ)
constexpr char NVS_NAMESPACE[] = "philips_ir";

// ======================================================================================
// ESTADO GLOBAL DO EMISSOR IR E NVS
// ======================================================================================
inline IRsend irsend(IR_LED_PIN);
inline Preferences preferences;

inline uint8_t activeProfile = PROFILE_RC6; // Padrão de fábrica 58PUG6654/78 (RC6 Mode 0)
inline uint8_t activeNecSub = NEC_SUB_02FD;
inline bool rc5Toggle = false;
inline bool rc6Toggle = false;
inline String lastSignalSummary = "Nenhum comando enviado ainda.";

// ======================================================================================
// UTILITÁRIOS DE FORMATAÇÃO E NVS
// ======================================================================================
inline String formatHex(uint64_t value, uint8_t minDigits = 2) {
  char buf[24];
  snprintf(buf, sizeof(buf), "0x%0*llX", minDigits, static_cast<unsigned long long>(value));
  return String(buf);
}

inline String jsonEscape(const String& s) {
  String out;
  out.reserve(s.length() + 8);
  for (size_t i = 0; i < s.length(); ++i) {
    char c = s[i];
    if (c == '"' || c == '\\') {
      out += '\\';
      out += c;
    } else if (c == '\n') {
      out += "\\n";
    } else if (c == '\r') {
      out += "\\r";
    } else {
      out += c;
    }
  }
  return out;
}

inline String getProfileLabel(uint8_t profile, uint8_t necSub) {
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

inline void loadSettingsFromNVS() {
  preferences.begin(NVS_NAMESPACE, true);
  uint8_t savedProfile = preferences.getUChar("profile", PROFILE_RC6);
  uint8_t savedNecSub = preferences.getUChar("nec_sub", NEC_SUB_02FD);
  preferences.end();

  activeProfile = (savedProfile <= PROFILE_NEC) ? savedProfile : PROFILE_RC6;
  activeNecSub = (savedNecSub <= NEC_SUB_20DF) ? savedNecSub : NEC_SUB_02FD;

  Serial.printf("[NVS] Perfil carregado: %s\n", getProfileLabel(activeProfile, activeNecSub).c_str());
}

inline void saveSettingsToNVS(uint8_t profile, uint8_t necSub) {
  activeProfile = (profile <= PROFILE_NEC) ? profile : PROFILE_RC6;
  activeNecSub = (necSub <= NEC_SUB_20DF) ? necSub : NEC_SUB_02FD;

  preferences.begin(NVS_NAMESPACE, false);
  preferences.putUChar("profile", activeProfile);
  preferences.putUChar("nec_sub", activeNecSub);
  preferences.end();

  Serial.printf("[NVS] Perfil salvo: %s\n", getProfileLabel(activeProfile, activeNecSub).c_str());
}

// ======================================================================================
// MOTOR DE EMISSÃO INFRAVERMELHO
// ======================================================================================
inline IrSendReport sendRC5Code(uint8_t cmd, const String& btnLabel) {
  IrSendReport rep;
  rep.button = btnLabel;
  rep.ok = true;

  if (cmd < 0x40) {
    uint64_t code = (static_cast<uint64_t>(cmd) & 0x3FULL) | (rc5Toggle ? 0x800ULL : 0x000ULL);
    irsend.sendRC5(code, kRC5Bits);
    rep.protocol = "RC5";
    rep.bits = kRC5Bits;
    rep.hexCode = formatHex(code, 3);
    rep.message = "Enviado RC5 12-bit (toggle=" + String(rc5Toggle ? 1 : 0) + ")";
  } else {
    uint64_t code = irsend.encodeRC5X(0x00, cmd, false);
    if (rc5Toggle) code = irsend.toggleRC5(code);
    irsend.sendRC5(code, kRC5XBits);
    rep.protocol = "RC5X";
    rep.bits = kRC5XBits;
    rep.hexCode = formatHex(code, 4);
    rep.message = "Enviado RC5X 13-bit (toggle=" + String(rc5Toggle ? 1 : 0) + ")";
  }

  rc5Toggle = !rc5Toggle;
  return rep;
}

inline IrSendReport sendRC6Code(uint8_t cmd, const String& btnLabel) {
  IrSendReport rep;
  rep.button = btnLabel;
  rep.ok = true;
  rep.protocol = "RC6";
  rep.bits = kRC6Mode0Bits;

  uint64_t code = irsend.encodeRC6(0x00, cmd, kRC6Mode0Bits);
  if (rc6Toggle) code = irsend.toggleRC6(code, kRC6Mode0Bits);
  irsend.sendRC6(code, kRC6Mode0Bits);

  rep.hexCode = formatHex(code, 5);
  rep.message = "Enviado RC6 Mode 0 20-bit (toggle=" + String(rc6Toggle ? 1 : 0) + ")";

  rc6Toggle = !rc6Toggle;
  return rep;
}

inline IrSendReport sendNECCode(uint32_t code, const String& btnLabel) {
  IrSendReport rep;
  rep.button = btnLabel;
  rep.ok = true;
  rep.protocol = "NEC";
  rep.bits = kNECBits;

  irsend.sendNEC(code, kNECBits);

  rep.hexCode = formatHex(code, 8);
  rep.message = "Enviado NEC 32-bit";
  return rep;
}

inline IrSendReport dispatchProfileCommand(uint8_t profile, uint8_t necSub, const String& btn) {
  IrSendReport rep;
  rep.ok = false;
  rep.button = btn;

  if (profile == PROFILE_RC5) {
    uint8_t cmd = 0;
    if (getRC5Command(btn, cmd)) rep = sendRC5Code(cmd, btn);
    else rep.message = "Botão não mapeado no Perfil A (RC5).";
  } else if (profile == PROFILE_RC6) {
    uint8_t cmd = 0;
    if (getRC6Command(btn, cmd)) rep = sendRC6Code(cmd, btn);
    else rep.message = "Botão não mapeado no Perfil B (RC6).";
  } else if (profile == PROFILE_NEC) {
    uint32_t code = 0;
    if (getNECCommand(btn, necSub, code)) rep = sendNECCode(code, btn);
    else rep.message = "Botão não mapeado no Perfil C (NEC).";
  } else {
    rep.message = "Perfil inválido.";
  }

  if (rep.ok) {
    lastSignalSummary = rep.protocol + " " + rep.hexCode + " (" + String(rep.bits) + " bits) [" + btn + "]";
    Serial.printf("[IR] %s\n", lastSignalSummary.c_str());
  }
  return rep;
}

// ======================================================================================
// DIGITADOR AUTOMÁTICO PARA GRADE DO YOUTUBE (7x4 + ESPAÇO) VIA IR
// ======================================================================================
inline String normalizeAsciiForYouTube(const String& raw) {
  String out;
  out.reserve(raw.length());
  for (size_t i = 0; i < raw.length(); ++i) {
    uint8_t b = static_cast<uint8_t>(raw[i]);
    if (b == 0xC3 && i + 1 < raw.length()) {
      uint8_t next = static_cast<uint8_t>(raw[++i]);
      if ((next >= 0x80 && next <= 0x85) || (next >= 0xA0 && next <= 0xA5)) out += 'A';
      else if ((next >= 0x88 && next <= 0x8B) || (next >= 0xA8 && next <= 0xAB)) out += 'E';
      else if ((next >= 0x8C && next <= 0x8F) || (next >= 0xAC && next <= 0xAF)) out += 'I';
      else if ((next >= 0x92 && next <= 0x96) || (next >= 0xB2 && next <= 0xB6)) out += 'O';
      else if ((next >= 0x99 && next <= 0x9C) || (next >= 0xB9 && next <= 0xBC)) out += 'U';
      else if (next == 0x87 || next == 0xA7) out += 'C';
      continue;
    }
    if (b >= 'a' && b <= 'z') out += static_cast<char>(b - 32);
    else if ((b >= 'A' && b <= 'Z') || b == ' ') out += static_cast<char>(b);
  }
  return out;
}

inline void sendNavRepeat(const char* btn, int count, uint16_t stepDelayMs, int& totalSteps) {
  for (int i = 0; i < count; ++i) {
    dispatchProfileCommand(activeProfile, activeNecSub, btn);
    totalSteps++;
    delay(stepDelayMs);
  }
}

inline int typeYouTubeGrid(const String& cleanText, uint16_t stepDelayMs) {
  int curRow = 0;
  int curCol = 0;
  int totalSteps = 0;

  for (size_t i = 0; i < cleanText.length(); ++i) {
    char c = cleanText[i];
    int targetRow = (c == ' ') ? 4 : ((c - 'A') / 7);
    int targetCol = (c == ' ') ? 1 : ((c - 'A') % 7);

    if (curRow == 4 && targetRow < 4) {
      sendNavRepeat("up", 1, stepDelayMs, totalSteps);
      curRow = 3;
    }
    if (targetRow == 4) {
      if (curCol > 1) sendNavRepeat("left", curCol - 1, stepDelayMs, totalSteps);
      else if (curCol < 1) sendNavRepeat("right", 1 - curCol, stepDelayMs, totalSteps);
      curCol = 1;
      sendNavRepeat("down", 4 - curRow, stepDelayMs, totalSteps);
      curRow = 4;
    } else {
      if (curRow == 3 && targetCol > 4) {
        sendNavRepeat("up", curRow - targetRow, stepDelayMs, totalSteps);
        curRow = targetRow;
      }
      if (targetRow == 3 && curCol > 4) {
        sendNavRepeat("left", curCol - targetCol, stepDelayMs, totalSteps);
        curCol = targetCol;
      }
      if (targetRow > curRow) sendNavRepeat("down", targetRow - curRow, stepDelayMs, totalSteps);
      else if (targetRow < curRow) sendNavRepeat("up", curRow - targetRow, stepDelayMs, totalSteps);
      curRow = targetRow;

      if (targetCol > curCol) sendNavRepeat("right", targetCol - curCol, stepDelayMs, totalSteps);
      else if (targetCol < curCol) sendNavRepeat("left", curCol - targetCol, stepDelayMs, totalSteps);
      curCol = targetCol;
    }

    dispatchProfileCommand(activeProfile, activeNecSub, "ok");
    totalSteps++;
    delay(stepDelayMs);
  }

  return totalSteps;
}
