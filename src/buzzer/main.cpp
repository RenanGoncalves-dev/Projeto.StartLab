// Jukebox Buzzer Wi-Fi - ESP32 (esp32dev)
// Buzzer passivo/ativo conectado ao GPIO 23.

#include <Arduino.h>
#include <ESPmDNS.h>
#include <WebServer.h>
#include <WiFi.h>

#include "songs.h"

constexpr uint8_t BUZZER_PIN = 23;

constexpr char WIFI_SSID[] = "GREENLANTERN 2532";
constexpr char WIFI_PASS[] = "verde123";
constexpr char MDNS_HOSTNAME[] = "buzzer";

WebServer server(80);

int currentSongIndex = -1;
size_t currentNoteIndex = 0;
bool inGapPhase = false;
uint32_t phaseStartMs = 0;

void stopPlayback() {
  noTone(BUZZER_PIN);
  currentSongIndex = -1;
  currentNoteIndex = 0;
  inGapPhase = false;
}

void startNote(const Note& note) {
  if (note.freq == REST) {
    noTone(BUZZER_PIN);
  } else {
    tone(BUZZER_PIN, note.freq);
  }
  inGapPhase = false;
  phaseStartMs = millis();
}

static void advanceNote(const Song& song) {
  currentNoteIndex++;
  if (currentNoteIndex >= song.length) {
    Serial.println("[PLAYER] Musica finalizada.");
    stopPlayback();
    return;
  }
  startNote(song.notes[currentNoteIndex]);
}

void startSong(int index) {
  if (index < 0 || index >= static_cast<int>(SONG_COUNT) || SONGS[index].length == 0) {
    stopPlayback();
    return;
  }
  currentSongIndex = index;
  currentNoteIndex = 0;
  startNote(SONGS[currentSongIndex].notes[0]);
  Serial.printf("[PLAYER] Tocando: %s (%s)\n",
                SONGS[currentSongIndex].title,
                SONGS[currentSongIndex].subtitle);
}

void updatePlayback() {
  if (currentSongIndex < 0) return;

  const Song& song = SONGS[currentSongIndex];
  const Note& note = song.notes[currentNoteIndex];
  uint32_t elapsed = millis() - phaseStartMs;

  if (!inGapPhase) {
    if (elapsed < note.durationMs) return;
    noTone(BUZZER_PIN);
    if (note.gapMs > 0) {
      inGapPhase = true;
      phaseStartMs = millis();
      return;
    }
    advanceNote(song);
    return;
  }

  if (elapsed >= note.gapMs) {
    advanceNote(song);
  }
}

static void sendStatusJson() {
  char json[160];
  if (currentSongIndex >= 0) {
    snprintf(json, sizeof(json),
             "{\"playing\":true,\"id\":\"%s\",\"title\":\"%s\"}",
             SONGS[currentSongIndex].id,
             SONGS[currentSongIndex].title);
  } else {
    snprintf(json, sizeof(json), "{\"playing\":false}");
  }
  server.send(200, "application/json", json);
}

const String& buildHtmlPage() {
  static String html;
  if (!html.isEmpty()) {
    return html;
  }
  html.reserve(3600);
  html += F(
    "<!DOCTYPE html><html lang='pt-BR'><head>"
    "<meta charset='UTF-8'>"
    "<meta name='viewport' content='width=device-width,initial-scale=1'>"
    "<title>Buzzer Jukebox</title>"
    "<style>"
    "*{box-sizing:border-box;font-family:system-ui,-apple-system,sans-serif}"
    "body{margin:0;padding:20px;background:#0f172a;color:#f8fafc;display:flex;justify-content:center}"
    ".card{width:100%;max-width:460px;background:#1e293b;border:1px solid #334155;border-radius:16px;padding:20px;box-shadow:0 10px 25px rgba(0,0,0,.4)}"
    "h1{margin:0 0 6px;font-size:1.4rem;text-align:center}"
    ".status{text-align:center;font-size:.9rem;color:#cbd5e1;margin-bottom:18px;min-height:1.2em}"
    ".status.error{color:#fca5a5}"
    ".grid{display:grid;gap:10px}"
    "button{border:none;border-radius:10px;padding:14px 16px;font-size:1rem;cursor:pointer;text-align:left;transition:background .15s,transform .1s;background:#334155;color:#f8fafc}"
    "button:hover{background:#475569}"
    "button:active{transform:scale(.98)}"
    "button:focus-visible{outline:2px solid #60a5fa;outline-offset:2px}"
    "button.active{background:#2563eb}"
    "button small{display:block;font-size:.78rem;color:#cbd5e1;margin-top:2px}"
    ".stop{margin-top:14px;width:100%;text-align:center;background:#dc2626;font-weight:600}"
    ".stop:hover{background:#ef4444}"
    "</style></head><body><main class='card'>"
    "<h1>Buzzer Jukebox</h1>"
    "<div id='status' class='status' role='status' aria-live='polite'>Conectando...</div>"
    "<div class='grid' id='songGrid'>"
  );

  for (size_t i = 0; i < SONG_COUNT; i++) {
    html += "<button type='button' id='btn-";
    html += SONGS[i].id;
    html += "' data-song='";
    html += SONGS[i].id;
    html += "' aria-pressed='false'>";
    html += SONGS[i].title;
    html += "<small>";
    html += SONGS[i].subtitle;
    html += "</small></button>";
  }

  html += F(
    "</div>"
    "<button type='button' id='stopBtn' class='stop'>Parar</button>"
    "</main><script>"
    "const st=document.getElementById('status');"
    "const grid=document.getElementById('songGrid');"
    "function updateUI(d){"
    "st.classList.remove('error');"
    "grid.querySelectorAll('button').forEach(b=>{"
    "b.classList.remove('active');b.setAttribute('aria-pressed','false');"
    "});"
    "if(d.playing){"
    "st.textContent='Tocando: '+d.title;"
    "const btn=document.getElementById('btn-'+d.id);"
    "if(btn){btn.classList.add('active');btn.setAttribute('aria-pressed','true');}"
    "}else{st.textContent='Pronto para tocar';}"
    "}"
    "function showConnError(){"
    "st.classList.add('error');"
    "st.textContent='Sem conexão com o buzzer';"
    "}"
    "async function play(id){"
    "try{"
    "const r=await fetch('/play?id='+encodeURIComponent(id));"
    "if(!r.ok)throw new Error();"
    "updateUI(await r.json());"
    "}catch(e){showConnError();}"
    "}"
    "async function stopSong(){"
    "try{"
    "const r=await fetch('/stop');"
    "if(!r.ok)throw new Error();"
    "updateUI(await r.json());"
    "}catch(e){showConnError();}"
    "}"
    "async function fetchStatus(){"
    "try{"
    "const r=await fetch('/status');"
    "if(!r.ok)throw new Error();"
    "updateUI(await r.json());"
    "}catch(e){showConnError();}"
    "}"
    "grid.addEventListener('click',e=>{"
    "const btn=e.target.closest('button[data-song]');"
    "if(btn)play(btn.dataset.song);"
    "});"
    "document.getElementById('stopBtn').addEventListener('click',stopSong);"
    "fetchStatus();"
    "setInterval(fetchStatus,1500);"
    "</script></body></html>"
  );
  return html;
}

