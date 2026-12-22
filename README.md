# Pocket savings

A free personal finance app for your phone, made for Malaysians. Tell it what you earn, and it shows
you how to split your money between bills, daily spending, zakat, an emergency fund and your goals,
then reminds you on payday and tracks how you're doing. Everything stays on your phone.

## What it does

- **Budget.** Enter your income (salary plus any side income) and get a suggested monthly budget:
  fixed bills, groceries, food, petrol, transport, family, sedekah and more, with at least 20% kept
  for zakat and savings. Accept it or change any amount. Each category then shows what's left this
  month, and how much a day you can spend until the end of the month.
- **Money in & out.** Log spending and income in a few taps. Fixed bills (electricity, water, phone,
  Wi-Fi, rent, loans, takaful) get due-date reminders and show as paid or still to pay. Side income
  can be logged whenever it comes in.
- **Pay month.** Counts your month from payday to the day before the next payday, and moves payday to
  the Friday before when it falls on a weekend.
- **Plans and goals.** Save for an emergency fund, haji, umrah, a car, a house, a wedding or retirement.
  It works out how much to put aside each month to reach each target date, shows a timeline (Gantt)
  chart, and warns you when a plan falls behind.
- **Where to keep your savings.** Suggests 5 Shariah-compliant places: an Islamic digital bank, an
  Islamic money market fund (Versa Cash-i, or Moomoo Cash Plus's Islamic funds), Tabung Haji, EPF
  Simpanan Shariah and Wahed. For each, it shows the latest returns and when to put money in (for
  example, Tabung Haji before the 1st of the month).
- **Payday plan and reminders.** On payday it reminds you to move money to each pot. Tap "Saved it"
  and the plan's progress goes up.
- **Zakat calculator.** Covers income, savings, gold, EPF, shares, business and fitrah, following Zakat
  MAINPP (Pulau Pinang) rules and the 2026 nisab. It can remind you to pay monthly.
- **Dashboard.** Income, spending and savings for the last 6 months, where your savings are, plan
  status and spending by category.
- **Private.** Profiles with a PIN, or guest mode. No account, no sign-up: data is stored only on the
  phone and never sent anywhere. Backup and restore let you move to a new phone.
- **Android app and web app.** The Android app sends reminder notifications and updates itself. The
  web app works on any phone (including iPhone) from the browser.

## Install

**Android app (APK):** open the latest release on this repo's *Releases* page on your phone, download `PocketSavings-….apk`, open it and allow *Install unknown apps*. After that the app updates itself; your data is kept.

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
