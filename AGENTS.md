# Regras Operacionais do Projeto SmartLab / S.A.R.A 2.0

Estas regras valem para todas as novas alterações e entregas neste repositório:

1. **Versionamento obrigatório em branches novas**:
   - Nunca commitar novas versões ou funcionalidades diretamente na `main`.
   - Sempre criar uma branch dedicada (`feat/<escopo>` ou `release/vX.Y.Z`) a partir da base atualizada e enviar a branch para `origin` (`git push -u origin <branch>`).
   - Preservar a `main` sincronizada com `origin/main` até o usuário solicitar ou aprovar a mesclagem final.

2. **Versionamento obrigatório de APK (`smartlab-v2` e `sara-ia-lab`)**:
   - Antes de gerar qualquer APK, incrementar `version` em `smartlab-v2/apps/web/package.json` e `versionCode` / `versionName` em `smartlab-v2/apps/web/android/app/build.gradle`.
   - Sempre usar `npm run apk:debug` dentro de `smartlab-v2/` para gerar `SmartLab-v<versao>-Central.apk` sem sobrescrever versões anteriores.
   - Registrar todo novo APK em `smartlab-v2/docs/planilhas/releases_apk.csv`.

3. **Sincronização obrigatória nas tabelas do Notion (`Projeto S.A.R.A 2.0`)**:
   - Página raiz: `https://app.notion.com/p/42ec70b498f5816bb8e4f36a5a9be240`
   - Toda nova versão de código, decisão técnica ou mudança de estado de entrega deve ser salva nas 3 tabelas equivalentes do Notion:
     - **Documentos & Decisões — S.A.R.A 2.0** (`collection://42ec70b4-98f5-815b-a61d-000b1afb99df`)
     - **Releases de APK — S.A.R.A 2.0** (`collection://42ec70b4-98f5-818d-8631-000b6f17964c`)
     - **Tarefas — S.A.R.A 2.0** (`collection://42ec70b4-98f5-81ff-b4fa-000b90faef4b`)
