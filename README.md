# Bag Ready · 持ち物チェック

Bilingual (English / 日本語) helper for nursery parents: shows the monthly lunch menu (給食献立) and sends a reminder each evening on what to pack, like a spoon or fork 🥄🍴. Upload a photo of the printed menu and it's read and translated automatically.

## Features

- **Next lunch at a glance**: a big spoon / fork card for the next lunch day and for today.
- **Full month menu** in English, Japanese or both: staple, main dish, side, soup, drink, snack, plus the nursery's notes, nutrition and newsletter.
- **Change any day**: switch spoon / fork / both / no lunch. Your choices are saved and used by the reminder.
- **Add next month from a photo**: upload the printed 予定献立表. Claude reads it, translates every dish and suggests a utensil for each day, learning from your earlier choices. Review, then save.
- **Installable app (PWA)** with a nightly push reminder at the time you choose, in both languages:
  > Tomorrow (Thu 17 Dec): pack a SPOON 🥄 — Tofu simmered with vegetables
  > 明日（12月17日・木）はスプーンを持たせてください — 五目豆腐

## How spoon or fork is chosen

| Spoon 🥄 | Fork 🍴 |
|---|---|
| Curry, rice bowls (丼), mapo tofu, mixed rice, soft tofu dishes, stews | Noodles, pasta, ramen, udon, yakisoba, meatballs, fried or grilled meat and fish, nuggets, bread-roll meals |

"Both" when a day has one of each.

## Layout

```
server.js                    Node server: API, storage, photo reading, web push, reminder timing
public/index.html            The app (also runs as a Claude artifact)
public/sw.js                 Service worker: offline use and notifications
public/manifest.webmanifest  PWA manifest (install to Home Screen)
public/icons/                App icons
data/2026-12.json            December 2026 menu, loaded into storage on first start
render.yaml                  Render Blueprint: web service (no database)
.github/workflows/remind.yml Calls the app every 15 minutes so the reminder goes out on time
docs/reminder.md             How the reminder works
```

## Deploy on Render

1. In Render: **New → Blueprint**, pick this repo, apply. It creates the `bag-ready` web service (free plan, no database).
2. Render asks for `APP_PASSCODE`: any passcode for your family. The app asks for it once per device.
   - Optional: add `ANTHROPIC_API_KEY` (a Claude API key from console.anthropic.com) under **Environment** to turn on photo upload in the app. Without it, new months are added as `data/YYYY-MM.json` in this repo.
3. After the deploy, open the service's **Environment** tab and copy the generated `CRON_SECRET`.
4. In GitHub: **Settings → Secrets and variables → Actions → New repository secret**, add:
   - `APP_URL`: the Render URL, e.g. `https://bag-ready.onrender.com`
   - `CRON_SECRET`: the value from step 3
5. Open the app on your phone, enter the passcode, then **Get notifications on this device**. On iPhone or iPad, first use Share → **Add to Home Screen** and open it from there (iOS 16.4 or later).

### Without a database

The server keeps menus, the reminder time and the list of phones in a local file. Render wipes it whenever the service restarts or redeploys. To cope with that:

- Each phone keeps its own copy and sends back what the server lost (uploaded months, your reminder time, its notification registration) every time the app is opened.
- Notification keys are derived from `CRON_SECRET`, so phones stay registered across restarts.
- Months in `data/*.json` are always loaded on start. Commit a month there to make it permanent.

After a restart, the next reminder goes out once any phone has opened the app. Until then the server only knows the months in `data/` and the default time (`REMIND_AT`, 19:45). To make everything permanent, set `DATABASE_URL` to any Postgres database; the server uses it automatically.

## Changing the reminder time

In the app: **Reminders → Time**, pick a time, **Save**. The time zone is Asia/Tokyo. The scheduler checks every 15 minutes, so the notification arrives within about 15 minutes after the set time (GitHub can delay scheduled runs at busy times). Details: `docs/reminder.md`.

## Running locally

```
npm install
APP_PASSCODE=test CRON_SECRET=test ANTHROPIC_API_KEY=... npm start
# open http://localhost:3000
```

## Claude artifact version

The same page also runs as a Claude artifact. There it uses artifact capabilities instead of the server: `db` stores one document per month at `menus/YYYY-MM`, and `sample` with images reads the uploaded photo. A Claude Code scheduled task sends the nightly reminder.

## Month data format

```json
{
  "ym": "2026-12",
  "days": [
    { "d": 17, "staple": {"ja": "ご飯", "en": "Rice"},
      "main": {"ja": "五目豆腐", "en": "Tofu simmered with vegetables"},
      "side": {...}, "soup": {...}, "drink": {...}, "snack": {...},
      "utensil": "spoon" },
    { "d": 5, "event": {"ja": "♪クリスマス発表会♪", "en": "Christmas recital"}, "utensil": "none" }
  ],
  "notes": [{"ja": "...", "en": "..."}],
  "nutrition": {"kcal": "537", "protein": "21.5", "fat": "18.2", "salt": "1.9"},
  "letter": {"ja": "...", "en": "..."}
}
```

`utensil` is one of `spoon`, `fork`, `both`, `none`.
