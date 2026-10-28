# Play Store Phone Screenshots

Drop 1080×1920 PNG files here before running `fastlane android upload_screenshots`.

## How to capture

1. Open `screenshots/play-store/index.html` in Chrome
2. Click a tile to open focus mode
3. Use Chrome DevTools device emulation or OS screenshot to capture at 1080×1920
4. Save as: `01.png`, `02.png`, … `07.png` (Play Store shows them in sort order)

## Shot order

| File    | Shot                               |
|---------|------------------------------------|
| 01.png  | Welcome home, burner (chartreuse)  |
| 02.png  | Every task. One syrupy feed.       |
| 03.png  | Find your camp family (pink)       |
| 04.png  | Plan the syrupy chaos              |
| 05.png  | Camp HQ, pocket-sized (amber)      |
| 06.png  | Find the party at 5 AM (dark)      |
| 07.png  | WAFFLES & HOUSE wordmark closer    |

## Upload

```bash
SUPPLY_JSON_KEY_PATH=fastlane/google-play-key.json \
  fastlane android upload_screenshots
```
