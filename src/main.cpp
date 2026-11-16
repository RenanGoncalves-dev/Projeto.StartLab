/*
 * ======================================================================================
 *  PROJETO: Controle Remoto Inteligente Wi-Fi/IR para TV Philips 58PUG6654/78 (ESP32)
 *  CONTROLE ORIGINAL DE REFERÊNCIA: Philips RC4154301/01 (Protocolo Nativo RC6 Mode 0)
 *  HARDWARE: ESP32 (esp32dev) + LED Emissor IR 940nm + Transistor NPN BC547
 *  AMBIENTE: PlatformIO / Framework Arduino
 * ======================================================================================
 *
 *  NOTA TÉCNICA SOBRE A TV PHILIPS 58PUG6654/78 (SISTEMA SAPHI):
 *  --------------------------------------------------------------------------------------
 *  Este modelo possui receptor IR frontal nativo operando no padrão Philips RC6 Mode 0
 *  (20 bits, endereço 0x00, portadora 36-38 kHz) — que já vem pré-selecionado como
 *  padrão de fábrica (Perfil B). Caso sua placa utilize variação de firmware, a aba
 *  "Calibração / Descoberta" permite testar RC5 e NEC e salvar na memória NVS.
 *
 *  GUIA DE PINAGEM E ESQUEMA ELÉTRICO (DRIVER IR DE ALTA POTÊNCIA COM BC547)
 *  --------------------------------------------------------------------------------------
 *  Não ligue o LED IR diretamente ao pino do ESP32 (risco de queimar a porta por corrente
 *  excessiva e alcance muito curto). Use o transistor NPN BC547 como chave amplificadora:
 *
 *      [ESP32 VIN (5V)] ---> [Resistor 100 Ω] ---> (+) Anodo [LED IR 940nm] Catodo (-)
 *                                                                               |
 *                                                                               v
 *      [ESP32 GPIO 4]   ---> [Resistor 1 kΩ]  ---> Base (Pino 2)       Coletor (Pino 1)
 *                                                               [BC547]
 *                                                           Emissor (Pino 3)
 *                                                                 |
 *                                                                 v
 *                                                           [ESP32 GND]
 *
 *  Referência dos pinos do BC547 (olhando para o lado achatado, pernas para baixo):
 *    - Pino 1 (Esquerda): Coletor (C) -> Vai ao Catodo (-) do LED IR (lado chanfrado/perna menor)
 *    - Pino 2 (Centro):   Base (B)    -> Vai ao Resistor de 1 kΩ ligado ao GPIO 4 do ESP32
 *    - Pino 3 (Direita):  Emissor (E) -> Vai diretamente ao GND do ESP32
 *
 *  Obs.: Caso alimente o LED IR com 3.3V em vez de VIN (5V), a montagem também funciona,
 *  porém o alcance será ligeiramente menor (5V + 100 Ω entrega maior corrente de pico IR).
 *
 *  DICA DE TESTE RÁPIDO DE HARDWARE:
 *  Aponte a câmera do seu celular para o LED IR 940nm enquanto aperta qualquer botão na
 *  interface web. O sensor da câmera enxerga infravermelho e mostrará o LED piscando em
 *  tom roxo/lilás a cada disparo.
 * ======================================================================================
 */

#include <Arduino.h>
#include <WiFi.h>
#include <WebServer.h>
#include <ESPmDNS.h>
#include <Preferences.h>
#include <WiFiManager.h>
#include <IRremoteESP8266.h>
#include <IRsend.h>

// ======================================================================================
// CONFIGURAÇÕES DE HARDWARE E REDE
// ======================================================================================
constexpr uint16_t IR_LED_PIN = 4;             // GPIO 4 conectado à base do BC547 (via 1 kΩ)
constexpr char WIFI_SSID[] = "GREENLANTERN 2532";
constexpr char WIFI_PASS[] = "verde123";
constexpr char MDNS_HOSTNAME[] = "philips-tv"; // Acesso via http://philips-tv.local
constexpr char AP_SETUP_SSID[] = "Philips-TV-Setup";
constexpr char AP_FALLBACK_SSID[] = "Philips-TV-Remote";
constexpr char NVS_NAMESPACE[] = "philips_ir";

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

// ======================================================================================
// INSTÂNCIAS E VARIÁVEIS DE ESTADO GLOBAIS
// ======================================================================================
IRsend irsend(IR_LED_PIN);
WebServer server(80);
Preferences preferences;

// Padrão de fábrica ajustado para a Philips 58PUG6654/78 (RC6 Mode 0)
uint8_t activeProfile = PROFILE_RC6;
uint8_t activeNecSub = NEC_SUB_02FD;

// Controle obrigatório do toggle bit para RC5 e RC6
bool rc5Toggle = false;
bool rc6Toggle = false;

bool apFallbackActive = false;
String lastSignalSummary = "Nenhum comando enviado ainda.";

// ======================================================================================
// TABELAS DE CÓDIGOS POR PROTOCOLO
// ======================================================================================
bool lookupCmd8(const Cmd8Entry* table, size_t count, const String& btn, uint8_t& outCmd) {
  if (btn.startsWith("num_") && btn.length() == 5 && isDigit(btn[4])) {
    outCmd = static_cast<uint8_t>(btn[4] - '0');
    return true;
  }
  for (size_t i = 0; i < count; ++i) {
    if (btn == table[i].name) {
      outCmd = table[i].code;
      return true;
    }
  }
  return false;
}

