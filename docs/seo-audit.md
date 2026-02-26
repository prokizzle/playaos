# SEO Audit — Waffles & House (app.wafflecamp.com)

**Audit date:** 2026-02-20  
**Scope:** Technical + on-page SEO for public routes (apply, terms, privacy, delete-account, book, unsubscribed, apply/status, apply/submitted)  
**Skill:** seo-audit (coreyhaines31/marketingskills)

**Site context:** Membership/application portal for Waffles & House (Burning Man theme camp). Primary SEO goal: discoverability for “apply,” “join,” and brand queries. Portal is app-focused; main public entry is /apply.

---

## Executive Summary

**Overall health:** Moderate. Foundations (robots, HTTPS, metadataBase, mobile-friendly stack) are in place. Critical gaps: **no XML sitemap**, **duplicate meta** on several public pages, and **no page-specific metadata** for key flows (/apply, /apply/status, /apply/submitted, /unsubscribed). Schema markup is absent (validate with Rich Results Test / browser; see skill note on not relying on static fetch for schema).

**Top priority issues**
1. Add XML sitemap and reference it in robots.txt (crawlability).
2. Add unique title + description for /apply, /apply/status, /apply/submitted, /unsubscribed (fix duplicate titles).
3. Add structured data (Organization, WebSite, FAQPage where relevant) — see schema-markup skill.

**Quick wins**
- Add `sitemap.ts` (or static sitemap.xml) and reference in `robots.ts`.
- Export `metadata` (or `generateMetadata`) from apply, apply/status, apply/submitted, unsubscribed with unique titles and descriptions.

---

## 1. Technical SEO Findings

### Crawlability

| Check | Status | Evidence / Fix |
|-------|--------|----------------|
| **Robots.txt** | OK | `src/app/robots.ts` exists; allows `*` with `Allow: /`. No unintentional blocks. |
| **Sitemap reference** | **Missing** | robots.ts does not include a `sitemap` property. Add `sitemap: \`${APP_CONFIG.url}/sitemap.xml\`` once sitemap exists. |
| **XML Sitemap** | **Missing** | No `sitemap.ts` or `sitemap.xml` in app or public. **Fix:** Add `src/app/sitemap.ts` returning public URLs (/, /apply, /terms, /privacy, /delete-account, etc.) and optional dynamic routes (e.g. /book/[slug] if indexable). |
| **Site architecture** | OK | Public pages are within 1–2 clicks of / and /apply. Logical hierarchy. |
| **Internal linking** | OK | Public layout links to Terms, Privacy, Delete account; apply links to Login. |

**Recommendation:** Implement `sitemap.ts` (Next.js convention), then add `sitemap` to `robots.ts`. Submit sitemap URL in Google Search Console and Bing Webmaster Tools.

### Indexation

| Check | Status | Evidence / Fix |
|-------|--------|----------------|
| **metadataBase** | OK | Set in root layout to `APP_CONFIG.url` — Next.js will generate self-referencing canonicals. |
| **noindex on important pages** | OK | No noindex found on public pages in codebase. |
| **Canonicalization** | OK | metadataBase provides canonicals; www vs non-www and trailing slash are framework defaults. |

### URL structure

| Check | Status |
|-------|--------|
| Readable, descriptive URLs | OK — /apply, /terms, /privacy, /delete-account, /apply/status, /apply/submitted, /book/[slug], /unsubscribed. |
| Lowercase, hyphenated | OK. |

### Security & HTTPS

Assumed in production (Vercel/host): HTTPS, valid certificate, HTTP→HTTPS redirect. No mixed-content observed in public markup.

### Mobile & Core Web Vitals

Not re-tested in this run. Use PageSpeed Insights and Search Console Core Web Vitals for LCP, INP, CLS. App uses responsive layout and viewport; no separate m. subdomain.

---

## 2. On-Page SEO Findings

### Title tags

| Page | Title | Issue |
|------|--------|------|
| Root default | Waffles & House \| Burning Man Camp | OK; ~35 chars. |
| /terms | Terms of Service \| Waffles & House | OK; unique. |
| /privacy | Privacy Policy \| Waffles & House | OK; unique. |
| /delete-account | Request Data Deletion \| Waffles & House | OK; unique. |
| /apply | (inherits default) | **Duplicate** — same as root. Add e.g. “Apply \| Waffles & House” and a dedicated description. |
| /apply/status | (inherits default) | **Duplicate.** Add e.g. “Application Status \| Waffles & House.” |
| /apply/submitted | (inherits default) | **Duplicate.** Add e.g. “Application Submitted \| Waffles & House.” |
| /unsubscribed | (inherits default) | **Duplicate.** Add e.g. “Unsubscribed \| Waffles & House.” |
| /book/[slug] | (generateMetadata) | OK; dynamic title from booking link. |
| (external) landing | Waffles & House \| Burning Man Theme Camp | OK; unique. |

