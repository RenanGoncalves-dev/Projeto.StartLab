# Documentação técnica da IA SARA (`SmartLab SARA`)

A **SARA** é a assistente de controle por voz do aplicativo **SmartLab** (`br.smartlab.control`). Ela recebe fala em português (`pt-BR`) usando o reconhecedor online do aparelho, analisa o texto por regras determinísticas com checagem de estado, envia comandos por **Bluetooth Low Energy (BLE)** para os ESPs e responde em voz alta via `TextToSpeech`.

## Visão geral e arquitetura

O reconhecimento de voz exige internet no celular, enquanto o acionamento dos dispositivos acontece apenas via Bluetooth local (ou pela ponte BLE para ESP-NOW). O fluxo abaixo resume o caminho completo de uma fala até a resposta:

```mermaid
flowchart TD
    User["Usuário (voz em pt-BR)"] --> NetCheck{"SaraVoicePlugin.checkInternet()"}
    NetCheck -- "Offline" --> OfflineMsg["Aviso na tela + TTS: Sem internet"]
    NetCheck -- "Online" --> ASR["Android SpeechRecognizer (pt-BR) / Web Speech"]
    ASR --> Wake["extractWakeAndCommand()"]
    Wake -- "Somente wake word" --> Speak["SaraVoiceController.speak()"]
    Wake -- "Comando extraido" --> Split["splitCompoundClauses() -> parseCompoundIntents()"]
    Split --> Engine["SaraEngine.executeTranscript()"]
    Engine -->|"Consulta estado real BLE"| BleQuery["sendViaBle('tomada'|'bocal', 'status') / ('tv', 'buzzer:status')"]
    Engine -->|"Checa memoria TV (IR)"| EnsureTv["ensureTvOn() -> tv:power + delay 5000ms"]
    EnsureTv --> ExecBle["SmartLabClient.sendViaBle(nodeKey, bleCmd)"]
    BleQuery --> ExecBle
    ExecBle -->|"BLE direto ou bridge ESP-NOW"| Esp["ESP32 / ESP32-C3 (TV, Buzzer, Tomada 3D, Bocal)"]
    Engine --> StateSync["Salva smartlab_sara_state_v1 + atualiza UI"]
    Engine --> Speak
```

`SaraVoicePlugin.checkInternet()` e `SaraVoiceController.checkInternet()` bloqueiam a abertura do microfone quando o celular está sem internet. Na camada de envio, `SmartLabClient.sendViaBle()` nunca usa HTTP Wi-Fi, mesmo se a chave manual do aplicativo estiver em Wi-Fi. Quando apenas um ESP está conectado por Bluetooth e os endereços MAC foram descobertos na aba ESP-NOW, o envio é redirecionado automaticamente via `mesh:send:<MAC>:<cmd>`.

Toda resposta aparece no campo `#saraReplyLine`, fica registrada no histórico `#saraLogList` e é lida pelo sintetizador `TextToSpeech` (ou `window.speechSynthesis` no navegador), pausando o microfone antes da fala para evitar autoescuta.

## Estrutura de arquivos e componentes

| Arquivo | Camada | Função no fluxo |
| :--- | :--- | :--- |
| [SaraVoicePlugin.java](android/app/src/main/java/br/smartlab/control/SaraVoicePlugin.java) | Android nativo (Plugin Capacitor) | Checa rede (`ConnectivityManager`), pede permissão `RECORD_AUDIO`, inicia `SpeechRecognizer` (`pt-BR`, `EXTRA_PREFER_OFFLINE=false`) e fala respostas com `TextToSpeech`. |
| [MainActivity.java](android/app/src/main/java/br/smartlab/control/MainActivity.java) | Android nativo | Registra `SaraVoicePlugin.class` antes de `super.onCreate(savedInstanceState)`. |
| [AndroidManifest.xml](android/app/src/main/AndroidManifest.xml) | Manifesto Android | Declara `RECORD_AUDIO`, `ACCESS_NETWORK_STATE` e `<queries>` para `RecognitionService` e `TTS_SERVICE` (exigido no Android 11+ com `targetSdkVersion 34`). |
| [saraVoice.js](resources/js/sara/saraVoice.js) | Ponte JS (`SaraVoiceController`) | Chama `NativeSaraVoice` no APK Android e usa Web Speech API (`SpeechRecognition` e `speechSynthesis`) como alternativa no navegador. |
| [saraEngine.js](resources/js/sara/saraEngine.js) | Motor NLU + máquina de estados | Normaliza o texto em PT-BR, detecta wake word, separa cláusulas compostas, valida pré-condições e executa intenções via `SaraEngine`. |
| [smartlabClient.js](resources/js/transports/smartlabClient.js) | Transporte unificado | Fornece `sendViaBle(nodeKey, bleCmd)` com conexão BLE direta e encaminhamento BLE para ESP-NOW. |
| [app.js](resources/js/app.js) | Interface | Controla a escuta contínua e o botão único de fala, sincroniza a memória com cliques manuais e atualiza os badges. |
| [index.html](index.html) e [smartlab.blade.php](resources/views/smartlab.blade.php) | UI (Capacitor e Laravel) | Exibe o botão rápido `#saraQuickBtn` e a aba `#panel-sara` com controles de voz, caixa de teste por texto, memória e histórico. |
| [app.css](resources/css/app.css) | Estilos | Define a barra de 5 abas, badges `.badge.ok` e `.badge.off`, `.sara-reply-box`, `.sara-mem-grid` e `.sara-log-list`. |