void setupWebServer() {
  server.on("/", HTTP_GET, []() {
    server.send(200, "text/html", buildHtmlPage());
  });

  server.on("/play", HTTP_GET, []() {
    if (!server.hasArg("id")) {
      server.send(400, "application/json", "{\"error\":\"missing id\"}");
      return;
    }
    String id = server.arg("id");
    for (size_t i = 0; i < SONG_COUNT; i++) {
      if (id == SONGS[i].id) {
        startSong(static_cast<int>(i));
        sendStatusJson();
        return;
      }
    }
    server.send(404, "application/json", "{\"error\":\"song not found\"}");
  });

  server.on("/stop", HTTP_GET, []() {
    stopPlayback();
    Serial.println("[PLAYER] Parado pela interface web.");
    sendStatusJson();
  });

  server.on("/status", HTTP_GET, []() {
    sendStatusJson();
  });

  server.begin();
}

void setup() {
  Serial.begin(115200);
  pinMode(BUZZER_PIN, OUTPUT);
  noTone(BUZZER_PIN);

  delay(200);

  tone(BUZZER_PIN, 1000, 80);
  delay(100);
  noTone(BUZZER_PIN);

  Serial.println();
  Serial.println("=== Buzzer Jukebox - ESP32 (GPIO 23) ===");
  Serial.printf("Conectando ao Wi-Fi: %s\n", WIFI_SSID);

  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASS);

  uint32_t wifiStart = millis();
  while (WiFi.status() != WL_CONNECTED && (millis() - wifiStart < 15000)) {
    delay(400);
    Serial.print(".");
  }

  Serial.println();
  if (WiFi.status() == WL_CONNECTED) {
    Serial.print("Conectado! IP: ");
    Serial.println(WiFi.localIP());

    if (MDNS.begin(MDNS_HOSTNAME)) {
      Serial.printf("mDNS ativo: http://%s.local\n", MDNS_HOSTNAME);
    }
  } else {
    Serial.println("Nao conectou no Wi-Fi em 15s. Subindo AP de fallback...");
    WiFi.mode(WIFI_AP);
    WiFi.softAP("Buzzer-Jukebox");
    Serial.print("AP ativo! Conecte no Wi-Fi 'Buzzer-Jukebox' e acesse: http://");
    Serial.println(WiFi.softAPIP());
  }

  setupWebServer();
  Serial.println("Servidor web iniciado!");
}

void loop() {
  server.handleClient();
  updatePlayback();

  static uint32_t lastHeartbeatMs = 0;
  if (millis() - lastHeartbeatMs >= 5000) {
    lastHeartbeatMs = millis();
    if (WiFi.getMode() == WIFI_AP) {
      Serial.printf("[AP] http://%s\n", WiFi.softAPIP().toString().c_str());
    } else if (WiFi.status() == WL_CONNECTED) {
      Serial.printf("[WIFI] IP: http://%s (ou http://%s.local)\n",
                    WiFi.localIP().toString().c_str(), MDNS_HOSTNAME);
    } else {
      Serial.println("[WIFI] Desconectado, tentando reconectar...");
    }
  }
}
