**App Store audit — Givebutter WebView security (optional)**

The pay-dues WebView uses `originWhitelist={['https://*']}`, which allows any HTTPS origin. For security and review clarity, consider restricting to the known Givebutter/admin origins only.

**Location:** `components/givebutter-webview.tsx`

**Tasks**
- [ ] Identify exact origin(s) used by Givebutter checkout and admin (e.g. `https://preview.wafflecamp.com`, Givebutter domain).
- [ ] Set `originWhitelist` to those origins instead of `['https://*']`.
- [ ] Test pay-dues flow (WebView + "Open in Browser") still works.

**Audit:** `docs/app-store-audit.md` — "Additional implementation notes"