## Pipeline da IA

Em vez de enviar os comandos para um LLM externo (o que adicionaria latência, custo de API e risco de inventar comandos inválidos para as placas), a SARA usa um analisador determinístico em [saraEngine.js](resources/js/sara/saraEngine.js) com expressões regulares pré-compiladas.

### Normalização (`normalizePt`)
O texto recebido passa por minúsculas, remoção de acentos com `normalize('NFD').replace(RE_DIACRITICS, '')` e substituição de pontuação e espaços extras para simplificar comparações em português.

### Detecção de wake word (`extractWakeAndCommand`)
Na escuta contínua (`requireWakeWord = true`), apenas frases com `sara`, `saara`, `sarah` ou `zara` (com saudações opcionais como `oi sara`, `ola sara`, `ei sara`, `e ai sara` ou `fala sara`) são processadas. No botão **Falar com a SARA** e no campo de texto (`requireWakeWord = false`), o comando executa direto.

Expressões introdutórias (`por favor`, `pode`, `poderia`, `quero que voce`, `me faz um favor`) são removidas antes da classificação. Se restar apenas uma saudação ou checagem de presença (`oi`, `voce esta ai`, `ta ai`, `responde`), a função marca `wakeOnly: true` e a SARA responde `"Oi! Pode falar o comando para a SARA."` sem tocar no hardware.

### Comandos compostos (`splitCompoundClauses` e `parseCompoundIntents`)
Antes de dividir a frase, buscas do YouTube (`pesquisar <termo> no youtube`) são protegidas para não quebrar um termo que contenha `"e"`. Nos demais casos, o texto é dividido por `" e depois "`, `" depois "`, `" e entao "`, `" entao "` e `" e "`, gerando uma fila de intenções executadas em ordem por `executeTranscript()`.

## Memória de estado e pré-condições

A assistente combina persistência em `localStorage` (`smartlab_sara_state_v1`, necessária para a TV porque o infravermelho não retorna estado) com consultas reais por BLE antes de acionar os outros módulos.

```json
{
  "tv": { "powerOn": false, "currentApp": "none", "muted": false, "bootDelayMs": 5000 },
  "buzzer": { "playing": false, "id": "", "title": "" },
  "tomada": { "on": false, "state": "OFF", "stateLabel": "Desligada" },
  "bocal": { "on": false, "timerActive": false, "remainingSec": 0 }
}
```

### TV Philips (infravermelho unidirecional)
Como a TV não envia resposta pelo LED IR, `SaraEngine` guarda `state.tv.powerOn`, acompanha cliques manuais feitos na aba TV (`noteManualTvCommand`) e disponibiliza o botão **Alternar TV (IR)** para corrigir a memória caso alguém use o controle físico.

Comandos que dependem da TV ligada (`tv_app`, `tv_youtube_search`, `tv_vol_up`, `tv_vol_down`, `tv_mute`, `tv_ch_up`, `tv_ch_down`, `tv_source`, `tv_back`, `tv_play_pause`) chamam `ensureTvOn()`. Se `powerOn` for `false`, a SARA envia `tv:power` via BLE, aguarda `bootDelayMs` (`5000` ms) para a inicialização da TV e só depois envia o comando alvo. Em comandos compostos como *"SARA, ligue a TV e coloque no YouTube"*, a TV é ligada uma única vez antes de abrir o app; se já constava ligada, vai direto ao app. Pedir para ligar uma TV já ligada retorna `"A TV já está ligada."`, e pedir para desligar já desligada retorna `"A TV já está desligada."`.

