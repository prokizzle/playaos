# AI Visibility Audit — Waffles & House

**Audit date:** 2026-02-20  
**Scope:** app.wafflecamp.com (Waffles & House membership/application portal)  
**Skill:** ai-seo (coreyhaines31/marketingskills)

---

## 1. Key Queries to Test (Manual)

Test these 10–20 queries in **Google** (with AI Overviews), **ChatGPT** (with search), and **Perplexity**. Fill in the table monthly.

| Query | Google AI Overview | ChatGPT | Perplexity | You Cited? | Competitors Cited? |
|-------|:-----------------:|:-------:|:----------:|:----------:|:-----------------:|
| What is Waffles & House? | | | | | |
| Waffles & House Burning Man camp | | | | | |
| How to join a Burning Man theme camp | | | | | |
| Best Burning Man camps for house music | | | | | |
| Burning Man camp application | | | | | |
| Waffles & House vs [other camp] | | | | | |
| Apply Waffles & House | | | | | |
| [Add 5–10 more queries specific to your goals] | | | | | |

**Query types covered:** “What is” (brand), “How to” (join camp), “Best [X] for [Y]”, application intent, brand vs competitor.

---

## 2. Content Extractability Check

Audit of **public** pages that can be cited by AI (apply, terms, privacy, delete-account). Member/admin pages are behind auth and not primary for AI citation.

### Priority pages

| Page | Clear definition first paragraph? | Self-contained answer blocks? | Statistics with sources? | FAQ section? | Schema markup? | Expert attribution? | Recently updated? | Heading structure? |
|------|:--------------------------------:|:------------------------------:|:------------------------:|:------------:|:--------------:|:--------------------:|:-----------------:|:------------------:|
| **/apply** | Partial | Partial | No | No | No | No | N/A (dynamic) | Partial |
| **/terms** | Partial | Yes | No | No | No | No | Yes (date shown) | Yes |
| **/privacy** | Yes | Yes | No | No | No | No | Yes (date shown) | Yes |
| **/delete-account** | Yes | Yes | No | No | No | No | — | Yes |

### Findings

- **Root metadata (layout):** Good. Default title and description are clear and use `APP_CONFIG.meta`. Open Graph and Twitter cards are set; `metadataBase` and `robots: { index: true, follow: true }` are correct.
- **Definition block:** No single “What is Waffles & House?” block in the first 40–60 words on `/apply`. The value proposition is spread across hero + perks; no one snippet is ideal for extraction.
- **Schema markup:** **Missing.** No JSON-LD for `Organization`, `WebSite`, `FAQPage`, or `Article`. Adding these would help Google AI Overviews and Perplexity (30–40% visibility boost per the skill).
- **FAQ:** No FAQ section on the apply or homepage. Adding an FAQ with natural-language questions (e.g. “How do I apply?”, “What are the dues?”) plus FAQPage schema would improve extractability.
- **Statistics / citations:** No cited stats or external sources on public pages. Adding one or two sourced stats (e.g. camp size, years at the event) would support authority.
- **Freshness:** Terms and privacy show “Updated at” dates, which is good. Apply content is CMS-driven (Storyblok); ensure key copy has a visible “last updated” or year where it makes sense.
- **Headings:** Terms and privacy use H1/H2. Apply page structure is component-based; ensure a clear H1 and H2s that match query phrases (“How to apply”, “What we offer”, etc.).

---

## 3. AI Bot Access (robots.txt)

| Check | Status |
|-------|--------|
| **robots.txt present** | Yes (via `src/app/robots.ts`) — added in this audit. |
| **GPTBot / ChatGPT-User** | Allowed (Allow: /) |
| **PerplexityBot** | Allowed |
| **ClaudeBot / anthropic-ai** | Allowed |
| **Google-Extended** | Allowed |
| **Bingbot** | Allowed |

Previously there was no `robots.txt` (404). The new `robots.ts` explicitly allows all crawlers on `/`, so no AI bot is blocked.

---

## 4. Recommendations (Priority Order)

1. **Add structured data (schema markup)**  
   Implement at least:
   - **Organization** (name, url, logo) on the root layout or a dedicated fragment.
   - **WebSite** with `url` and optional `potentialAction` (e.g. Apply).
   - **FAQPage** on `/apply` (or a dedicated FAQ section) once you have 3–5 natural Q&As.  
   Use the **schema-markup** skill for implementation details.

2. **Add a clear “What is Waffles & House?” block on /apply**  
   Place a single, 40–60 word definition in the first scroll (e.g. under the hero): one paragraph that directly answers “What is Waffles & House?” and is self-contained. Use an H2 like “What is Waffles & House?” so it matches query patterns.

3. **Add a short FAQ on the apply page**  
   Examples: “How do I apply?”, “What are the dues?”, “When is the deadline?”. Use natural question phrasing and keep answers to 50–100 words. Add FAQPage JSON-LD.

4. **Fill in the Key Queries table (Section 1)**  
   Run the listed queries (and your own) in Google, ChatGPT, and Perplexity once; repeat monthly. Note where you’re cited and where competitors are cited to guide content and structure.

5. **Optional: product marketing context**  
   Add `.claude/product-marketing-context.md` with brand positioning, key messages, and differentiators. The ai-seo skill uses it so optimization stays on-brand.

6. **Optional: third-party presence**  
   If you have or create a Wikipedia mention, Reddit discussions, or event/roundup coverage, track whether those get cited; they often matter as much as your own site.

---

## 5. Related Skills

- **seo-audit** — Technical and on-page SEO (crawlability, meta, links).
- **schema-markup** — Implementing Organization, WebSite, FAQPage, etc.
- **content-strategy** — Deciding what content to add (e.g. FAQ, “What is” block).

---

*Next review: run the key-query table again in 30 days and re-check content extractability after implementing schema and the “What is” block.*
