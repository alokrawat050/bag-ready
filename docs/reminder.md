# Nightly reminder

A Claude Code scheduled task, "Bag Ready reminder".

- **Schedule:** `CRON_TZ=Asia/Tokyo 43 19 * * *` (every evening, 19:43 JST)
- **Runs as:** a fresh session each time, push notification on, email off
- **Reads:** the app's `menus/YYYY-MM` document for tomorrow's date
- **Sends:** a bilingual "pack a spoon / fork" message. Quiet on days with no lunch. Asks you to upload the photo when next month's menu isn't saved yet.

Manage it at claude.ai/code under scheduled tasks.
