## 2026-12-31 — Patched dependency versions for open advisories

- `vite`, `axios`, `node-forge`, `parse5`, `domutils`, `es-toolkit`, `ws`, `js-yaml`, `hono`, `sanitize-html`, `semver`, `glob`, `minimatch`, `@isaacs/nonrecursive-glob-match` and `ua-parser-js` move to patched versions, mostly through `pnpm.overrides` floors. This clears both critical advisories and all but one high.
- Two remain, both in developer tools: `zod` 3 under Expo's `expo-mcp` (needs a release that supports zod 4) and `@tinyhttp/send` under `@vercel/toolbar`. The API and packages already use patched `zod` 4.