**Fix:** Export `metadata` or `generateMetadata` from `apply/page.tsx`, `apply/status/page.tsx`, `apply/submitted/page.tsx`, and `unsubscribed/page.tsx` with unique titles (and descriptions where useful). Keep primary keyword and brand; aim 50–60 chars for titles.

### Meta descriptions

| Page | Description | Note |
|------|-------------|------|
| Root | Apply to join Waffles & House… (long) | ~120 chars; OK. Consider trimming to 150–160 for SERP. |
| /terms | Terms and conditions for using Waffles & House services. | Short but unique. |
| /privacy | Privacy policy for Waffles & House services. | Short but unique. |
| /delete-account | Request deletion of your personal data… | OK. |
| /apply, /apply/status, /apply/submitted, /unsubscribed | (inherit root) | **Duplicate.** Add unique 150–160 char descriptions when adding metadata. |

### Heading structure

| Page | H1 | H2+ | Issue |
|------|----|-----|------|
| /terms | 1 (Terms & Conditions) | Yes | OK. |
| /privacy | 1 (Privacy Policy) | Yes | OK. |
| /delete-account | 1 (Request Data Deletion) | — | OK. |
| /apply (signup view) | 1 (from SignupHero or default hero title) | Yes in blocks | OK. |
| /apply (logged-in wizard) | 1 (Camper Application) | Yes in ApplicationWizard | OK. |
| /apply/status | 1 (dynamic title) | — | OK. |
| /apply/submitted | 1 (Application Submitted!) | — | OK. |
| /unsubscribed | 1 (Unsubscribed / Something went wrong) | — | OK. |

No multiple H1s or skip-levels observed on public pages.

### Image optimization

| Location | Alt | Note |
|----------|-----|------|
| Public layout logo | “Waffles & House” | OK. |
| Apply hero / camp photo | “Waffles & House camp serving waffles at Burning Man” | OK; descriptive. |
| Auth, embed, member areas | Various (logo, empty, or contextual) | Some `alt=""` on loading/UI; acceptable for non-content images. |

Public-facing images have descriptive alt text. Continue using WebP and Next.js Image where applicable.

### Internal linking

Public layout: footer links to /terms, /privacy, /delete-account. Apply: “Login instead” to /login. No broken internal links identified in code. Important public pages are linked from the main apply flow and footer.

---

## 3. Content & schema (high-level)

- **Thin content:** Terms, privacy, and delete-account have substantive copy. Apply flow is form + CMS content; consider a short “What is Waffles & House?” and FAQ block for depth and AI SEO (see ai-visibility-audit).
- **Schema markup:** Not verified in this audit (skill: use Rich Results Test or browser `document.querySelectorAll('script[type="application/ld+json"]')`). From codebase review, no JSON-LD found in app; adding Organization, WebSite, and FAQPage (where applicable) is recommended — see **schema-markup** skill and AI visibility audit.

---

## 4. Prioritized Action Plan

1. **Critical**
   - Add **XML sitemap** (`src/app/sitemap.ts`) with public URLs; add `sitemap` to `robots.ts`; submit in GSC/Bing.
   - Add **unique metadata** for /apply, /apply/status, /apply/submitted, /unsubscribed (titles + descriptions).

2. **High impact**
   - Add **structured data** (Organization, WebSite, and FAQPage where relevant) — see schema-markup skill.
   - Optionally add **canonical** explicitly on any page if you need to override defaults.

3. **Quick wins**
   - Trim or refine root meta description to 150–160 characters if desired.
   - Ensure any new public pages get unique title + description.

4. **Ongoing**
   - Use Google Search Console (and Bing) for indexation, coverage, and Core Web Vitals.
   - Re-run PageSpeed Insights and Rich Results Test after adding sitemap and schema.

---

## 5. Related

- **ai-seo** — AI visibility and “What is”/FAQ content (docs/ai-visibility-audit.md).
- **schema-markup** — Implementing Organization, WebSite, FAQPage.
- **Note on schema:** Do not conclude “no schema” from static HTML fetch; use Rich Results Test or in-browser check per seo-audit skill.
