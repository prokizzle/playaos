# Demo Video Automation Pipeline

This plan adds an automated baseline pipeline for feature demo videos with captions.

## Tool decisions

- **Recording:** Playwright browser video capture (already in repo, low setup)
- **Voiceover (next phase):** provider pluggable; start with script-first captions, then add TTS
- **Captioning:** deterministic SRT from narration script
- **Compositing:** ffmpeg subtitle burn-in for portable playback

## Included flows

- `google-oauth-integrations`
- `pay-dues-wizard`
- `application-flow`
- `admin-dashboard`

Each flow includes route checkpoints and narration copy in `scripts/demo-videos/flows.ts`.

## Pipeline stages

1. `pnpm demo:videos:assets`
   - Generates narration text files and SRT captions in `artifacts/demo-videos/assets`
2. `pnpm demo:videos:record`
   - Records browser walkthrough videos with Playwright into `artifacts/demo-videos/recordings`
3. `pnpm demo:videos:voiceover`
   - Generates MP3 narration per flow via ElevenLabs into `artifacts/demo-videos/assets`
4. `pnpm demo:videos:compose`
   - Burns captions into MP4 outputs via ffmpeg into `artifacts/demo-videos/composites`

Or run all stages:

```bash
pnpm demo:videos
```

Run a single flow:

```bash
pnpm demo:videos -- --flow=google-oauth-integrations
```

## Prerequisites

- Application running at `PLAYWRIGHT_BASE_URL` (defaults to `http://localhost:3000`)
- For Google OAuth demos, use a `wafflecamp.com` host so consent screens and redirect URLs are valid.
- `ffmpeg` installed and available on PATH
- `ELEVENLABS_API_KEY` present in environment (optional if you only want silent captioned videos)
- Auth state files generated where needed:
  - `e2e/.auth/admin.json`
  - `e2e/.auth/member.json`
  - `e2e/.auth/applicant.json`

If auth state files do not exist, recording still runs but pages may redirect to login.

## Domain-safe demo run

```bash
source ~/.envrc
PLAYWRIGHT_BASE_URL=https://wafflecamp.com pnpm demo:videos --flow=google-oauth-integrations
```

The recorder now fails fast if it detects a Next/Turbopack error overlay so broken builds do not generate unusable demo footage.
It also fails fast if the flow is unauthenticated (for example, stuck on login page).

## Capture auth state for wafflecamp.com

```bash
source ~/.envrc
PLAYWRIGHT_BASE_URL=https://wafflecamp.com pnpm demo:videos:capture-auth
DEMO_STORAGE_STATE=artifacts/demo-videos/auth/wafflecamp-auth.json PLAYWRIGHT_BASE_URL=https://wafflecamp.com pnpm demo:videos --flow=google-oauth-integrations
```

## Next steps

- Add fallback TTS providers (Google TTS / OpenAI) if ElevenLabs is unavailable
- Move flow steps from route checkpoints to richer scripted interactions
- Add optional publishing step (YouTube upload or docs embedding manifest)
