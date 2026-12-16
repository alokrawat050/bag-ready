# How the reminder works

## Render version

1. `.github/workflows/remind.yml` runs every 15 minutes and calls `POST /api/cron/tick` with the `CRON_SECRET`. This also wakes the free Render service if it is asleep.
2. The server checks the time in the saved time zone (Asia/Tokyo). It sends a reminder when the time is at or after the reminder time (default 19:45), within 3 hours of it, and none was sent yet today.
3. It reads tomorrow's day from the saved month and sends a web push notification to every device that turned notifications on:
   > Tomorrow (Thu 17): pack a SPOON 🥄
   > Tofu simmered with vegetables
   > 明日（12月17日・木）はスプーンを持たせてください — 五目豆腐
4. No lunch tomorrow (Sunday, holidays): nothing is sent. An event day says there's nothing to pack. Next month not uploaded yet: it asks you to upload the photo.

**After a server restart** (no database): the server forgets your time and phones until a phone opens the app, which restores them. Keep the app opened now and then, or add a database (`DATABASE_URL`).

**Change the time:** in the app, Reminders → Time → Save. **Turn it off:** untick On → Save, or turn off notifications on one device.
**Test it:** Reminders → Send a test now.

GitHub pauses scheduled workflows in a repository with no activity for 60 days. If reminders stop, open Actions → Reminder tick → Enable workflow, or push any commit.

## Claude artifact version

A Claude Code scheduled task, "Bag Ready reminder", runs every evening at 19:43 JST in a fresh session, reads the artifact's `menus/YYYY-MM` document and sends a push notification through the Claude app. Change its time or turn it off at claude.ai/code under scheduled tasks, or ask Claude.
