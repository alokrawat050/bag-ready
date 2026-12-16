# Bag Ready · 持ち物チェック

Bilingual (English / 日本語) helper for nursery parents: shows the monthly lunch menu (給食献立) and sends a reminder each evening on what to pack, like a spoon or fork 🥄🍴. Upload a photo of the printed menu and it's read and translated automatically.

## Features

- **Next lunch at a glance**: a big spoon / fork card for the next lunch day and for today.
- **Full month menu** in English, Japanese or both: staple, main dish, side, soup, drink, snack, plus the nursery's notes, nutrition and newsletter.
- **Change any day**: switch spoon / fork / both / no lunch. Your choices are saved and used by the reminder.
- **Add next month from a photo**: upload the printed 予定献立表. Claude reads it, translates every dish and suggests a utensil for each day, learning from your earlier choices. Review, then save.
- **Nightly reminder** (19:43 JST) as a push notification, in both languages:
  > Tomorrow (Thu 17 Dec): pack a SPOON 🥄 — Tofu simmered with vegetables
  > 明日（12月17日・木）はスプーンを持たせてください — 五目豆腐

## How spoon or fork is chosen

| Spoon 🥄 | Fork 🍴 |
|---|---|
| Curry, rice bowls (丼), mapo tofu, mixed rice, soft tofu dishes, stews | Noodles, pasta, ramen, udon, yakisoba, meatballs, fried or grilled meat and fish, nuggets, bread-roll meals |

"Both" when a day has one of each.

## Layout

```
index.html          The app: one self-contained page (HTML, CSS, JS)
data/2026-12.json   December 2026 menu, the format each month is saved in
docs/reminder.md    The nightly reminder's schedule and instructions
render.yaml         Render Blueprint (static site)
```

## How it runs

The page is hosted as a Claude artifact. It uses two artifact capabilities:

- `db`: stores one document per month at `menus/YYYY-MM` (format: `data/2026-12.json`).
- `sample` with images: sends the uploaded menu photo to Claude to read and translate.

Without them (for example opened as a plain file) it still shows the built-in December menu, and keeps changes in the browser only.

## Deploy on Render

`render.yaml` is a Render Blueprint for a static site (no build step). In Render: **New → Blueprint**, pick this repo, apply.

The Render copy shows the built-in December menu with all views and the language switch, and keeps your spoon or fork changes in the browser. Photo upload, shared saving and the nightly reminder need the Claude-hosted app, since they use Claude's artifact storage and image reading.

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
