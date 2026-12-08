# Guia Rápido de n8n para Iniciantes (Conectando a S.A.R.A)

O **n8n** é uma ferramenta gratuita e visual de automação: você liga bloquinhos ("quando acontecer X na S.A.R.A → faça Y no Notion, Google Calendar ou Telegram") sem precisar escrever código de integração.

---

## Passo 1 — Subir o n8n no seu PC (1 comando)

No terminal, rode (gratuito e local):

```bash
npx n8n
```

Ou com Docker:

```bash
docker run -it --rm --name n8n -p 5678:5678 -v ~/.n8n:/home/node/.n8n n8nio/n8n
```

Depois abra no navegador: **http://localhost:5678** e crie sua conta local (fica só no seu computador).

---

## Passo 2 — Importar o fluxo pronto da S.A.R.A (3 cliques)

1. No n8n, clique em **Create Workflow**.
2. No menu superior direito (`...`), clique em **Import from File...** e selecione:
   `smartlab-v2/infra/n8n/sara-sync-workflow.json`
3. Clique no primeiro bloco (**Receber Evento da S.A.R.A**), copie a **Production URL** (algo como `http://localhost:5678/webhook/sara-eventos`) e ative o botão **Active** no topo direito.

---

## Passo 3 — Ligar a API da S.A.R.A ao n8n

1. Copie `smartlab-v2/.env.example` para `smartlab-v2/.env`.
2. Cole a URL do webhook do n8n:
   ```env
   N8N_WEBHOOK_URL="http://localhost:5678/webhook/sara-eventos"
   N8N_WEBHOOK_SECRET="escolha-uma-senha-forte-aqui"
   SARA_INBOUND_TOKEN="outro-token-para-entrada"
   ```
3. Suba a API normalmente (`npm run dev:api`). Agora toda tarefa ou ideia criada na aba **Organização & n8n** da S.A.R.A dispara automaticamente para o seu n8n!

---

## Passo 4 — Enviar tarefas DO n8n PARA a S.A.R.A (ex.: Notion → S.A.R.A)

No n8n, adicione um bloco **HTTP Request**:
- **Method:** `POST`
- **URL:** `http://localhost:3333/api/integrations/n8n/inbound`
- **Header:** `x-sara-webhook-token: <seu SARA_INBOUND_TOKEN>`
- **Body (JSON):**
  ```json
  {
    "action": "upsert_task",
    "title": "Estudar protocolo MQTT do S.A.R.A",
    "category": "estudos",
    "priority": "alta",
    "externalId": "notion-123"
  }
  ```
*(Usando `externalId`, o n8n pode rodar várias vezes sem nunca duplicar a tarefa na S.A.R.A!)*
