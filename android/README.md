# MERAGLYM for Android (Trusted Web Activity)

This folder is the Android app published on Google Play as `com.meraglym.app`.
It is a Trusted Web Activity: a thin Android shell, generated with
[Bubblewrap](https://github.com/GoogleChromeLabs/bubblewrap), that opens
https://meraglym.gorgona-one.com full screen. All features come from the site,
so there is no app code to keep in step with it.

The site must serve:

- `/manifest.webmanifest` (from `src/app/manifest.ts`)
- `/.well-known/assetlinks.json` (`public/.well-known/assetlinks.json`), listing the
  SHA-256 of the upload key **and** of the Google Play app signing key
  (Play Console → Test and release → App integrity). Without the right fingerprint
  the app still opens, but with a browser address bar on top.
- `/privacy` (privacy policy linked from the Play listing)

## Build

Needs JDK 17 and the Android SDK (platform 36, build-tools 35).

```sh
cd android
./gradlew bundleRelease assembleRelease      # unsigned outputs in app/build/outputs
```

Sign the bundle with the upload key (kept outside the repository, never commit it):

```sh
jarsigner -keystore meraglym-upload.jks -sigalg SHA256withRSA -digestalg SHA-256 \
  app/build/outputs/bundle/release/app-release.aab upload
```

For a directly installable APK: `zipalign -p 4` the unsigned APK, then `apksigner sign`
with the same key.

## New version

Raise `appVersionCode` (and `appVersionName`) in `twa-manifest.json` and
`versionCode`/`versionName` in `app/build.gradle`, build, sign, and upload the `.aab`
in Play Console. Changes to the website reach the app without a new version.