// Perfil A (RC5 / RC5X - endereço 0x00)
// Comandos < 0x40 usam RC5 padrão (12 bits); comandos >= 0x40 usam RC5X (13 bits).
bool getRC5Command(const String& btn, uint8_t& outCmd) {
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
bool getRC6Command(const String& btn, uint8_t& outCmd) {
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
bool getNECCommand(const String& btn, uint8_t necSub, uint32_t& outCode) {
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
  for (size_t i = 0; i < count; ++i) {
    if (btn == table[i].name) {
      outCode = table[i].code;
      return true;
    }
  }
  return false;
}

// ======================================================================================
// UTILITÁRIOS DE FORMATAÇÃO E NVS
// ======================================================================================
String formatHex(uint64_t value, uint8_t minDigits = 2) {
  char buf[24];
  snprintf(buf, sizeof(buf), "0x%0*llX", minDigits, static_cast<unsigned long long>(value));
  return String(buf);
}

String jsonEscape(const String& s) {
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

String getProfileLabel(uint8_t profile, uint8_t necSub) {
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

void loadSettingsFromNVS() {
  preferences.begin(NVS_NAMESPACE, true);
  uint8_t savedProfile = preferences.getUChar("profile", PROFILE_RC6);
  uint8_t savedNecSub = preferences.getUChar("nec_sub", NEC_SUB_02FD);
  preferences.end();

  activeProfile = (savedProfile <= PROFILE_NEC) ? savedProfile : PROFILE_RC6;
  activeNecSub = (savedNecSub <= NEC_SUB_20DF) ? savedNecSub : NEC_SUB_02FD;

  Serial.printf("[NVS] Perfil carregado: %s\n", getProfileLabel(activeProfile, activeNecSub).c_str());
}

void saveSettingsToNVS(uint8_t profile, uint8_t necSub) {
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
IrSendReport sendRC5Code(uint8_t cmd, const String& btnLabel) {
  IrSendReport rep;
  rep.button = btnLabel;
  rep.ok = true;

  if (cmd < 0x40) {
    // RC5 Padrão (12 bits): aplica obrigatoriamente o toggle bit 0x800
    uint64_t code = (static_cast<uint64_t>(cmd) & 0x3FULL) | (rc5Toggle ? 0x800ULL : 0x000ULL);
    irsend.sendRC5(code, kRC5Bits);
    rep.protocol = "RC5";
    rep.bits = kRC5Bits;
    rep.hexCode = formatHex(code, 3);
    rep.message = "Enviado RC5 12-bit (toggle=" + String(rc5Toggle ? 1 : 0) + ")";
  } else {
    // RC5X (13 bits) para setas/OK: codifica e alterna o toggle bit com toggleRC5()
    uint64_t code = irsend.encodeRC5X(0x00, cmd, false);
    if (rc5Toggle) {
      code = irsend.toggleRC5(code);
    }
    irsend.sendRC5(code, kRC5XBits);
    rep.protocol = "RC5X";
    rep.bits = kRC5XBits;
    rep.hexCode = formatHex(code, 4);
    rep.message = "Enviado RC5X 13-bit (toggle=" + String(rc5Toggle ? 1 : 0) + ")";
  }

  // Alterna o toggle bit para o próximo pressionamento
  rc5Toggle = !rc5Toggle;
  return rep;
}

IrSendReport sendRC6Code(uint8_t cmd, const String& btnLabel) {
  IrSendReport rep;
  rep.button = btnLabel;
  rep.ok = true;
  rep.protocol = "RC6";
  rep.bits = kRC6Mode0Bits;

  uint64_t code = irsend.encodeRC6(0x00, cmd, kRC6Mode0Bits);
  if (rc6Toggle) {
    code = irsend.toggleRC6(code, kRC6Mode0Bits);
  }
  irsend.sendRC6(code, kRC6Mode0Bits);

  rep.hexCode = formatHex(code, 5);
  rep.message = "Enviado RC6 Mode 0 20-bit (toggle=" + String(rc6Toggle ? 1 : 0) + ")";

  // Alterna o toggle bit do RC6 para o próximo pressionamento
  rc6Toggle = !rc6Toggle;
  return rep;
}

IrSendReport sendNECCode(uint32_t code, const String& btnLabel) {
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

IrSendReport dispatchProfileCommand(uint8_t profile, uint8_t necSub, const String& btn) {
  IrSendReport rep;
  rep.ok = false;
  rep.button = btn;

  if (profile == PROFILE_RC5) {
    uint8_t cmd = 0;
    if (getRC5Command(btn, cmd)) {
      rep = sendRC5Code(cmd, btn);
    } else {
      rep.message = "Botão não mapeado no Perfil A (RC5).";
    }
  } else if (profile == PROFILE_RC6) {
    uint8_t cmd = 0;
    if (getRC6Command(btn, cmd)) {
      rep = sendRC6Code(cmd, btn);
    } else {
      rep.message = "Botão não mapeado no Perfil B (RC6).";
    }
  } else if (profile == PROFILE_NEC) {
    uint32_t code = 0;
    if (getNECCommand(btn, necSub, code)) {
      rep = sendNECCode(code, btn);
    } else {
      rep.message = "Botão não mapeado no Perfil C (NEC).";
    }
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
// INTERFACE WEB RESPONSIVA (HTML / CSS / JS EM PROGMEM - DARK MODE MOBILE-FIRST)
// ======================================================================================
const char INDEX_HTML[] PROGMEM = R"rawliteral(
<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
  <title>Philips Smart IR Remote</title>
  <style>
    :root {
      --bg: #0b1120;
      --surface: #151e32;
      --surface-2: #1e293b;
      --border: #334155;
      --text: #f8fafc;
      --muted: #94a3b8;
      --accent: #38bdf8;
      --accent-dark: #0284c7;
      --danger: #ef4444;
      --danger-dark: #b91c1c;
      --success: #22c55e;
      --warning: #f59e0b;
    }
    * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
    body {
      margin: 0;
      padding: 12px 12px 28px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: radial-gradient(circle at top, #172554 0%, var(--bg) 55%);
      color: var(--text);
      min-height: 100vh;
      display: flex;
      justify-content: center;
    }
    .app {
      width: 100%;
      max-width: 430px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .header {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 16px;
      padding: 12px 14px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .header-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .brand {
      font-size: 1.05rem;
      font-weight: 700;
      letter-spacing: 0.3px;
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .dot {
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: var(--success);
      box-shadow: 0 0 8px var(--success);
      flex-shrink: 0;
    }
    .badge {
      font-size: 0.72rem;
      font-weight: 600;
      padding: 4px 8px;
      border-radius: 999px;
      background: rgba(56, 189, 248, 0.14);
      color: var(--accent);
      border: 1px solid rgba(56, 189, 248, 0.35);
      white-space: nowrap;
    }
    .status-line {
      font-size: 0.78rem;
      color: var(--muted);
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .tabs {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
      background: var(--surface);
      padding: 5px;
      border-radius: 14px;
      border: 1px solid var(--border);
    }
    .tab-btn {
      border: none;
      background: transparent;
      color: var(--muted);
      padding: 10px 8px;
      border-radius: 10px;
      font-size: 0.9rem;
      font-weight: 600;
      cursor: pointer;
      transition: background 0.15s, color 0.15s;
    }
    .tab-btn.active {
      background: var(--accent-dark);
      color: #fff;
    }
    .panel { display: none; flex-direction: column; gap: 12px; }
    .panel.active { display: flex; }

    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 18px;
      padding: 14px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }

    button.ir-btn {
      border: 1px solid var(--border);
      background: var(--surface-2);
      color: var(--text);
      border-radius: 14px;
      font-size: 0.95rem;
      font-weight: 600;
      min-height: 54px;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      user-select: none;
      transition: transform 0.08s ease, background 0.12s ease, border-color 0.12s ease;
      box-shadow: 0 3px 0 rgba(0, 0, 0, 0.35);
    }
    button.ir-btn:active {
      transform: scale(0.94);
      background: #293548;
      border-color: var(--accent);
    }
    .btn-power {
      background: linear-gradient(145deg, var(--danger), var(--danger-dark)) !important;
      border-color: #f87171 !important;
      color: #fff !important;
    }
    .btn-accent {
      background: linear-gradient(145deg, #0ea5e9, var(--accent-dark)) !important;
      border-color: var(--accent) !important;
      color: #fff !important;
    }
    .btn-success {
      background: linear-gradient(145deg, #22c55e, #15803d) !important;
      border-color: #4ade80 !important;
      color: #fff !important;
    }
    .btn-warn {
      background: rgba(245, 158, 11, 0.16) !important;
      border-color: rgba(245, 158, 11, 0.5) !important;
      color: #fcd34d !important;
    }

    .top-row {
      display: grid;
      grid-template-columns: 1fr 1fr 1fr;
      gap: 10px;
    }
    .dpad-wrap {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 10px;
      padding: 6px 0;
    }
    .dpad-wrap .ir-btn {
      min-height: 62px;
      font-size: 1.05rem;
    }
    .btn-ok {
      border-radius: 50% !important;
      background: linear-gradient(145deg, #1d4ed8, #1e40af) !important;
      border-color: #60a5fa !important;
      font-size: 1.05rem !important;
      font-weight: 700 !important;
    }
    .btn-side {
      font-size: 0.82rem !important;
      color: var(--muted) !important;
    }
    .rockers {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 14px;
    }
    .rocker-box {
      background: rgba(15, 23, 42, 0.7);
      border: 1px solid var(--border);
      border-radius: 18px;
      padding: 8px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .rocker-label {
      text-align: center;
      font-size: 0.75rem;
      font-weight: 700;
      letter-spacing: 0.8px;
      color: var(--muted);
    }
    .rocker-box .ir-btn {
      min-height: 58px;
      font-size: 1.25rem;
    }
    .fn-grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 8px;
    }
    .fn-grid .ir-btn {
      min-height: 44px;
      font-size: 0.78rem;
      border-radius: 11px;
    }
    .color-row {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 8px;
    }
    .color-btn {
      min-height: 34px !important;
      border-radius: 10px !important;
      font-size: 0.72rem !important;
      color: #fff !important;
      border-width: 1px !important;
    }
    .c-red    { background: #dc2626 !important; border-color: #f87171 !important; }
    .c-green  { background: #16a34a !important; border-color: #4ade80 !important; }
    .c-yellow { background: #ca8a04 !important; border-color: #facc15 !important; }
    .c-blue   { background: #2563eb !important; border-color: #60a5fa !important; }
    .numpad-toggle {
      min-height: 42px !important;
      font-size: 0.85rem !important;
      color: var(--accent) !important;
    }
    .numpad-grid {
      display: none;
      grid-template-columns: repeat(3, 1fr);
      gap: 8px;
    }
    .numpad-grid.open { display: grid; }
    .numpad-grid .ir-btn {
      min-height: 48px;
      font-size: 1.05rem;
    }
    .num-zero { grid-column: 2; }
    .app-row {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 8px;
    }
    .app-btn {
      min-height: 46px !important;
      font-size: 0.86rem !important;
      font-weight: 700 !important;
      letter-spacing: 0.4px;
    }
    .btn-netflix { background: linear-gradient(145deg, #18181b, #09090b) !important; border-color: #dc2626 !important; color: #ef4444 !important; }
    .btn-youtube { background: linear-gradient(145deg, #991b1b, #7f1d1d) !important; border-color: #f87171 !important; color: #fff !important; }
    .btn-prime   { background: linear-gradient(145deg, #0369a1, #0c4a6e) !important; border-color: #38bdf8 !important; color: #fff !important; }
    .btn-smart   { background: linear-gradient(145deg, #334155, #1e293b) !important; border-color: #94a3b8 !important; color: #f8fafc !important; }
    .media-row {
      display: grid;
      grid-template-columns: repeat(5, 1fr);
      gap: 6px;
    }
    .media-row .ir-btn {
      min-height: 42px;
      font-size: 0.95rem;
      border-radius: 10px;
    }
    .typer-box {
      background: rgba(15, 23, 42, 0.72);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 10px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .typer-row {
      display: flex;
      gap: 8px;
    }
    .typer-row input[type="text"] {
      flex: 1;
      padding: 10px 12px;
    }
    .typer-row .ir-btn {
      min-height: 44px;
      padding: 0 14px;
      font-size: 0.85rem;
      white-space: nowrap;
    }
    .typer-opts {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      font-size: 0.75rem;
      color: var(--muted);
    }
    .typer-opts select {
      width: auto;
      padding: 5px 8px;
      font-size: 0.75rem;
    }
    .kbd-toggle {
      display: flex;
      align-items: center;
      gap: 6px;
      cursor: pointer;
      user-select: none;
    }

    /* Aba 2 - Calibração */
    .profile-card {
      background: rgba(15, 23, 42, 0.65);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 12px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .profile-card.selected {
      border-color: var(--accent);
      box-shadow: 0 0 0 1px rgba(56, 189, 248, 0.35);
    }
    .profile-title {
      font-weight: 700;
      font-size: 0.95rem;
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .profile-desc {
      font-size: 0.78rem;
      color: var(--muted);
      line-height: 1.35;
    }
    .test-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
    }
    .test-grid .ir-btn {
      min-height: 44px;
      font-size: 0.85rem;
    }
    label.field-label {
      font-size: 0.8rem;
      color: var(--muted);
      font-weight: 600;
      display: block;
      margin-bottom: 4px;
    }
    select, input[type="text"] {
      width: 100%;
      background: #0f172a;
      border: 1px solid var(--border);
      color: var(--text);
      border-radius: 10px;
      padding: 11px 12px;
      font-size: 0.92rem;
      outline: none;
    }
    select:focus, input[type="text"]:focus {
      border-color: var(--accent);
    }
    .hint {
      font-size: 0.76rem;
      color: var(--muted);
      line-height: 1.4;
    }
  </style>
</head>
<body>
  <div class="app">
    <header class="header">
      <div class="header-top">
        <div class="brand"><span class="dot"></span> Philips 58PUG6654/78</div>
        <span class="badge" id="profileBadge">Carregando...</span>
      </div>
      <div class="status-line" id="statusLine">Pronto para enviar comandos IR</div>
    </header>

    <nav class="tabs">
      <button class="tab-btn active" onclick="switchTab('remote', this)">Controle Remoto</button>
      <button class="tab-btn" onclick="switchTab('calibrate', this)">Calibração / Descoberta</button>
    </nav>

    <!-- ABA 1: CONTROLE REMOTO -->
    <section id="tab-remote" class="panel active">
      <div class="card">
        <div class="top-row">
          <button class="ir-btn btn-power" onclick="sendCmd('power')">⏻ POWER</button>
          <button class="ir-btn" onclick="sendCmd('mute')">🔇 MUDO</button>
          <button class="ir-btn btn-accent" onclick="sendCmd('source')">📺 SOURCE</button>
        </div>

        <div class="app-row">
          <button class="ir-btn app-btn btn-netflix" onclick="sendCmd('netflix')">NETFLIX</button>
          <button class="ir-btn app-btn btn-youtube" onclick="sendCmd('youtube')">▶ YouTube</button>
          <button class="ir-btn app-btn btn-prime" onclick="sendCmd('prime')">Prime Video</button>
          <button class="ir-btn app-btn btn-smart" onclick="sendCmd('smarttv')">✨ Smart TV</button>
        </div>

        <div class="fn-grid">
          <button class="ir-btn" onclick="sendCmd('home')">🏠 HOME</button>
          <button class="ir-btn" onclick="sendCmd('settings')">⚙️ CONFIG</button>
          <button class="ir-btn" onclick="sendCmd('options')">☰ OPÇÕES</button>
          <button class="ir-btn" onclick="sendCmd('info')">ℹ️ INFO</button>
          <button class="ir-btn" onclick="sendCmd('guide')">📋 GUIA</button>
          <button class="ir-btn" onclick="sendCmd('exit')">🚪 SAIR / TV</button>
        </div>

        <div class="dpad-wrap">
          <button class="ir-btn btn-side" onclick="sendCmd('menu')">☰ MENU</button>
          <button class="ir-btn" onclick="sendCmd('up')">▲</button>
          <button class="ir-btn btn-side" onclick="sendCmd('back')">↩ VOLTAR</button>

          <button class="ir-btn" onclick="sendCmd('left')">◀</button>
          <button class="ir-btn btn-ok" onclick="sendCmd('ok')">OK</button>
          <button class="ir-btn" onclick="sendCmd('right')">▶</button>

          <div></div>
          <button class="ir-btn" onclick="sendCmd('down')">▼</button>
          <div></div>
        </div>

        <div class="rockers">
          <div class="rocker-box">
            <div class="rocker-label">VOLUME</div>
            <button class="ir-btn" onclick="sendCmd('vol_up')">＋</button>
            <button class="ir-btn" onclick="sendCmd('vol_down')">－</button>
          </div>
          <div class="rocker-box">
            <div class="rocker-label">CANAL</div>
            <button class="ir-btn" onclick="sendCmd('ch_up')">▲</button>
            <button class="ir-btn" onclick="sendCmd('ch_down')">▼</button>
          </div>
        </div>

        <div class="color-row">
          <button class="ir-btn color-btn c-red" onclick="sendCmd('red')">●</button>
          <button class="ir-btn color-btn c-green" onclick="sendCmd('green')">●</button>
          <button class="ir-btn color-btn c-yellow" onclick="sendCmd('yellow')">●</button>
          <button class="ir-btn color-btn c-blue" onclick="sendCmd('blue')">●</button>
        </div>

        <div class="media-row">
          <button class="ir-btn" onclick="sendCmd('rew')">⏪</button>
          <button class="ir-btn" onclick="sendCmd('play')">▶</button>
          <button class="ir-btn" onclick="sendCmd('pause')">⏸</button>
          <button class="ir-btn" onclick="sendCmd('stop')">⏹</button>
          <button class="ir-btn" onclick="sendCmd('ff')">⏩</button>
        </div>

        <div class="typer-box">
          <div class="typer-row">
            <input type="text" id="ytTypeInput" placeholder="Digitar na busca do YouTube (ex: final fantasy)" onkeydown="if(event.key==='Enter'){event.preventDefault();sendType();}">
            <button class="ir-btn btn-accent" onclick="sendType()">⌨️ Digitar</button>
          </div>
          <div class="typer-opts">
            <label class="kbd-toggle"><input type="checkbox" id="pcKbdCheck" checked> Usar teclado do PC (Setas/Enter/Esc)</label>
            <select id="typeDelay" title="Velocidade entre cliques IR">
              <option value="130">Rápido (130ms)</option>
              <option value="180" selected>Normal (180ms)</option>
              <option value="260">Lento (260ms)</option>
            </select>
          </div>
          <div class="hint">Deixe o cursor da TV na letra <strong>A</strong> do teclado do YouTube antes de clicar em <strong>Digitar</strong>.</div>
        </div>

        <button class="ir-btn numpad-toggle" onclick="toggleNumpad(this)">🔢 Mostrar Teclado Numérico (0-9)</button>
        <div class="numpad-grid" id="numpadGrid">
          <button class="ir-btn" onclick="sendCmd('num_1')">1</button>
          <button class="ir-btn" onclick="sendCmd('num_2')">2</button>
          <button class="ir-btn" onclick="sendCmd('num_3')">3</button>
          <button class="ir-btn" onclick="sendCmd('num_4')">4</button>
          <button class="ir-btn" onclick="sendCmd('num_5')">5</button>
          <button class="ir-btn" onclick="sendCmd('num_6')">6</button>
          <button class="ir-btn" onclick="sendCmd('num_7')">7</button>
          <button class="ir-btn" onclick="sendCmd('num_8')">8</button>
          <button class="ir-btn" onclick="sendCmd('num_9')">9</button>
          <button class="ir-btn num-zero" onclick="sendCmd('num_0')">0</button>
        </div>
      </div>
    </section>

    <!-- ABA 2: CALIBRAÇÃO / DESCOBERTA -->
    <section id="tab-calibrate" class="panel">
      <div class="card">
        <div class="hint">
          A TV <strong>Philips 58PUG6654/78</strong> (controle original <code>RC4154301/01</code>) usa por padrão o <strong>Perfil B — RC6 Mode 0 (20 bits)</strong>, já pré-ativado de fábrica. Se precisar testar outro padrão, use os botões <strong>POWER</strong> e <strong>MUTE</strong> abaixo e salve o que responder.
        </div>

        <!-- Perfil B (Nativo 58PUG6654/78) -->
        <div class="profile-card" id="card-p1">
          <div class="profile-title">
            <span>Perfil B — RC6 Mode 0 (20 bits)</span>
            <span class="badge">Nativo 58PUG6654/78</span>
          </div>
          <div class="profile-desc">Power: <code>0x0C</code> | Mute: <code>0x0D</code> (com alternância de toggle bit RC6).</div>
          <div class="test-grid">
            <button class="ir-btn btn-power" onclick="testProfile(1, 0, 'power')">Testar POWER</button>
            <button class="ir-btn btn-warn" onclick="testProfile(1, 0, 'mute')">Testar MUTE</button>
          </div>
        </div>

        <!-- Perfil A -->
        <div class="profile-card" id="card-p0">
          <div class="profile-title">
            <span>Perfil A — RC5 Padrão (12 bits)</span>
            <span class="badge">Philips Clássico</span>
          </div>
          <div class="profile-desc">Power: <code>0x0C</code> | Mute: <code>0x0D</code> (com alternância de toggle bit <code>0x800</code>).</div>
          <div class="test-grid">
            <button class="ir-btn btn-power" onclick="testProfile(0, 0, 'power')">Testar POWER</button>
            <button class="ir-btn btn-warn" onclick="testProfile(0, 0, 'mute')">Testar MUTE</button>
          </div>
        </div>

        <!-- Perfil C1 -->
        <div class="profile-card" id="card-p2-0">
          <div class="profile-title">
            <span>Perfil C1 — NEC 32-bit (0x02FD)</span>
            <span class="badge">TPV / AOC Brasil</span>
          </div>
          <div class="profile-desc">Power: <code>0x02FD48B7</code> | Mute: <code>0x02FD08F7</code>.</div>
          <div class="test-grid">
            <button class="ir-btn btn-power" onclick="testProfile(2, 0, 'power')">Testar POWER</button>
            <button class="ir-btn btn-warn" onclick="testProfile(2, 0, 'mute')">Testar MUTE</button>
          </div>
        </div>

        <!-- Perfil C2 -->
        <div class="profile-card" id="card-p2-1">
          <div class="profile-title">
            <span>Perfil C2 — NEC 32-bit (0x20DF)</span>
            <span class="badge">TPV Alternativo</span>
          </div>
          <div class="profile-desc">Power: <code>0x20DF10EF</code> | Mute: <code>0x20DF906F</code>.</div>
          <div class="test-grid">
            <button class="ir-btn btn-power" onclick="testProfile(2, 1, 'power')">Testar POWER</button>
            <button class="ir-btn btn-warn" onclick="testProfile(2, 1, 'mute')">Testar MUTE</button>
          </div>
        </div>

        <div>
          <label class="field-label" for="profileSelect">Escolha o perfil que funcionou na sua TV:</label>
          <select id="profileSelect">
            <option value="1-0">Perfil B — RC6 Mode 0 (20 bits) [58PUG6654/78]</option>
            <option value="0-0">Perfil A — RC5 Padrão (12 bits)</option>
            <option value="2-0">Perfil C1 — NEC 32-bit (0x02FD48B7)</option>
            <option value="2-1">Perfil C2 — NEC 32-bit (0x20DF10EF)</option>
          </select>
        </div>
        <button class="ir-btn btn-success" onclick="saveProfile()">💾 Salvar Perfil Escolhido (NVS)</button>
      </div>

      <!-- Disparo Manual Customizado -->
      <div class="card">
        <div class="profile-title"><span>Teste Manual / Código Hex Customizado</span></div>
        <div>
          <label class="field-label" for="customProto">Protocolo</label>
          <select id="customProto">
            <option value="RC6">RC6 Mode 0 (20 bits / comando ou raw)</option>
            <option value="RC5">RC5 (12 bits / comando ou raw)</option>
            <option value="NEC">NEC (32 bits)</option>
          </select>
        </div>
        <div>
          <label class="field-label" for="customHex">Código Hexadecimal (ex: 0x0C ou 0x02FD48B7)</label>
          <input type="text" id="customHex" placeholder="0x0C" value="0x0C">
        </div>
        <button class="ir-btn btn-accent" onclick="sendCustom()">📡 Enviar Código Manual</button>
      </div>
    </section>
  </div>

  <script>
    function vibrate() {
      if (navigator.vibrate) navigator.vibrate(40);
    }

    function toggleNumpad(btn) {
      const grid = document.getElementById('numpadGrid');
      const isOpen = grid.classList.toggle('open');
      btn.textContent = isOpen ? '🔢 Ocultar Teclado Numérico' : '🔢 Mostrar Teclado Numérico (0-9)';
    }

    function switchTab(tab, el) {
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
      document.querySelectorAll('.panel').forEach(p => p.classList.remove('active'));
      el.classList.add('active');
      document.getElementById('tab-' + tab).classList.add('active');
    }

    function setStatus(msg, isError = false) {
      const el = document.getElementById('statusLine');
      el.textContent = msg;
      el.style.color = isError ? '#f87171' : '#38bdf8';
    }

    function highlightActiveCard(profile, necSub) {
      document.querySelectorAll('.profile-card').forEach(c => c.classList.remove('selected'));
      const id = (profile === 2) ? `card-p2-${necSub}` : `card-p${profile}`;
      const card = document.getElementById(id);
      if (card) card.classList.add('selected');
      document.getElementById('profileSelect').value = `${profile}-${necSub}`;
    }

    async function loadStatus() {
      try {
        const res = await fetch('/api/status');
        const data = await res.json();
        document.getElementById('profileBadge').textContent = data.profileName;
        highlightActiveCard(data.profile, data.necSub);
        if (data.lastSignal) setStatus(data.lastSignal);
      } catch (e) {
        setStatus('Erro ao consultar status do ESP32', true);
      }
    }

    async function sendCmd(btn) {
      vibrate();
      try {
        const res = await fetch(`/api/command?btn=${encodeURIComponent(btn)}`, { method: 'POST' });
        const data = await res.json();
        if (data.ok) {
          setStatus(`Enviado [${btn.toUpperCase()}]: ${data.protocol} ${data.hexCode} (${data.bits} bits)`);
        } else {
          setStatus(data.message || 'Falha ao enviar comando', true);
        }
      } catch (e) {
        setStatus('Falha de conexão com o ESP32', true);
      }
    }

    async function testProfile(profile, necSub, cmd) {
      vibrate();
      try {
        const res = await fetch(`/api/test?profile=${profile}&nec_sub=${necSub}&cmd=${encodeURIComponent(cmd)}`, { method: 'POST' });
        const data = await res.json();
        if (data.ok) {
          setStatus(`Teste [${data.protocol}]: ${data.hexCode} (${data.bits} bits) - ${cmd.toUpperCase()}`);
        } else {
          setStatus(data.message || 'Falha no teste', true);
        }
      } catch (e) {
        setStatus('Erro ao disparar teste IR', true);
      }
    }

    async function saveProfile() {
      vibrate();
      const val = document.getElementById('profileSelect').value.split('-');
      const profile = parseInt(val[0], 10);
      const necSub = parseInt(val[1], 10);
      try {
        const res = await fetch(`/api/save-profile?profile=${profile}&nec_sub=${necSub}`, { method: 'POST' });
        const data = await res.json();
        if (data.ok) {
          document.getElementById('profileBadge').textContent = data.profileName;
          highlightActiveCard(profile, necSub);
          setStatus(`Perfil salvo na NVS: ${data.profileName}`);
        } else {
          setStatus('Erro ao salvar perfil', true);
        }
      } catch (e) {
        setStatus('Erro de comunicação ao salvar perfil', true);
      }
    }

    async function sendCustom() {
      vibrate();
      const proto = document.getElementById('customProto').value;
      const hex = document.getElementById('customHex').value.trim();
      if (!hex) {
        setStatus('Digite um código hexadecimal válido', true);
        return;
      }
      try {
        const res = await fetch(`/api/custom?proto=${encodeURIComponent(proto)}&hex=${encodeURIComponent(hex)}`, { method: 'POST' });
        const data = await res.json();
        if (data.ok) {
          setStatus(`Manual [${data.protocol}]: ${data.hexCode} (${data.bits} bits)`);
        } else {
          setStatus(data.message || 'Código inválido', true);
        }
      } catch (e) {
        setStatus('Erro ao enviar código manual', true);
      }
    }

    window.addEventListener('DOMContentLoaded', loadStatus);

    async function sendType() {
      const input = document.getElementById('ytTypeInput');
      const text = input.value.trim();
      const delayMs = document.getElementById('typeDelay').value;
      if (!text) {
        setStatus('Digite uma frase para enviar ao YouTube', true);
        return;
      }
      setStatus(`Digitando "${text}" na TV... aguarde`);
      try {
        const res = await fetch(`/api/type?text=${encodeURIComponent(text)}&delay=${delayMs}`, { method: 'POST' });
        const data = await res.json();
        if (data.ok) {
          setStatus(data.message);
          input.value = '';
        } else {
          setStatus(data.message || 'Erro ao digitar texto', true);
        }
      } catch (e) {
        setStatus('Erro de conexão ao enviar texto', true);
      }
    }

    document.addEventListener('keydown', (e) => {
      const kbdCheck = document.getElementById('pcKbdCheck');
      if (!kbdCheck || !kbdCheck.checked) return;
      const tag = (document.activeElement && document.activeElement.tagName) || '';
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;

      const map = {
        ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
        Enter: 'ok', Backspace: 'back', Escape: 'back', ' ': 'play',
        PageUp: 'ch_up', PageDown: 'ch_down', '+': 'vol_up', '=': 'vol_up', '-': 'vol_down',
        m: 'mute', M: 'mute', h: 'home', H: 'home'
      };
      let cmd = map[e.key];
      if (!cmd && e.key >= '0' && e.key <= '9') cmd = 'num_' + e.key;
      if (cmd) {
        e.preventDefault();
        sendCmd(cmd);
      }
    });
  </script>
</body>
</html>
)rawliteral";

// ======================================================================================
// HANDLERS DA API HTTP
// ======================================================================================
void sendReportJson(const IrSendReport& rep, int httpCode = 200) {
  String json = "{";
  json += "\"ok\":" + String(rep.ok ? "true" : "false") + ",";
  json += "\"protocol\":\"" + jsonEscape(rep.protocol) + "\",";
  json += "\"hexCode\":\"" + jsonEscape(rep.hexCode) + "\",";
  json += "\"bits\":" + String(rep.bits) + ",";
  json += "\"button\":\"" + jsonEscape(rep.button) + "\",";
  json += "\"message\":\"" + jsonEscape(rep.message) + "\"";
  json += "}";
  server.send(httpCode, "application/json", json);
}

void handleRoot() {
  server.send_P(200, "text/html", INDEX_HTML);
}

void handleStatus() {
  String ip = apFallbackActive ? WiFi.softAPIP().toString() : WiFi.localIP().toString();
  String json = "{";
  json += "\"ok\":true,";
  json += "\"profile\":" + String(activeProfile) + ",";
  json += "\"necSub\":" + String(activeNecSub) + ",";
  json += "\"profileName\":\"" + jsonEscape(getProfileLabel(activeProfile, activeNecSub)) + "\",";
  json += "\"lastSignal\":\"" + jsonEscape(lastSignalSummary) + "\",";
  json += "\"ip\":\"" + jsonEscape(ip) + "\",";
  json += "\"rc5Toggle\":" + String(rc5Toggle ? "true" : "false") + ",";
  json += "\"rc6Toggle\":" + String(rc6Toggle ? "true" : "false");
  json += "}";
  server.send(200, "application/json", json);
}

void handleCommand() {
  if (!server.hasArg("btn")) {
    IrSendReport err{false, "", "", 0, "", "Parâmetro 'btn' ausente."};
    sendReportJson(err, 400);
    return;
  }
  String btn = server.arg("btn");
  btn.toLowerCase();
  IrSendReport rep = dispatchProfileCommand(activeProfile, activeNecSub, btn);
  sendReportJson(rep, rep.ok ? 200 : 400);
}

void handleTest() {
  if (!server.hasArg("profile") || !server.hasArg("cmd")) {
    IrSendReport err{false, "", "", 0, "", "Parâmetros 'profile' e 'cmd' obrigatórios."};
    sendReportJson(err, 400);
    return;
  }

  int profile = server.arg("profile").toInt();
  int necSub = server.hasArg("nec_sub") ? server.arg("nec_sub").toInt() : NEC_SUB_02FD;
  String cmd = server.arg("cmd");
  cmd.toLowerCase();

  if (profile < PROFILE_RC5 || profile > PROFILE_NEC || necSub < NEC_SUB_02FD || necSub > NEC_SUB_20DF) {
    IrSendReport err{false, "", "", 0, cmd, "Perfil ou sub-tabela inválida."};
    sendReportJson(err, 400);
    return;
  }

  IrSendReport rep = dispatchProfileCommand(static_cast<uint8_t>(profile), static_cast<uint8_t>(necSub), cmd);
  sendReportJson(rep, rep.ok ? 200 : 400);
}

void handleSaveProfile() {
  if (!server.hasArg("profile")) {
    server.send(400, "application/json", "{\"ok\":false,\"message\":\"Parâmetro 'profile' ausente.\"}");
    return;
  }

  int profile = server.arg("profile").toInt();
  int necSub = server.hasArg("nec_sub") ? server.arg("nec_sub").toInt() : NEC_SUB_02FD;

  if (profile < PROFILE_RC5 || profile > PROFILE_NEC || necSub < NEC_SUB_02FD || necSub > NEC_SUB_20DF) {
    server.send(400, "application/json", "{\"ok\":false,\"message\":\"Valores inválidos.\"}");
    return;
  }

  saveSettingsToNVS(static_cast<uint8_t>(profile), static_cast<uint8_t>(necSub));

  String json = "{";
  json += "\"ok\":true,";
  json += "\"profile\":" + String(activeProfile) + ",";
  json += "\"necSub\":" + String(activeNecSub) + ",";
  json += "\"profileName\":\"" + jsonEscape(getProfileLabel(activeProfile, activeNecSub)) + "\"";
  json += "}";
  server.send(200, "application/json", json);
}

void handleCustom() {
  if (!server.hasArg("proto") || !server.hasArg("hex")) {
    IrSendReport err{false, "", "", 0, "manual", "Parâmetros 'proto' e 'hex' obrigatórios."};
    sendReportJson(err, 400);
    return;
  }

  String proto = server.arg("proto");
  proto.toUpperCase();
  String hexStr = server.arg("hex");
  hexStr.trim();

  if (hexStr.length() == 0) {
    IrSendReport err{false, proto, "", 0, "manual", "Código hexadecimal vazio."};
    sendReportJson(err, 400);
    return;
  }

  char* endPtr = nullptr;
  uint64_t value = strtoull(hexStr.c_str(), &endPtr, 16);
  if (endPtr == hexStr.c_str() || *endPtr != '\0') {
    IrSendReport err{false, proto, hexStr, 0, "manual", "Formato hexadecimal inválido."};
    sendReportJson(err, 400);
    return;
  }

  IrSendReport rep;
  if (proto == "NEC") {
    rep = sendNECCode(static_cast<uint32_t>(value & 0xFFFFFFFFULL), "manual");
  } else if (proto == "RC5") {
    // Se o valor <= 0x7F, trata como comando de 7 bits com toggle automático; senão envia pacote raw
    if (value <= 0x7FULL) {
      rep = sendRC5Code(static_cast<uint8_t>(value), "manual");
    } else {
      uint16_t bits = server.hasArg("bits") ? server.arg("bits").toInt() : kRC5Bits;
      if (rc5Toggle) value = irsend.toggleRC5(value);
      irsend.sendRC5(value, bits);
      rc5Toggle = !rc5Toggle;
      rep = {true, "RC5", formatHex(value, 3), bits, "manual", "RC5 manual enviado"};
    }
  } else if (proto == "RC6") {
    if (value <= 0xFFULL) {
      rep = sendRC6Code(static_cast<uint8_t>(value), "manual");
    } else {
      uint16_t bits = server.hasArg("bits") ? server.arg("bits").toInt() : kRC6Mode0Bits;
      if (rc6Toggle) value = irsend.toggleRC6(value, bits);
      irsend.sendRC6(value, bits);
      rc6Toggle = !rc6Toggle;
      rep = {true, "RC6", formatHex(value, 5), bits, "manual", "RC6 manual enviado"};
    }
  } else {
    rep = {false, proto, hexStr, 0, "manual", "Protocolo não suportado (use NEC, RC5 ou RC6)."};
    sendReportJson(rep, 400);
    return;
  }

  lastSignalSummary = rep.protocol + " " + rep.hexCode + " (" + String(rep.bits) + " bits) [MANUAL]";
  Serial.printf("[IR] %s\n", lastSignalSummary.c_str());
  sendReportJson(rep, 200);
}

// ======================================================================================
// DIGITADOR AUTOMÁTICO PARA GRADE DO YOUTUBE (7x4 + ESPAÇO) VIA IR
// ======================================================================================
String normalizeAsciiForYouTube(const String& raw) {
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
    if (b >= 'a' && b <= 'z') {
      out += static_cast<char>(b - 32);
    } else if ((b >= 'A' && b <= 'Z') || b == ' ') {
      out += static_cast<char>(b);
    }
  }
  return out;
}

void sendNavRepeat(const char* btn, int count, uint16_t stepDelayMs, int& totalSteps) {
  for (int i = 0; i < count; ++i) {
    dispatchProfileCommand(activeProfile, activeNecSub, btn);
    totalSteps++;
    delay(stepDelayMs);
  }
}

void handleType() {
  if (!server.hasArg("text")) {
    server.send(400, "application/json", "{\"ok\":false,\"message\":\"Parâmetro 'text' obrigatório.\"}");
    return;
  }

  String clean = normalizeAsciiForYouTube(server.arg("text"));
  clean.trim();
  if (clean.length() == 0) {
    server.send(400, "application/json", "{\"ok\":false,\"message\":\"Use letras A-Z ou espaços.\"}");
    return;
  }
  if (clean.length() > 40) {
    clean = clean.substring(0, 40);
  }

  int delayArg = server.hasArg("delay") ? server.arg("delay").toInt() : 180;
  uint16_t stepDelayMs = static_cast<uint16_t>(constrain(delayArg, 80, 600));

  // Cursor inicial na letra 'A' (linha 0, coluna 0) da grade 7x4 do YouTube TV
  int curRow = 0;
  int curCol = 0;
  int totalSteps = 0;

  for (size_t i = 0; i < clean.length(); ++i) {
    char c = clean[i];
    int targetRow = 0;
    int targetCol = 0;

    if (c == ' ') {
      targetRow = 4;
      targetCol = 1; // Barra de espaço na linha inferior
    } else {
      int idx = c - 'A';
      targetRow = idx / 7;
      targetCol = idx % 7;
    }

    // Evita sair da grade nas linhas parciais (linha 3: V-Z cols 0..4; linha 4: espaço)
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

  String json = "{";
  json += "\"ok\":true,";
  json += "\"typed\":\"" + jsonEscape(clean) + "\",";
  json += "\"steps\":" + String(totalSteps) + ",";
  json += "\"message\":\"Digitado '" + jsonEscape(clean) + "' (" + String(totalSteps) + " comandos IR)\"";
  json += "}";
  server.send(200, "application/json", json);
}

// ======================================================================================
// CONECTIVIDADE WI-FI (CONEXÃO DIRETA + FALLBACK WIFIMANAGER/AP + MDNS)
// ======================================================================================
void setupConnectivity() {
  WiFi.mode(WIFI_STA);
  Serial.printf("[WiFi] Conectando em \"%s\"...\n", WIFI_SSID);
  WiFi.begin(WIFI_SSID, WIFI_PASS);

  int attempts = 0;
  while (WiFi.status() != WL_CONNECTED && attempts < 30) {
    delay(500);
    Serial.print(".");
    attempts++;
  }
  Serial.println();

  bool connected = (WiFi.status() == WL_CONNECTED);
  if (!connected) {
    Serial.println("[WiFi] Não conectou em 15s. Abrindo portal WiFiManager...");
    WiFiManager wm;
    wm.setConfigPortalTimeout(180);
    connected = wm.autoConnect(AP_SETUP_SSID);
  }

  if (!connected) {
    Serial.println("[WiFi] Timeout no portal ou falha de conexão. Ativando modo AP offline...");
    WiFi.mode(WIFI_AP);
    WiFi.softAP(AP_FALLBACK_SSID);
    apFallbackActive = true;
    Serial.printf("[WiFi] Modo AP ativo! Rede: %s | IP: %s\n",
                  AP_FALLBACK_SSID, WiFi.softAPIP().toString().c_str());
  } else {
    apFallbackActive = false;
    Serial.printf("[WiFi] Conectado! IP do ESP32: %s\n", WiFi.localIP().toString().c_str());
  }

  if (MDNS.begin(MDNS_HOSTNAME)) {
    MDNS.addService("http", "tcp", 80);
    Serial.printf("[mDNS] Disponível em: http://%s.local\n", MDNS_HOSTNAME);
  } else {
    Serial.println("[mDNS] Falha ao iniciar mDNS.");
  }
}

void setupWebServer() {
  // Permite chamadas fetch() de páginas abertas localmente (file://) ou outro domínio na rede
  server.enableCORS(true);

  server.on("/", HTTP_GET, handleRoot);
  server.on("/api/status", HTTP_GET, handleStatus);
  server.on("/api/command", HTTP_ANY, handleCommand);
  server.on("/api/test", HTTP_ANY, handleTest);
  server.on("/api/save-profile", HTTP_ANY, handleSaveProfile);
  server.on("/api/custom", HTTP_ANY, handleCustom);
  server.on("/api/type", HTTP_ANY, handleType);

  server.onNotFound([]() {
    server.send(404, "application/json", "{\"ok\":false,\"message\":\"Endpoint não encontrado.\"}");
  });

  server.begin();
  Serial.println("[HTTP] Servidor Web iniciado na porta 80.");
}

// ======================================================================================
// SETUP E LOOP PRINCIPAIS
// ======================================================================================
void setup() {
  Serial.begin(115200);
  delay(200);
  Serial.println("\n=== Philips Smart IR Remote (ESP32) ===");

  // Inicializa o emissor infravermelho no GPIO 4
  irsend.begin();

  // Carrega o perfil salvo anteriormente na NVS (Preferences)
  loadSettingsFromNVS();

  // Configura Wi-Fi (WiFiManager + fallback AP) e mDNS (philips-tv.local)
  setupConnectivity();

  // Sobe o servidor web da interface e endpoints REST
  setupWebServer();
}

void loop() {
  server.handleClient();
}
