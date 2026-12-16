# FineCast Studio — kuweka source GitHub na kutengeneza APK/EXE

## Kilichomo
- `src/`, `public/`, `server.ts`, `package.json`: source code ya web app na backend.
- `electron/` na `electron-builder.json`: msingi wa Windows desktop installer.
- `capacitor.config.json` na `packaging/`: msingi wa Android app.
- `.github/workflows/build-installers.yml`: GitHub Actions workflow ya kutengeneza Windows EXE na Android test APK.

## Muhimu kabla ya build
1. Hakikisha FineCast Studio ina live HTTPS URL inayofanya kazi. Workflow itauliza URL hiyo.
2. Kagua `.env.example` na uweke secrets halisi kwenye GitHub Actions Secrets au hosting yako; usiweke `.env` yenye passwords, Facebook App Secret, Firebase Admin private key, au API keys ndani ya GitHub.
3. Firebase client config inaweza kuwa sehemu ya app ya browser, lakini usichanganye na Firebase Admin private key.

## Kuweka GitHub kwa GitHub Desktop
1. Extract ZIP hii. Fungua folder `source`.
2. Fungua folder ya repository `finecast-studio` uliyo-clone kutoka GitHub.
3. Nakili vitu VYOTE vilivyo ndani ya `source` kwenda ndani ya folder ya repository. Usinakili folder `source` yenyewe kama nested folder.
4. Hakikisha `.github` folder imenakiliwa. Windows inaweza kuficha dot-folders; tumia View → Show → Hidden items.
5. Fungua GitHub Desktop. Utaona mafaili mapya; andika summary `Add FineCast Studio source and installer workflows`, kisha Commit to main na Push origin.

## Kutengeneza installers
1. GitHub repository → Actions.
2. Chagua `Build FineCast Studios Installers (Android APK & Windows EXE)`.
3. Bonyeza Run workflow na weka live HTTPS URL ya FineCast Studio.
4. Subiri jobs zote zikamilike. Fungua run iliyofanikiwa, sehemu ya Artifacts.
5. Pakua `FineCast-Studios-Windows-Setup-EXE` na `FineCast-Studios-Android-TEST-APK`.

## Tofauti ya APK ya majaribio na ya release
Workflow hii hutoa Android DEBUG/TEST APK iliyosainiwa kwa debug key ili iwe rahisi kujaribu. Kwa kusambaza rasmi na kusasisha app kwa matoleo yajayo, tengeneza na uhifadhi Android release keystore yako kwa usalama, kisha usanidi GitHub Secrets na release signing. Usitumie debug APK kama toleo la mwisho la kibiashara.

## Mipaka ya desktop package
Windows EXE hii ni Electron wrapper inayofungua FineCast Studio kutoka live HTTPS URL; haihamishi moja kwa moja backend ya server/FFmpeg ya hosting kuwa programu ya ndani ya Windows. Backend inapaswa kuendelea kufanya kazi kwenye server yako. Android APK pia inafungua live app kupitia Capacitor WebView; camera/microphone na screen capture lazima zijaribiwe kwenye simu halisi.
