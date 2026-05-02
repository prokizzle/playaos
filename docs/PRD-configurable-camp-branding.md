# PRD: Configurable Camp Branding

> **Superseded (2026-05-02):** This PRD predates PlayaOS's two foundational decisions: (1) multi-tenancy is per-org row + subdomain (one DB, many camps — see CLAUDE.md "Org Context"), not "one camp per deployment"; (2) Storyblok and Sanity are both rejected — PlayaOS owns content via the block-canvas (PLA-436) and inline literals. Treat this document as historical context for the waffles-admin port; do not implement its plan.

**Status:** Superseded  
**Created:** 2025-02-25  
**Updated:** 2025-02-25 (Sanity + Vercel toolbar option)  
**Context:** This admin app was originally built for Waffles & House. We want it configurable so it can be customized for different camps (e.g., BRC Pickleball Club) via **Storyblok**, **Sanity (with Vercel toolbar)**, and/or **local config**, without forking the codebase.

---

## 1. Problem Statement

The app is tightly coupled to “Waffles & House” and `wafflecamp.com` / `waffles.camp`:

- **Display name** appears in layout, meta, emails, and Storyblok fallbacks.
- **URLs** (app, site, Givebutter, Calendly, Instagram, etc.) are hardcoded or env-only.
- **Email** from/reply-to, subjects, and footers reference Waffles & House.
- **Supabase auth templates** (recovery, magic link, invite, etc.) say “Waffles.”
- **Themes** (e.g. `waffles-light`) and **contracts** (login redirect allowlist, cookie domain) assume a single camp/domain.

Deploying the same app for another camp (e.g., BRC Pickleball Club) would require a large, error-prone find-and-replace and separate env per deployment, with no single source of truth for “camp identity.”

---

## 2. Goals

1. **Single source of truth** for camp name and core branding (with clear override order: Storyblok → local config → code defaults).
2. **Support two configuration modes:**
   - **Storyblok:** Camp name and copy editable in CMS where Storyblok is already used (login, landing, apply, email content).
   - **Local config:** Env vars + a local config module so a deployment can be branded without a Storyblok space (e.g. open-source or simple deployments).
3. **No hardcoded camp name:** Waffles & House (and any single-camp branding) is stripped from code and migrations; defaults are generic ("Camp") or come from env/config only.
4. **Documented:** All branding touchpoints and where they are configured (Storyblok vs local vs env) are clear for future camps.

---

## 3. Non-Goals (Out of Scope for This PRD)

- Multi-tenant SaaS (one DB, many camps). This PRD assumes **one camp per deployment** (one Supabase project, one Storyblok space, one domain).
- Changing app functionality (features, roles, workflows). Only **branding and copy** are in scope.
- Rebranding third-party services (e.g. Givebutter campaign URLs) beyond passing configured names/URLs into links and copy.
- Custom domains per camp as a product feature (domains remain env/deployment concern).

---

## 4. User Stories

| Who | Wants | So that |
|-----|--------|----------|
| Camp operator | To set our camp name and tagline in one place (Storyblok or config) | All member-facing and admin-facing copy shows our camp, not “Waffles & House” |
| Developer | To deploy the same codebase for Camp B with a different name and URLs | We don’t fork the repo; we set env + optional local config |
| Content editor | To change camp name and key copy in Storyblok | Marketing and emails stay consistent without code deploys |
| Member | To see our camp name in emails, dashboard, and login | The experience feels like our camp, not a generic template |

---

## 5. Configuration Model

### 5.1 “Camp branding” – what we configure

| Concept | Description | Example (W&H) | Example (BRC Pickleball) |
|--------|-------------|----------------|---------------------------|
| **Camp display name** | Full name used in UI and emails | Waffles & House | BRC Pickleball Club |
| **Short name / slug** | Used in subject lines, filenames, Resend template prefix | Waffles | BRC Pickleball |
| **Tagline / description** | Meta description, landing subtitle | Participatory camp… | … |
| **App URL** | Member/admin app base URL | https://app.wafflecamp.com | https://app.pickleballclub.example |
| **Site / marketing URL** | Public site (footer, links) | https://wafflecamp.com | https://pickleballclub.example |
| **Contact email** | info@, reply-to | info@wafflecamp.com | info@… |
| **No-reply / from email** | Transactional from | noreply@wafflecamp.com | noreply@… |
| **Theme ID** | DaisyUI theme (optional) | waffles-light | default / pickleball |
| **Social / external links** | Instagram, Givebutter, Calendly, Camp List, etc. | Per camp_settings or config |

