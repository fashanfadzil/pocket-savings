# Pocket savings

A personal finance app for your phone: savings plans with a timeline (Gantt) chart, spending tracker, bill and saving reminders, and a zakat calculator (pendapatan, simpanan, emas, KWSP, saham, perniagaan, fitrah).

- **Profiles with PIN, or guest mode.** Everything is stored on the phone only. Nothing is sent anywhere.
- **Backup & restore** from the profile menu, to move to a new phone.
- **Android app** sends reminder notifications the day before and on the day (9 am).

## Install

**Android app (APK):** open the latest release on this repo's *Releases* page on your phone, download `PocketSavings-….apk`, open it and allow *Install unknown apps*. Install newer versions the same way; your data is kept.

**Web app (Android or iPhone):** open the GitHub Pages link in Chrome (Android) or Safari (iPhone), then *Add to Home screen*. It works offline.

## Zakat figures

Calculations follow Zakat MAINPP (Pulau Pinang): nisab RM 33,890 for 2026, 2.5%, income deductions (self RM 9,000, each wife RM 3,000, each child RM 1,000, parents, EPF %, Tabung Haji, Moccis and Bank Persatuan shares), 250 g 'uruf for worn gold, fitrah RM 10 / 15 / 25 by rice type. All figures are editable under *Zakat settings*: update the nisab each year from zakat.mainpp.gov.my.

## Develop

The app is plain HTML/CSS/JS in `www/`. Run `npm run serve` and open http://localhost:8080.
The Android build is made by `.github/workflows/android.yml` with Capacitor; the web app is published by `.github/workflows/pages.yml`.

## Updates

From version 1.0.8 the Android app updates its screens by itself: on launch it reads
`update.json` from this repo's GitHub Pages site and, if the screens changed, downloads
`update.zip` and switches to it the next time the app opens (Menu → Check for updates does it
on demand). If a new version fails to start, the app rolls back to the last one that worked.
Data stays on the phone. A new APK is only needed when the native part changes; to force that,
raise `MIN_NATIVE` in `.github/workflows/pages.yml` to the new APK's number.
