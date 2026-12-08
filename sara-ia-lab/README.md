# S.A.R.A 2.0 — Laboratório de IA Própria (Desktop AppImage + Mobile PWA/APK)

Módulo de laboratório de IA conversacional da S.A.R.A, isolado para testes rápidos em Desktop e Mobile.

## Estrutura

- `packages/sara-ia-propria/` — Motor próprio de IA conversacional em PT-BR (zero APIs externas): corretor fuzzy (Levenshtein + fonética), classificador TF-IDF + Naive Bayes, extrator de entidades, memória multi-turno e respostas naturais.
- `apps/sara-desktop/` — App Desktop Linux (`v1.1.0`) com núcleo visual reativo ao áudio e 3 vozes neurais PT-BR (`Thalita`, `Francisca`, `Antônio`).
- `apps/sara-mobile/` — Versão Mobile **PWA instalável offline** + configuração Capacitor Android com script obrigatório de **APK versionado**.

---

## 1. Testar o Motor Próprio de IA

```bash
cd sara-ia-lab/packages/sara-ia-propria
npm test
```

## 2. Rodar a Versão Mobile no Celular Agora (Zero instalação)

```bash
cd sara-ia-lab/apps/sara-mobile
npm run dev
```

Abra o endereço `http://<IP-DO-PC>:5180` no Chrome do celular (na mesma rede Wi-Fi) e toque em **"Adicionar à tela inicial"** para instalar como aplicativo PWA offline com microfone PT-BR.

### Gerar APK Android Versionado (Capacitor)

```bash
cd sara-ia-lab/apps/sara-mobile
npm install
npm run apk:patch   # incrementa SemVer + versionCode e gera releases/apk/SARA-Mobile-vX.Y.Z-bNNN-DATA.apk
```

## 3. Gerar o AppImage Linux (Desktop v1.1.0)

```bash
cd sara-ia-lab/apps/sara-desktop
npm install
npm run build:appimage
```