### Impressora 3D e Tomada Inteligente
Antes de enviar `on`, `off`, `start`, `next` ou `add`, a assistente consulta `status` real do ESP32-C3 via BLE (`syncNodeViaBle('tomada')`). Os perfis de ciclo seguem `BAMBULAB_PRESETS` em [protocol.js](resources/js/transports/protocol.js):
1. `bench` (`10s / 5s / 5s / 10s`) para testes em bancada.
2. `pla` (`3600s / 300s / 120s / 300s`), usado como padrão ao pedir para iniciar impressão sem especificar material.
3. `petg` (`5400s / 300s / 120s / 480s`).
4. `abs` (`7200s / 600s / 180s / 900s`) para ABS e ASA.

Se a impressora já estiver em um ciclo ativo (`PRINTING`, `POST_CALIBRATION` ou `COOLDOWN`), o comando `tomada_start` é recusado para não sobrescrever o cronômetro atual. Da mesma forma, `tomada_next` e `tomada_add` são bloqueados quando a tomada está em `OFF`, `FINISHED` ou `MANUAL_ON`, e comandos redundantes de ligar/desligar retornam apenas o aviso de estado.

### Buzzer
Ao receber um pedido para tocar ou parar música, a SARA consulta `buzzer:status` no nó `tv` via BLE. Se a música pedida já estiver tocando, ela apenas avisa. Se outra música estiver ativa, ela envia `buzzer:stop`, espera `120` ms e inicia a nova com `buzzer:play:<id>`. Estão mapeadas todas as 11 faixas de [songs.h](../src/buzzer/songs.h): `evangelion`, `rei_leao`, `imperial`, `mario`, `tetris`, `final_fantasy`, `song_of_time`, `sarias_song`, `zelda_lullaby`, `song_of_storms` e `botw_opening`.

### Luz e Bocal
Antes de acender, apagar ou configurar temporizador, `syncNodeViaBle('bocal')` lê o estado real da lâmpada por BLE. Comandos repetidos (acender já acesa ou apagar já apagada) viram apenas aviso falado. Timers aceitam minutos ou segundos falados e informam caso a lâmpada tenha sido acesa junto com a contagem.

## Comandos de voz aceitos

| Categoria | Exemplos de frases em PT-BR | Ação executada |
| :--- | :--- | :--- |
| Identidade e apresentação | *"Quem é você?"*, *"O que significa SARA?"*, *"Quem te criou?"* | Responde com a apresentação oficial (*"Eu sou a SARA, sistema de automação residencial assistivo."*) ou origem no SmartLab. |
| Ajuda e capacidades | *"O que você é capaz de fazer?"*, *"Quais comandos você aceita?"*, *"Como você funciona?"* | Resume os dispositivos controlados, perguntas suportadas e funcionamento via internet + BLE/ESP-NOW. |
| Saudação, hora e data | *"Bom dia"*, *"Tudo bem?"*, *"Que horas são?"*, *"Que dia é hoje?"*, *"Obrigado"*, *"Tchau"* | Responde em português com horário/data local do aparelho ou resposta cordial. |
| Presença e status | *"Oi SARA"*, *"SARA, você está aí?"*, *"SARA, qual o status?"* | Responde por voz; na checagem de status consulta BLE de `buzzer`, `tomada` e `bocal`. |
| TV energia | *"SARA, ligue a TV"*, *"SARA, desliga a televisão"* | Envia `tv:power` apenas quando o estado na memória diverge do pedido. |
| Apps na TV | *"SARA, coloca no YouTube"*, *"Abrir Netflix"*, *"Abrir Prime"*, *"Tela inicial"* | Garante a TV ligada antes de enviar `tv:youtube`, `netflix`, `prime` ou `home`. |
| Busca no YouTube | *"SARA, pesquisar música relaxante no YouTube"* | Liga a TV se preciso, abre o YouTube se não estiver ativo e envia `tv:type:180:<termo>`. |
| Volume e canais | *"Aumentar volume 3"*, *"Abaixar o som"*, *"Mudo na TV"*, *"Próximo canal"*, *"Mudar HDMI"* | Garante TV ligada e envia `tv:vol_up`, `tv:vol_down`, `tv:mute`, `tv:ch_up`, `tv:ch_down` ou `tv:source`. |
| Buzzer | *"Tocar Evangelion no buzzer"*, *"Toca Rei Leão"*, *"Parar buzzer"* | Checa `buzzer:status`, interrompe faixa anterior se houver e envia `buzzer:play:<id>` ou `buzzer:stop`. |
| Impressora 3D | *"Iniciar impressão PLA"*, *"Iniciar PETG"*, *"Avançar etapa da impressora"*, *"Adicionar 30 segundos"*, *"Desligar impressora"* | Checa `status` real da tomada 3D e envia `start:...`, `next`, `add:<sec>`, `on` ou `off` conforme o estado atual. |
| Luz e Bocal | *"Acende a luz"*, *"Apagar lâmpada"*, *"Timer na luz de 5 minutos"* | Checa `status` do bocal e envia `on`, `off` ou `timer:<sec>`. |
| Frases compostas | *"SARA, ligue a TV e coloque no YouTube e acende a luz e toca Evangelion"* | Executa cada intenção na sequência e junta tudo em uma única resposta falada. |

