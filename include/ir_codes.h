#pragma once

#include <Arduino.h>

// ======================================================================================
// PERFIS DE PROTOCOLO PHILIPS
// ======================================================================================
enum IrProfile : uint8_t {
  PROFILE_RC5 = 0, // Perfil A: Philips RC5 Padrão (12 bits / RC5X 13 bits)
  PROFILE_RC6 = 1, // Perfil B: Philips RC6 Mode 0 (20 bits) - Nativo 58PUG6654/78
  PROFILE_NEC = 2  // Perfil C: NEC 32 bits (Modelos Philips/TPV/AOC Brasil)
};

enum NecSubTable : uint8_t {
  NEC_SUB_02FD = 0, // Sub-tabela C1: Padrão Philips/AOC 0x02FD....
  NEC_SUB_20DF = 1  // Sub-tabela C2: Alternativo TPV/AOC 0x20DF....
};

struct IrSendReport {
  bool ok;
  String protocol;
  String hexCode;
  uint16_t bits;
  String button;
  String message;
};

struct Cmd8Entry {
  const char* name;
  uint8_t code;
};

struct Cmd32Entry {
  const char* name;
  uint32_t code;
};

constexpr bool isValidProfileArgs(int profile, int necSub) {
  return profile >= PROFILE_RC5 && profile <= PROFILE_NEC &&
         necSub >= NEC_SUB_02FD && necSub <= NEC_SUB_20DF;
}

inline bool lookupCmd8(const Cmd8Entry* table, size_t count, const String& btn, uint8_t& outCmd) {
  if (btn.startsWith("num_") && btn.length() == 5 && isDigit(btn[4])) {
    outCmd = static_cast<uint8_t>(btn[4] - '0');
    return true;
  }
  const char* target = btn.c_str();
  for (size_t i = 0; i < count; ++i) {
    if (strcmp(target, table[i].name) == 0) {
      outCmd = table[i].code;
      return true;
    }
  }
  return false;
}

inline bool lookupCmd32(const Cmd32Entry* table, size_t count, const String& btn, uint32_t& outCode) {
  const char* target = btn.c_str();
  for (size_t i = 0; i < count; ++i) {
    if (strcmp(target, table[i].name) == 0) {
      outCode = table[i].code;
      return true;
    }
  }
  return false;
}

// Perfil A (RC5 / RC5X - endereço 0x00)
// Comandos < 0x40 usam RC5 padrão (12 bits); comandos >= 0x40 usam RC5X (13 bits).
inline bool getRC5Command(const String& btn, uint8_t& outCmd) {
  static constexpr Cmd8Entry kTable[] = {
    {"power",    0x0C}, {"mute",     0x0D}, {"vol_up",   0x10}, {"vol_down", 0x11},
    {"ch_up",    0x20}, {"ch_down",  0x21}, {"source",   0x38}, {"menu",     0x3B},
    {"home",     0x3B}, {"settings", 0x3B}, {"back",     0x0A}, {"exit",     0x0A},
    {"info",     0x0F}, {"guide",    0x2F}, {"options",  0x40}, {"smarttv",  0x3B},
    {"up",       0x50}, {"down",     0x51}, {"left",     0x55}, {"right",    0x56},
    {"ok",       0x57}, {"red",      0x6B}, {"green",    0x6C}, {"yellow",   0x6D},
    {"blue",     0x6E}, {"play",     0x35}, {"pause",    0x30}, {"stop",     0x36},
    {"rew",      0x32}, {"ff",       0x34}, {"netflix",  0x76}, {"youtube",  0x79},
    {"prime",    0x74}
  };
  return lookupCmd8(kTable, sizeof(kTable) / sizeof(kTable[0]), btn, outCmd);
}

