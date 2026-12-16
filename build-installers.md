# FineCast Studio installers

The GitHub Actions workflow at `.github/workflows/build-installers.yml` builds:
- Windows Electron NSIS installer (`FineCast-Studios-Windows-Setup.exe`).
- Android installable DEBUG/TEST APK (`FineCast-Studios-Android-TEST.apk`).

Run it from GitHub Actions → Build FineCast Studios Installers (Android APK & Windows EXE) → Run workflow. Supply the live HTTPS URL.

The Windows build embeds that URL in `electron/app-config.json`. The Android build configures Capacitor to load the same hosted URL. Both are wrappers around the hosted application; keep the server/backend deployed separately.

The Android artifact is for testing. For production distribution and future in-place app updates, configure a private release keystore and GitHub Secrets; never commit keystore files or passwords.