## Seleção de voz TTS e estilos de fala

Para evitar a voz padrão mais comum do sistema quando houver alternativas instaladas em `pt-BR`, `SaraVoicePlugin` (`listVoices` e `setVoiceConfig`) e `SaraVoiceController` aplicam uma pontuação automática nas vozes disponíveis:

- No Android, o plugin prioriza variantes alternativas `pt-BR` (como vozes `pte`, `ptf`, `ptg`, `ptd` ou motores de outro fabricante como Samsung) e penaliza a voz padrão `afs-local` do Google.
- No navegador, o controlador prioriza vozes `pt-BR` naturais ou de outro provedor antes da voz padrão do Google.
- O painel **Voz da SARA** permite escolher manualmente entre as vozes detectadas no aparelho e selecionar um estilo de tom e velocidade (`SARA_VOICE_PROFILES`: `sara_warm` com `pitch=1.12, rate=1.06`, `sara_clear`, `sara_calm` ou `system`), salvando a preferência em `localStorage` (`smartlab_sara_voice_v1`).

## Exigência de internet, controle de eco e permissões

Em aparelhos Android API 23 ou superior, `SaraVoicePlugin.isOnline()` verifica `NET_CAPABILITY_INTERNET` e `NET_CAPABILITY_VALIDATED` em `ConnectivityManager` (em API 22 recorre a `getActiveNetworkInfo().isConnected()`). Caso a conexão caia durante a **Escuta contínua**, o loop em [app.js](resources/js/app.js) encerra a escuta e avisa por voz.

Para que a assistente não escute a própria resposta, `SaraVoiceController.speak()` sempre chama `stopListening()` antes de falar. No lado nativo, `speak()` só resolve a Promise quando `UtteranceProgressListener.onDone` ou `onError` dispara (com timeout máximo de `Math.max(4000, text.length * 140)` ms). Só então o loop aguarda `350` ms e volta a abrir o microfone.

No [AndroidManifest.xml](android/app/src/main/AndroidManifest.xml), além de `RECORD_AUDIO` e `ACCESS_NETWORK_STATE`, o bloco `<queries>` declara `android.speech.RecognitionService` e `android.intent.action.TTS_SERVICE` para visibilidade no Android 11+.

## Como estender e testar

Para adicionar músicas do buzzer ou novos comandos:
1. Inclua o ID e as palavras-chave sem acento em `SONG_MATCHERS` no topo de [saraEngine.js](resources/js/sara/saraEngine.js).
2. Adicione a regra correspondente em `parseSingleClause()` e o tratamento em `SaraEngine.executeIntent()`.
3. Atualize o bundle web e o APK na pasta `smartlab-app` (`npm run build:mobile`, `npx cap sync android` e `.\gradlew.bat assembleDebug --no-daemon` dentro de `android/`).

Como `saraEngine.js` não depende de DOM nem de APIs do navegador, a checagem de sintaxe e os testes de pré-condições rodam direto em Node injetando um `client` simulado e `delayFn: async () => {}`:

```powershell
node --check smartlab-app/resources/js/sara/saraEngine.js smartlab-app/resources/js/sara/saraVoice.js smartlab-app/resources/js/app.js
```

Entre as evoluções possíveis estão um fallback opcional para LLM externo apenas em frases fora das regras fixas (mantendo a validação de segurança na máquina de estados) e um detector local leve para a palavra `"SARA"` acionar o reconhecimento online sem reiniciar o `SpeechRecognizer` em ciclo.
