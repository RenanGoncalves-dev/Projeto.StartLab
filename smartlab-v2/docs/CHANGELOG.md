# Changelog — SmartLab v2 & S.A.R.A

Todas as alterações relevantes de arquitetura, vozes, organização, automação e builds versionados de APK.

---

## [2.3.1] — 2026-12-07 (Branch `feat/sara-organizacao-n8n`)

### Identidade & Vozes Neurais
- Removidas todas as referências externas de marca/cultura pop (Stark/Marvel) em `smartlab-v2` e `sara-ia-lab`, mantendo identidade 100% própria da **S.A.R.A**.
- Preservadas intactas as **3 vozes neurais PT-BR** (Android `EdgeNeuralTts.java` + Desktop `msedge-tts`):
  - **Thalita Neural (Dinâmica)**
  - **Francisca Neural (Suave)**
  - **Antônio Neural (Grave)**

### Organização & Produtividade
- Adicionadas tabelas `TaskItem`, `QuickNote` e `SyncLog` no Prisma SQLite (`apps/api/prisma/schema.prisma` e `src/db.ts`).
- Criadas rotas REST completas em `apps/api/src/orgRoutes.ts` para tarefas, captura de ideias, conversão de ideia em tarefa (`POST /api/org/notes/:id/promote`) e resumo de produtividade (`GET /api/org/summary`).
- Integrada aba **Organização & n8n** em `apps/web/src/components/HistoryScenesTab.tsx` sem poluir a barra inferior mobile.

### Automação & Integração n8n
- Criado serviço `apps/api/src/n8nBridge.ts` com disparo de webhooks JSON (`task.created`, `task.updated`, `task.completed`, `note.created`, `scene.executed`, `manual.sync`), timeout seguro (4s) e auditoria em `SyncLog`.
- Criado endpoint autenticado de entrada `POST /api/integrations/n8n/inbound` com deduplicação idempotente por `externalId` (evita tarefas duplicadas vindas do Notion/Calendar).
- Adicionados `.env.example`, workflow pronto para importar (`infra/n8n/sara-sync-workflow.json`), guia iniciante (`docs/N8N_GUIA_INICIANTE.md`) e testes automatizados (`apps/api/test/orgN8n.test.ts`).

### Documentação & Planilhas
- Criados `docs/ARQUITETURA_E_ORGANIZACAO.md`, `docs/planilhas/releases_apk.csv` e `docs/planilhas/backlog_organizacao.csv` prontos para upload no Google Drive / Google Sheets.

---

## [2.3.0] — 2026-12-07 (`main`)
- Redesign Smart Home no `apps/web`, voz neural `EdgeNeuralTts.java` nativa no Android, controle de estado IR da TV, margem segura 3D e firmware atualizado do bocal/tomada/central.

## [2.1.0] — 2026-12-07 (`main`)
- Integração do motor próprio `SaraBrain` (`TF-IDF + Naive Bayes + Fuzzy PT-BR`) em `packages/shared/src/brain/` e correções BLE/ESP-NOW.

## [2.0.1] — 2026-12-04 (`main`)
- Baseline inicial do monorepo `smartlab-v2` com Central ESP-NOW, API Fastify/Prisma, App React PWA/Capacitor e build versionado de APK.
