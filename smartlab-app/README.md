# SmartLab App (Laravel + Vite + Capacitor Android APK)

Aplicativo unificado para controlar os módulos do SmartLab (**TV & Buzzer**, **Tomada 3D**, **Bocal Lâmpada** e **ESP-NOW / MAC**) com troca em tempo real entre **BLE** e **Wi-Fi HTTP local**.

## Estrutura do projeto

- `app/Http/Controllers/SmartLabController.php`, `routes/web.php` e `resources/views/smartlab.blade.php`: integração Laravel 11 para servir o painel web.
- `index.html`, `vite.config.js` e `capacitor.config.json`: build estático em `dist/` para empacotar no Capacitor Android.
- `resources/js/transports/bleTransport.js`: transporte BLE usando `@capacitor-community/bluetooth-le` no Android e fallback para Web Bluetooth no navegador.
- `resources/js/transports/wifiTransport.js`: transporte HTTP para os endpoints locais dos ESPs.
- `resources/js/transports/smartlabClient.js`: fachada única que alterna entre BLE e Wi-Fi e usa ESP-NOW (`mesh:send:<MAC>:<cmd>`) como ponte quando apenas um nó está pareado via BLE.
- `resources/js/sara/saraVoice.js`, `resources/js/sara/saraEngine.js` e `android/app/src/main/java/br/smartlab/control/SaraVoicePlugin.java`: assistente de voz **SARA** com reconhecimento online (`pt-BR`), resposta falada (`TextToSpeech`), controle exclusivo por BLE e máquina de estados.

## Documentação da IA SARA

Consulte [SARA_IA_DOCS.md](SARA_IA_DOCS.md) para a documentação técnica completa da arquitetura, pipeline NLU, pré-condições por dispositivo, catálogo de comandos de voz e guia de extensão/testes da SARA.

## Como gerar o APK Android

Pré-requisitos na máquina de build: Node.js 18+, JDK 17 e Android SDK (Android Studio).

1. Instale as dependências JavaScript e do Capacitor:
   ```bash
   cd smartlab-app
   npm install
   ```
2. Gere o bundle estático e crie o projeto Android:
   ```bash
   npm run build:mobile
   npx cap add android
   ```
3. Copie as permissões de BLE e HTTP local de `android-manifest-ble-snippet.xml` para `android/app/src/main/AndroidManifest.xml` (e adicione `android:usesCleartextTraffic="true"` na tag `<application>`).
4. Sincronize os assets e gere o APK de debug:
   ```bash
   npm run apk:debug
   ```
   O arquivo final será gerado em `android/app/build/outputs/apk/debug/app-debug.apk`.

## Como usar em Laravel (web)

Copie ou monte este diretório dentro de um projeto Laravel 11 com Vite (`laravel-vite-plugin`) configurado para compilar `resources/css/app.css` e `resources/js/app.js`, ou acesse a rota `/` servida pelo `SmartLabController`.

## Utilitário ESP-NOW e leitura de MAC

Para descobrir o MAC Address de qualquer placa ESP32 ou ESP32-C3 e testar pacotes ESP-NOW diretamente pela Serial (`115200` baud):

- ESP32 padrão: `pio run -e espnow_mac -t upload`
- ESP32-C3 Super Mini: `pio run -e espnow_mac_c3 -t upload`

Comandos na Serial: `m` (exibe MAC local), `d` (busca peers por broadcast), `p` (lista MACs descobertos), `c <1-13>` (troca o canal Wi-Fi do ESP-NOW) e `s AA:BB:CC:DD:EE:FF <cmd>` (envia comando para um peer).

## Operação sem internet (controle manual BLE e Wi-Fi)

Cada ESP inicializa o GATT BLE antes do Wi-Fi (`SmartLab-TV`, `SmartLab-Tomada` e `SmartLab-Bocal`). Assim, o controle manual pelos botões do aplicativo funciona sem roteador e sem internet, seja por Bluetooth direto ou encaminhando comandos via ESP-NOW (`mesh:send:<MAC>:<cmd>`) na aba ESP-NOW.

Quando o roteador configurado não responde em 8s, cada placa sobe seu próprio Access Point no canal 1 (`Philips-TV-Remote`, `Tomada-Inteligente` ou `Bocal-Lampada`), com acesso direto em `http://192.168.4.1` e descoberta ESP-NOW ativa entre elas. No aplicativo, o botão **Usar IP AP offline (192.168.4.1)** preenche esses endereços na hora, sem depender de CDNs ou serviços remotos.
