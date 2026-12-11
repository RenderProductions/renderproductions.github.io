# Render Productions Android app

A thin Android wrapper (a Trusted Web Activity) that opens https://renderproductions.github.io/ full screen in Chrome.
The app shows the live site, so site updates reach players without a new APK. A new APK is only needed to change
the app's name, icon or colours.

- Built by `.github/workflows/android-app.yml` on GitHub's servers whenever something in `android/` changes.
  The unsigned APK lands on the `android-build` branch; it's then signed with the app's key and published at `/app/`.
- To update: bump `versionCode` (and `versionName`) in `app/build.gradle`, push, sign the new build with the
  same key, and replace `app/render-productions.apk`. Phones install it over the old one.
- The signing key is NOT in this repo. Losing it means phones can't update the app in place (they'd uninstall first).
- Full screen (no address bar) needs `/.well-known/assetlinks.json` on the live site, with the key's SHA-256.
