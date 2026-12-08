# SmartLab v2 (Central ESP-NOW + React PWA/Capacitor + Fastify/Prisma)

Nova versão do aplicativo SmartLab organizada em monorepo npm workspaces, usando uma placa **ESP32 Central** como gateway único para os nós **TV & Buzzer**, **Tomada 3D** e **Bocal Lâmpada** via **ESP-NOW**.

## Arquitetura

```text
App React (BLE / Wi-Fi / API)  <->  ESP32 Central (ESP-NOW v1/v2)  <->  Nós (TV, Tomada 3D, Bocal)
          ^
          | (opcional, modo API)
  Fastify 5 + WebSocket + Prisma SQLite
```

- **Central BLE / Wi-Fi**: o celular ou navegador conecta em um único dispositivo (`SmartLab-Central` no BLE ou `http://smartlab-central.local` no Wi-Fi) e a Central encaminha comandos e lê o retorno (ACK) dos nós via ESP-NOW.
- **API Local opcional (`apps/api`)**: servidor Node.js com Fastify 5, Zod, WebSocket (`/ws`), histórico de comandos e cenas persistidas em SQLite via Prisma 7.
- **App Web / Android (`apps/web`)**: React 19, TypeScript, TanStack React Query, Vite PWA (`vite-plugin-pwa`), Capacitor Android e assistente de voz **SARA**.
- **Pacote compartilhado (`packages/shared`)**: schemas Zod, catálogo de músicas/presets/cenas e motor `SaraEngine`.

## Firmware da Central ESP-NOW

O código da Central fica em [src/central_espnow/main.cpp](../src/central_espnow/main.cpp) usando o protocolo estendido em [include/smartlab_espnow.h](../include/smartlab_espnow.h) (compatível com nós v1 já gravados e pacotes v2 com número de sequência para correlação de ACK).

Para gravar na placa ESP32 padrão:

```powershell
pio run -e central_espnow -t upload
```

## Como rodar o monorepo

Na pasta `smartlab-v2`:

```powershell
npm install
npm run db:generate
npm run db:push
npm run typecheck
npm test
npm run build
```

### Modo API + Web em desenvolvimento

```powershell
# Terminal 1: API Fastify na porta 3333 (opcional: $env:CENTRAL_URL="http://192.168.4.1")
npm run dev:api

# Terminal 2: Painel React + Vite PWA na porta 5173
npm run dev:web
```

### Gerar APK Android (Capacitor)

```powershell
cd apps/web
npm run cap:sync
cd android
.\gradlew.bat assembleDebug --no-daemon
```

## Documentação, Organização e Integração n8n

- **Arquitetura & Organização:** [docs/ARQUITETURA_E_ORGANIZACAO.md](docs/ARQUITETURA_E_ORGANIZACAO.md)
- **Guia Iniciante de n8n:** [docs/N8N_GUIA_INICIANTE.md](docs/N8N_GUIA_INICIANTE.md)
- **Workflow pronto para importar no n8n:** [infra/n8n/sara-sync-workflow.json](infra/n8n/sara-sync-workflow.json)
- **Variáveis de ambiente (modelo):** [.env.example](.env.example)
- **Histórico de versões:** [docs/CHANGELOG.md](docs/CHANGELOG.md)
- **Planilhas prontas para Google Drive / Sheets:**
  - [docs/planilhas/releases_apk.csv](docs/planilhas/releases_apk.csv) — Controle de versões de APK
  - [docs/planilhas/backlog_organizacao.csv](docs/planilhas/backlog_organizacao.csv) — Backlog e prioridades do projeto