// Perfil B (RC6 Mode 0 - 20 bits, endereço 0x00) - Mapeamento completo do RC4154301/01 (58PUG6654/78)
inline bool getRC6Command(const String& btn, uint8_t& outCmd) {
  static constexpr Cmd8Entry kTable[] = {
    {"power",    0x0C}, {"mute",     0x0D}, {"vol_up",   0x10}, {"vol_down", 0x11},
    {"ch_up",    0x20}, {"ch_down",  0x21}, {"source",   0x38}, {"menu",     0x54},
    {"home",     0x54}, {"settings", 0xBF}, {"options",  0x40}, {"back",     0x0A},
    {"exit",     0x9F}, {"info",     0x0F}, {"guide",    0xCC}, {"smarttv",  0xB8},
    {"up",       0x58}, {"down",     0x59}, {"left",     0x5A}, {"right",    0x5B},
    {"ok",       0x5C}, {"red",      0x6D}, {"green",    0x6E}, {"yellow",   0x6F},
    {"blue",     0x70}, {"netflix",  0x76}, {"youtube",  0x79}, {"prime",    0x74},
    {"play",     0x2C}, {"pause",    0x30}, {"stop",     0x31}, {"rew",      0x2B},
    {"ff",       0x28}
  };
  return lookupCmd8(kTable, sizeof(kTable) / sizeof(kTable[0]), btn, outCmd);
}

// Perfil C (NEC 32 bits - Modelos Philips/TPV/AOC Brasil)
inline bool getNECCommand(const String& btn, uint8_t necSub, uint32_t& outCode) {
  static constexpr Cmd32Entry kSub02FD[] = {
    {"power",    0x02FD48B7UL}, {"mute",     0x02FD08F7UL}, {"vol_up",   0x02FD58A7UL},
    {"vol_down", 0x02FD7887UL}, {"ch_up",    0x02FDD827UL}, {"ch_down",  0x02FDF807UL},
    {"source",   0x02FD28D7UL}, {"up",       0x02FD9867UL}, {"down",     0x02FD18E7UL},
    {"left",     0x02FD6897UL}, {"right",    0x02FDA857UL}, {"ok",       0x02FD38C7UL},
    {"menu",     0x02FD807FUL}, {"home",     0x02FD807FUL}, {"settings", 0x02FD807FUL},
    {"back",     0x02FD40BFUL}, {"exit",     0x02FD40BFUL}, {"info",     0x02FD8877UL}
  };
  static constexpr Cmd32Entry kSub20DF[] = {
    {"power",    0x20DF10EFUL}, {"mute",     0x20DF906FUL}, {"vol_up",   0x20DF40BFUL},
    {"vol_down", 0x20DFC03FUL}, {"ch_up",    0x20DF00FFUL}, {"ch_down",  0x20DF807FUL},
    {"source",   0x20DFD02FUL}, {"up",       0x20DF02FDUL}, {"down",     0x20DF827DUL},
    {"left",     0x20DFE01FUL}, {"right",    0x20DF609FUL}, {"ok",       0x20DF22DDUL},
    {"menu",     0x20DFC23DUL}, {"home",     0x20DFC23DUL}, {"settings", 0x20DFC23DUL},
    {"back",     0x20DF14EBUL}, {"exit",     0x20DFDA25UL}, {"info",     0x20DF55AAUL},
    {"red",      0x20DF4EB1UL}, {"green",    0x20DF8E71UL}, {"yellow",   0x20DFC639UL},
    {"blue",     0x20DF8679UL}, {"num_0",    0x20DF08F7UL}, {"num_1",    0x20DF8877UL},
    {"num_2",    0x20DF48B7UL}, {"num_3",    0x20DFC837UL}, {"num_4",    0x20DF28D7UL},
    {"num_5",    0x20DFA857UL}, {"num_6",    0x20DF6897UL}, {"num_7",    0x20DFE817UL},
    {"num_8",    0x20DF18E7UL}, {"num_9",    0x20DF9867UL}
  };

  const Cmd32Entry* table = (necSub == NEC_SUB_02FD) ? kSub02FD : kSub20DF;
  size_t count = (necSub == NEC_SUB_02FD)
                     ? (sizeof(kSub02FD) / sizeof(kSub02FD[0]))
                     : (sizeof(kSub20DF) / sizeof(kSub20DF[0]));
  return lookupCmd32(table, count, btn, outCode);
}