### 5.2 Override order (source of truth)

1. **CMS** (when available):  
   **Storyblok** (current): Pages/content in Storyblok (login, landing, apply steps, apply status, email base/templates) use CMS content; fields like `brand_title`, `title`, `logoText`, `footerText`, etc.  
   **Sanity** (alternative): Same content modeled as Sanity document types; fetched via GROQ. With [Vercel toolbar Visual Editing](https://www.sanity.io/docs/visual-editing/vercel-visual-editing), content editors click elements on preview deployments to open the corresponding field in Sanity Studio—no iframe, native Vercel UX.  
   - In both cases, ensure **defaults** in code use **local config** (or env) instead of hardcoded “Waffles & House”, so that when the CMS is empty or disabled, the deployment’s brand still shows.

2. **Local config (runtime):**  
   A single module (e.g. `src/config/camp.ts` or extended `app-config.ts`) that reads:
   - **Env vars** (e.g. `NEXT_PUBLIC_CAMP_NAME`, `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_SITE_URL`, `EMAIL_FROM`, `CONTACT_EMAIL`) for URLs and emails.
   - **Optional JSON/file** or **camp_settings** for names and links (if we decide to store some in DB for admin-editable settings).
   - Exports a typed `CampBranding` (or merge into `APP_CONFIG`) used everywhere we currently hardcode name/URLs/emails.

3. **Code defaults:**  
   Fallback only when neither CMS nor config provides a value; use generic strings (e.g. "Camp") so no single camp is baked in.

### 5.3 Storyblok vs local-only

- **With Storyblok:**  
  - Camp name and copy can be edited in Storyblok; code uses “get from Storyblok, else from local config, else code default.”  
  - Local config still provides URLs, emails, and theme (and optionally short name for Resend template prefix) so one Storyblok space can serve multiple envs (e.g. staging vs prod) if needed.

- **Local config only:**  
  - No Storyblok or token not set: all branding comes from local config + env.  
  - Env and `APP_CONFIG`/`CampBranding` must be sufficient for a full deployment (e.g. BRC Pickleball Club with no CMS).

---

## 6. Touchpoints (Where Branding Appears)

Inventory of where “camp name” and related branding currently live, and proposed config source.

| Area | Current state | Proposed source |
|------|----------------|-----------------|
| **Layout / meta** | `APP_CONFIG` (name, meta.title, meta.description, url) | Local config (extend APP_CONFIG from env + camp config) |
| **Storyblok defaults** | Hardcoded “Waffles & House” in login, landing, apply-step*, apply-status, apply-signup, email-content | Local config (inject into default objects when Storyblok unavailable or empty) |
| **Email templates (React)** | Hardcoded camp name in subject, body, sign-off (payment-confirmation, application-status, application-received, interview-*, donation-thanks, bulk-import-welcome, payment-reminder, onboarding-reminder, etc.) | getEmailSendProps / Storyblok email base + template; fallback from local config |
| **Email sync (Resend)** | `[Waffles]` prefix in template name | Local config “short name” |
| **Givebutter webhook** | Subject lines “Waffles & House” | Local config or getEmailSendProps |
| **Supabase auth templates** | recovery, magic_link, invite, email_change, confirmation say “Waffles” | Env or Supabase config (template variables if supported) or generated from local config at deploy |
| **app-url.ts** | Fallback `https://app.wafflecamp.com` | Local config base URL |
| **Contracts (emails.ts)** | DEFAULT_EMAIL_FROM `noreply@wafflecamp.com` | Local config |
| **Contracts (login-redirect)** | Allowlist of wafflecamp.com domains | Local config allowlist or derived from NEXT_PUBLIC_APP_URL / SITE_URL |
| **Supabase cookie domain** | `.wafflecamp.com` | Env (e.g. COOKIE_DOMAIN) or derived from app URL |
| **Member nav / dashboard** | Camp List link, referral link base | camp_settings or local config |
| **Admin actions** | Givebutter link, application URLs, reply-to, FROM_EMAIL | Local config + existing env |
| **Public pages** | Terms, privacy, delete-account: “Waffles & House”, info@wafflecamp.com | Local config |
| **Theme** | waffles-light default in theme-boot, preferences | Local config theme id |
| **iCal / shifts** | UID domain `@waffles.camp` | Local config domain for UIDs |
| **Onboarding / checklist** | @wafflesandhouse, copy | Local config or camp_settings |

---

## 7. Proposed Solution Summary

1. **Introduce a camp branding config layer**
   - **Local:** `src/config/camp.ts` (or extend `app-config.ts`) reading env + optional `camp_settings` for URLs, camp name, short name, contact email, from email, theme, external links.
   - **Storyblok:** Keep existing fetch logic; change all **default** values in Storyblok modules to use the local camp config instead of hardcoded “Waffles & House” / wafflecamp.com.

2. **Env vars (new or documented)**
   - `NEXT_PUBLIC_CAMP_NAME` – display name (optional; default “Waffles & House”).
   - `NEXT_PUBLIC_CAMP_SHORT_NAME` – short name for “[Short] Template Name” (optional).
   - `NEXT_PUBLIC_APP_URL` – already exists; treat as canonical app URL.
   - `NEXT_PUBLIC_SITE_URL` – marketing site (optional; default from APP_URL or current hardcode).
   - `EMAIL_FROM` / `CONTACT_EMAIL` – already used in places; formalize as part of camp config.
   - `COOKIE_DOMAIN` – optional; if unset, derive from app URL for production.

3. **Storyblok**
   - No schema change required if we only fix defaults.
   - Optionally add a “Camp identity” singleton in Storyblok (name, tagline, logo) that overrides local config when present; otherwise keep using page-level fields (brand_title, etc.) and only replace code fallbacks with local config.

4. **camp_settings**
   - Already used for onboarding URLs, cron toggles, etc. Optionally add keys like `camp_name`, `site_url`, `contact_email` for admin-editable overrides that merge into the same camp config (so one code path reads “camp branding” from config + DB).

5. **Sanity + Vercel toolbar (alternative CMS)**
   - See **Section 11** and **Appendix C** for using Sanity with the Vercel toolbar integration instead of Storyblok.

6. **Backward compatibility**
   - If no new env vars are set, behavior remains “Waffles & House” and current URLs/emails.
   - Existing Storyblok content continues to override; only the **fallback** when Storyblok is missing or empty comes from the new config.

---

## 8. Acceptance Criteria

- [ ] **AC1:** A deployer can set camp display name and app/site URLs via env (and optionally camp_settings) and see that name and URLs in layout, meta, and at least one member-facing flow (e.g. login or dashboard) without changing code.
- [ ] **AC2:** All Storyblok default values (login, landing, apply, email base) use the local camp config instead of hardcoded “Waffles & House” when Storyblok content is empty or unavailable.
- [ ] **AC3:** Email sent from the app (at least one type: e.g. application received or payment confirmation) uses camp name and configured from/reply-to from the new config.
- [ ] **AC4:** No remaining "Waffles" or "Waffles & House" (or wafflecamp.com) in code, migrations, or seeds; camp name and URLs come only from config/env.
- [ ] **AC5:** A short written guide (README or docs) lists: (1) env vars for camp branding, (2) optional local config file/format, (3) where CMS (Storyblok or Sanity) overrides apply, and (4) how to add a new camp (e.g. BRC Pickleball Club) via config only.

---

## 9. Implementation Plan (Phased)

See **Implementation Plan** section below for detailed work breakdown.

---

## 10. Open Questions

1. **camp_settings vs env:** Should admin-editable branding (camp name, site URL) live in `camp_settings` so non-developers can change them, or keep branding in env only for simplicity?
2. **Supabase auth templates:** Does Supabase support variable substitution in email templates (e.g. `{{ .SiteURL }}` or custom)? If not, we may need to generate HTML at build/deploy from local config or leave as deploy-time manual edit.
3. **Theme:** Should theme id be part of camp config (e.g. “pickleball” theme) or stay app-wide?
4. **Resend template naming:** If we use short name in “[Short] Template Name”, do we need to duplicate templates per camp or keep one set and only change display names in app?

---

## 11. Option: Sanity + Vercel Toolbar Integration

Using **Sanity** as the CMS with **Vercel’s Visual Editing** (toolbar integration) is a viable alternative to Storyblok for configurable camp branding and page content. It fits the same goals: one source of truth for camp name and copy, editable by content teams without code deploys.

### 11.1 Why consider Sanity + Vercel toolbar

| Benefit | Detail |
|--------|--------|
| **Click-to-edit on the site** | On Vercel preview deployments, the toolbar’s “Edit” mode shows clickable overlays on content that comes from Sanity. Clicking opens Sanity Studio focused on that document/field. No separate Storyblok Visual Editor iframe or preview token in the URL. |
| **Content Source Maps** | Sanity encodes metadata in query results (via `next-sanity` or `@sanity/client` with `stega`). Vercel consumes this so the right element is linked to the right CMS field. |
| **Single toolbar** | Comments, preview, and CMS editing live in one Vercel toolbar experience. |
| **Structured content** | Sanity’s document model and GROQ map well to “camp identity” singleton + page-level content (login, landing, apply steps, email base), similar to current Storyblok stories. |
| **Local config still applies** | Camp branding can still fall back to env + local config when Sanity is not used (e.g. simple deployments or no CMS). |

### 11.2 How it works (high level)

1. **Sanity project** – Create a project; define document types for camp identity (e.g. `campIdentity`), login page, landing page, apply steps, apply status, apply signup, email base, email templates. Mirror the content shape the app already expects (e.g. `brand_title`, `title`, `logoText`, `footerText`, etc.).
2. **Client with stega** – Use `createClient` from `next-sanity` (or `@sanity/client`) with `stega: { studioUrl: '/studio' | 'https://yourproject.sanity.studio', enabled: process.env.VERCEL_ENV === 'preview' }`. This encodes Content Source Maps into query results so Vercel can attach “Edit in Sanity Studio” to the right DOM elements.
3. **Vercel** – Deploy to Vercel; on preview builds, the Vercel toolbar shows the Edit icon. Editors open the preview URL, enable Edit mode, and click any Sanity-sourced element to jump to Studio.
4. **Fallback** – When Sanity is unavailable or a field is empty, the app uses the same **local camp config** (env + optional camp_settings) as in the rest of this PRD. No CMS lock-in.

### 11.3 Implications for this project

- **Current state:** The app is built around Storyblok (stories, blocks, `getStoryblokApi()`, Storyblok middleware for preview token, webhook for cache invalidation). Replacing Storyblok with Sanity is a **migration**: new content layer, new fetch/cache pattern, remove Storyblok provider and middleware preview logic.
- **Unified branding layer:** Whether CMS is Storyblok or Sanity, the PRD’s **local config** (`getCampBranding()` / camp config module) remains the fallback and the source for URLs, emails, and theme. The CMS (Storyblok or Sanity) only overrides **copy and camp display name** when present.
- **Effort:** Using Sanity + Vercel toolbar means implementing a **Sanity content layer** (GROQ queries, document types) and swapping it in everywhere the app today reads from Storyblok. The **touchpoints** (Section 6) and **implementation phases** (Section 9) stay the same; only the “CMS” implementation changes from Storyblok API to Sanity client + GROQ.

See **Appendix C** for a Storyblok vs Sanity comparison and a minimal Sanity migration outline.

---

## Implementation Plan (Work Breakdown)

### Phase 1: Local config and single source of truth

| Task | Description | Owner |
|------|-------------|--------|
| 1.1 | Define `CampBranding` type and env vars (NEXT_PUBLIC_CAMP_NAME, NEXT_PUBLIC_SITE_URL, etc.). Document in README or docs. | Dev |
| 1.2 | Implement `getCampBranding()` (or merge into APP_CONFIG) in `src/config/camp.ts` (or `app-config.ts`): read env, optional camp_settings, fallback to W&H defaults. | Dev |
| 1.3 | Replace `APP_CONFIG` usage in layout and robots with camp config (name, meta, url). | Dev |
| 1.4 | Replace hardcoded fallback in `app-url.ts` and any single fallback URL in `src/lib/app-url.ts` with camp config base URL. | Dev |
| 1.5 | Add contract: `emails.ts` DEFAULT_EMAIL_FROM and any REPLY_TO default from camp config. | Dev |
| 1.6 | (Optional) Allow cookie domain to be set via env (COOKIE_DOMAIN) or derived from app URL; update server, middleware, client, helpers. | Dev |

**Exit criteria:** App name and URLs and default from/reply-to come from one config; W&H unchanged when env not set.

---

### Phase 2: Storyblok defaults use local config

| Task | Description | Owner |
|------|-------------|--------|
| 2.1 | Update `login.ts` defaults: `brand_title`, `brand_heading`, `brand_subtitle` from getCampBranding(). | Dev |
| 2.2 | Update `landing.ts` defaults (title, subtitle, bullets) from camp config. | Dev |
| 2.3 | Update apply steps (apply-step0 through apply-step5, apply-status, apply-signup): replace every “Waffles & House” default with camp config. | Dev |
| 2.4 | Update `email-content.ts` EMAIL_BASE_DEFAULTS and any template defaults: logoText, footerText, footerUrl, contactEmail, signOffName from camp config. | Dev |
| 2.5 | Ensure pay-dues and verify Storyblok defaults (if any) use camp config. | Dev |

**Exit criteria:** When Storyblok is empty or disabled, all public and email copy shows the camp name from config, not “Waffles & House”.

---

### Phase 3: Emails and external systems

| Task | Description | Owner |
|------|-------------|--------|
| 3.1 | Email templates (React): ensure subject, preview, sign-off, and body strings that reference camp name use getEmailSendProps() or a helper that pulls from Storyblok + camp config. | Dev |
| 3.2 | Sync-templates (Resend): use camp short name for “[Short] Template Name” from config. | Dev |
| 3.3 | Givebutter webhook: subject lines and attribution from camp config or getEmailSendProps. | Dev |
| 3.4 | Supabase auth email templates: document required manual edit per deploy, or implement build-time generation from camp config if supported. | Dev / Ops |
| 3.5 | Public pages (terms, privacy, delete-account): camp name and contact email from config. | Dev |

**Exit criteria:** All transactional and auth-related emails and public legal pages use configured camp name and contact/from addresses.

---

### Phase 4: Links, nav, and remaining hardcodes

| Task | Description | Owner |
|------|-------------|--------|
| 4.1 | Member nav (Camp List, etc.): URL from camp_settings or camp config. | Dev |
| 4.2 | Login redirect allowlist: derive from config or env (allowed origins) so another camp can use its own domain. | Dev |
| 4.3 | Admin actions: Givebutter link, application URLs, reply-to, FROM_EMAIL use camp config. | Dev |
| 4.4 | iCal UID domain: from config. | Dev |
| 4.5 | Theme: default theme id from camp config (e.g. waffles-light vs default). | Dev |
| 4.6 | Onboarding checklist and content: @handle and copy from config or camp_settings. | Dev |

**Exit criteria:** No remaining hardcoded “Waffles & House” or wafflecamp.com in app code except as default fallback in getCampBranding().

---

### Phase 5: Documentation and validation

| Task | Description | Owner |
|------|-------------|--------|
| 5.1 | Add “Camp branding” section to README or docs: env vars, optional camp_settings keys, CMS (Storyblok or Sanity) vs config order, how to add a new camp. | Dev |
| 5.2 | Create a simple “BRC Pickleball Club” example: minimal env + optional config snippet. | Dev |
| 5.3 | Regression: run existing E2E or smoke tests with no new env; confirm W&H behavior. | QA / Dev |
| 5.4 | Manual test: deploy with NEXT_PUBLIC_CAMP_NAME=BRC Pickleball Club and verify login, one email, and dashboard show new name. | QA |

**Exit criteria:** AC1–AC5 satisfied; new camp can be configured without code change.

---

## Appendix A: File-level checklist (for implementation)

- `src/config/app-config.ts` – extend or replace with camp config
- `src/config/camp.ts` – new (or merge into app-config)
- `src/lib/storyblok/login.ts` – defaults from config
- `src/lib/storyblok/landing.ts` – defaults from config
- `src/lib/storyblok/apply-step0.ts` … `apply-step5.ts`, `apply-status.ts`, `apply-signup.ts` – defaults from config
- `src/lib/storyblok/email-content.ts` – EMAIL_BASE_DEFAULTS and template defaults from config
- `src/lib/app-url.ts` – fallback from config
- `src/lib/contracts/emails.ts` – from config
- `src/lib/contracts/login-redirect.ts` – allowlist from config or env
- `src/lib/supabase/server.ts`, `middleware.ts`, `client.ts`, `errors/helpers.ts` – cookie domain from config/env
- `src/lib/webhooks/givebutter.ts` – subject/attribution from config
- `src/lib/email/sync-templates.ts` – prefix from config
- `src/lib/email/templates/*.tsx` – all templates using getEmailSendProps / config
- `src/app/(public)/terms/page.tsx`, `privacy/page.tsx`, `delete-account/*` – config
- `src/app/(portal)/member/dashboard/page.tsx`, `member-nav.tsx` – config / camp_settings
- `src/app/(portal)/admin/**` – Givebutter, application URLs, reply-to, FROM_EMAIL from config
- `supabase/templates/*.html` – document or automate from config
- `src/scripts/theme-boot.tsx`, `src/lib/preferences/theme.ts` – default theme from config

---

## Appendix B: Example env for “BRC Pickleball Club”

```bash
NEXT_PUBLIC_CAMP_NAME="BRC Pickleball Club"
NEXT_PUBLIC_CAMP_SHORT_NAME="BRC Pickleball"
NEXT_PUBLIC_APP_URL="https://app.yourpickleballclub.com"
NEXT_PUBLIC_SITE_URL="https://yourpickleballclub.com"
EMAIL_FROM="noreply@yourpickleballclub.com"
CONTACT_EMAIL="info@yourpickleballclub.com"
BROADCAST_REPLY_TO="info@yourpickleballclub.com"
# Optional: COOKIE_DOMAIN=".yourpickleballclub.com"
```

With these set and no Storyblok (or Storyblok using same names), the app should display “BRC Pickleball Club” and use the above URLs/emails everywhere the PRD touchpoints apply.

---

## Appendix C: Storyblok vs Sanity (with Vercel toolbar)

### Comparison

| Aspect | Storyblok (current) | Sanity + Vercel toolbar |
|--------|----------------------|---------------------------|
| **Content model** | Stories + blocks; REST API by story path/slug | Document types; GROQ queries |
| **Visual editing** | Storyblok Visual Editor (iframe, preview token in URL, custom middleware) | Vercel toolbar “Edit” mode; click element → open Sanity Studio. No iframe; Content Source Maps (stega) in query results. |
| **Preview** | `_storyblok` + token in URL; middleware validates and sets `x-storyblok-preview` | Standard Vercel preview URL; stega enabled when `VERCEL_ENV === 'preview'`. |
| **Cache invalidation** | Webhook hits `/api/webhooks/storyblok` to revalidate paths | Sanity webhook or on-demand revalidation; no Storyblok-specific route. |
| **Client** | `@storyblok/react`, `getStoryblokApi()` | `next-sanity` or `@sanity/client` with `stega: { studioUrl, enabled }` |
| **Richtext** | Storyblok richtext; `renderRichText` from `@storyblok/react` | Portable Text; Sanity’s block content; different renderer. |
| **Camp branding** | Same: CMS overrides copy/name; local config fallback for URLs, emails, and when CMS empty. | Same. |

### Minimal Sanity migration outline

If you adopt Sanity with Vercel toolbar:

1. **Sanity project + Studio** – Create project; add document types that mirror current Storyblok content:
   - **Camp identity** (singleton): `campName`, `shortName`, `tagline`, `logoText`, `footerText`, `footerUrl`, `contactEmail`, etc.
   - **Login page**, **Landing page**, **Apply step 0–5**, **Apply status**, **Apply signup**, **Email base**, **Email template** (by id), **Pay dues** steps, **Verify page** – each as a document type with the same field names the app expects (so minimal component changes).
2. **Sanity client** – `src/lib/sanity/client.ts`: `createClient` from `next-sanity` with `stega: { studioUrl, enabled: process.env.VERCEL_ENV === 'preview' }`. Use for all CMS reads.
3. **Fetch layer** – Replace each `src/lib/storyblok/*` module with a `src/lib/sanity/*` equivalent: GROQ query + response shape matching current default objects. Use `unstable_cache` with keys like `["sanity", "login"]` for published content.
4. **Richtext** – Replace Storyblok richtext with Sanity Portable Text; add a small renderer or use `@portabletext/react` where email/apply body content is rendered.
5. **Components** – Swap `getCachedLoginStory()` → `getCachedLoginContent()` (Sanity), etc. Keep the same resolved types (e.g. `LoginContent`) so page components need minimal change.
6. **Remove** – StoryblokProvider, Storyblok middleware preview logic, `/api/webhooks/storyblok`. Optionally keep Storyblok in the repo behind a feature flag until Sanity is proven.
7. **Vercel** – Deploy; on preview, enable “Edit” in the Vercel toolbar. Add Sanity preview URL to CORS in Sanity project if prompted.
8. **Local config** – Unchanged: `getCampBranding()` from env + camp_settings; all Sanity fetch defaults use this when a document is missing or a field is empty.

This preserves the same configuration model (CMS → local config → code defaults) and touchpoints; only the CMS implementation and the toolbar experience change.
