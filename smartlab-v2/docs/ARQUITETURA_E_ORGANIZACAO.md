# Arquitetura, Organização e Integrações — SmartLab v2 & S.A.R.A

Documento técnico consolidado da arquitetura atual do projeto, cobrindo hardware ESP32, IA própria, vozes neurais PT-BR, módulo de organização pessoal e sincronização com **n8n**.

---

## 1. Visão Geral da Arquitetura

```mermaid
flowchart LR
  subgraph APP["App Mobile Android / Web PWA (@smartlab/web)"]
    UI["Abas: Início, TV & Som, 3D Print, Luz, SARA, Organização & Logs"]
    TTS["Voz Neural PT-BR\n(EdgeNeuralTts.java / WebSpeech)"]
    IA["Motor Próprio SaraBrain\n(Fuzzy + TF-IDF + Naive Bayes)"]
  end

  subgraph API["API Local (@smartlab/api — Fastify 5 + Prisma SQLite)"]
    HW["Rotas de Hardware & Cenas\n(/api/nodes, /api/scenes, /ws)"]
    ORG["Rotas de Organização\n(/api/org/tasks, /notes, /summary)"]
    N8N["Ponte n8n\n(n8nBridge.ts + /api/integrations/n8n/*)"]
  end

  subgraph EXT["Automação & Hardware"]
    CENTRAL["ESP32 Central (BLE / Wi-Fi / ESP-NOW)\nNós: TV & Buzzer, Tomada 3D, Bocal"]
    FLOW["n8n (http://localhost:5678)\nNotion • Google Calendar • Alertas"]
  end

  APP <-->|"BLE Direto ou HTTP"| CENTRAL
  APP <-->|"HTTP + WebSocket"| API
  HW <-->|"HTTP centralBridge"| CENTRAL
  N8N <-->|"Webhooks JSON Autenticados"| FLOW
```

---

## 2. Vozes Neurais PT-BR Preservadas

As 3 vozes neurais em português do Brasil funcionam com fallback automático offline:

| Nome na Interface | Identificador Neural | Perfil |
| :--- | :--- | :--- |
| **Thalita Neural (Dinâmica)** | `pt-BR-ThalitaMultilingualNeural` | Padrão — entonação natural e ágil |
| **Francisca Neural (Suave)** | `pt-BR-FranciscaNeural` | Calma e acolhedora |
| **Antônio Neural (Grave)** | `pt-BR-AntonioNeural` | Voz masculina grave |

---

## 3. Módulo de Organização & Produtividade (`@smartlab/api`)

### Modelos SQLite (Prisma)
- **`TaskItem`**: tarefas com `title`, `category` (`pessoal`, `casa`, `estudos`, `projeto`, `trabalho`), `priority` (`alta`, `media`, `baixa`), `status` (`pendente`, `em_andamento`, `concluida`), `dueDate`, `source` e `externalId` único (deduplicação).
- **`QuickNote`**: captura rápida de ideias/anotações com conversão direta em tarefa (`promotedTaskId`).
- **`SyncLog`**: histórico de todas as tentativas de envio/recebimento com o `n8n` (status HTTP e eventuais erros).

### Endpoints Principais
| Método & Rota | Finalidade |
| :--- | :--- |
| `GET /api/org/summary` | Contadores de tarefas, notas, status do n8n e últimos 10 logs de sincronização |
| `GET / POST /api/org/tasks` | Listar e criar tarefas (dispara `task.created` para o n8n) |
| `PATCH / DELETE /api/org/tasks/:id` | Atualizar/concluir (`task.completed` / `task.updated`) ou remover tarefa |
| `GET / POST /api/org/notes` | Listar e capturar ideias rápidas (`note.created`) |
| `POST /api/org/notes/:id/promote` | Converte uma ideia em tarefa ativa no backlog |
| `POST /api/integrations/n8n/sync` | Disparo manual de sincronização completa para o n8n |
| `POST /api/integrations/n8n/inbound` | Recebe tarefas/notas do n8n com proteção por header `x-sara-webhook-token` |

---

## 4. Segurança & Regras Operacionais

1. **Segredos apenas em `.env`**: nunca versionar tokens do n8n, senhas Wi-Fi ou bancos `.db`. Use `.env.example` como modelo.
2. **Idempotência**: toda tarefa vinda de sistemas externos (Notion, Google Calendar via n8n) deve enviar `externalId` para evitar duplicação.
3. **Versionamento obrigatório de APK**: todo APK gerado deve incrementar `versionName` (SemVer) e `versionCode` no Android, mantendo registro em `docs/planilhas/releases_apk.csv`.
