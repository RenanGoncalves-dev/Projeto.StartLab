# SmartLab (Projeto.StartLab)

Conjunto de firmwares para ESP32 e ESP32-C3, painéis web locais e aplicativo Android/Laravel para automação de bancada e laboratório via **BLE**, **Wi-Fi HTTP** e **ESP-NOW**.

## Ambientes de firmware (PlatformIO)

| Ambiente (`platformio.ini`) | Placa | Pasta | Hardware e função |
| :--- | :--- | :--- | :--- |
| `central_espnow` | `esp32dev` | [src/central_espnow/](src/central_espnow/) | Central ESP-NOW + BLE + Wi-Fi Hub com descoberta de nós, roteamento por papel/MAC, retorno de ACK e cenas locais. |
| `controle_tv` | `esp32dev` | [src/controle_tv/](src/controle_tv/) | Controle IR Philips (`RC5`/`RC6`/`NEC`) no GPIO 4, buzzer no GPIO 23, servidor HTTP, BLE (`SmartLab-TV`) e ESP-NOW. |
| `tomada_inteligente` | `esp32-c3-devkitm-1` | [src/tomada_inteligente/](src/tomada_inteligente/) | Relé no GPIO 0 (Active-LOW) para impressora 3D, com etapas de impressão, pós-calibração e resfriamento, BLE (`SmartLab-Tomada`) e ESP-NOW. |
| `bocal_lampada` | `esp32-c3-devkitm-1` | [src/bocal_lampada/](src/bocal_lampada/) | Relé no GPIO 0 (Active-LOW) para lâmpada com timer automático, BLE (`SmartLab-Bocal`) e ESP-NOW. |
| `buzzer` | `esp32dev` | [src/buzzer/](src/buzzer/) | Jukebox Wi-Fi dedicada com 11 músicas no GPIO 23. |
| `espnow_mac` | `esp32dev` | [src/espnow_mac/](src/espnow_mac/) | Utilitário Serial (`115200` baud) para ler MAC e testar pacotes ESP-NOW no ESP32 padrão. |
| `espnow_mac_c3` | `esp32-c3-devkitm-1` | [src/espnow_mac/](src/espnow_mac/) | Mesmo utilitário Serial compilado para ESP32-C3 Super Mini. |

Os headers compartilhados ficam em [include/smartlab_ble.h](include/smartlab_ble.h) e [include/smartlab_espnow.h](include/smartlab_espnow.h).

## Painéis avulsos e aplicativo unificado

- Painéis HTML diretos por HTTP: [controle.html](controle.html), [tomada.html](tomada.html) e [bocal_lampada.html](bocal_lampada.html).
- Aplicativo unificado (Laravel 11, Vite e Capacitor Android) com controle BLE, Wi-Fi, ponte ESP-NOW e assistente de voz **SARA**: [smartlab-app/README.md](smartlab-app/README.md).
- Novo monorepo v2 (`smartlab-v2/`) com API Fastify/Prisma, app React PWA/Capacitor + SARA híbrida integrada ao motor próprio `SaraBrain` (`sara-ia-propria`) e geração versionada de APKs (`npm run apk:debug`): [smartlab-v2/README.md](smartlab-v2/README.md).
- Laboratório da IA própria (`sara-ia-lab/`, integrado da branch `feat/sara-ia-stark-mobile`) com `packages/sara-ia-propria`, app Desktop Electron (`apps/sara-desktop`) e app Mobile PWA/Capacitor (`apps/sara-mobile`): [sara-ia-lab/README.md](sara-ia-lab/README.md).
- Arquitetura e comandos da assistente de voz: [smartlab-app/SARA_IA_DOCS.md](smartlab-app/SARA_IA_DOCS.md).

## Como compilar os firmwares

Com o PlatformIO instalado na máquina:

```powershell
# Compilar todos os ambientes
pio run

# Enviar um ambiente específico pela USB
pio run -e controle_tv -t upload
pio run -e tomada_inteligente -t upload
pio run -e bocal_lampada -t upload
```

Quando a rede Wi-Fi configurada não responde em 8 segundos, cada placa sobe um Access Point próprio (`Philips-TV-Remote`, `Tomada-Inteligente` ou `Bocal-Lampada`) no endereço `http://192.168.4.1`, mantendo também o serviço GATT BLE ativo para operação local.
