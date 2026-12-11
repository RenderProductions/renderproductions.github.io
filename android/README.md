# Render Productions Android app

A thin Android wrapper (a Trusted Web Activity) that opens https://renderproductions.github.io/ full screen in Chrome.
The app shows the live site, so site updates reach players without a new APK. A new APK is only needed to change
the app's name, icon or colours.

- Built by `.github/workflows/android-app.yml` on GitHub's servers whenever something in `android/` changes.
- With the Actions secrets `ANDROID_KEYSTORE_BASE64` and `ANDROID_KEYSTORE_PASSWORD` set, the build signs itself and
  commits `app/render-productions.apk` and `.well-known/assetlinks.json` back to the branch.
- To update the app: bump `versionCode` (and `versionName`) in `app/build.gradle` and push. Phones install the new
  APK over the old one, as long as it's signed with the same key.
- The signing key is NOT in this repo. Keep render-app.p12 and its password somewhere safe; losing it means phones
  can't update the app in place (they'd uninstall first).
- Full screen (no address bar) needs `/.well-known/assetlinks.json` live on main.
