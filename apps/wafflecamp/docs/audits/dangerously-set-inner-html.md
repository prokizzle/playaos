# dangerouslySetInnerHTML Audit

WAFW-380 inventory for intentional `dangerouslySetInnerHTML` usage.

## Maintenance

Update this inventory whenever adding, changing, or removing a `dangerouslySetInnerHTML` call site or another raw HTML/script injection path. When helper behavior changes, re-check the relevant call sites that depend on `getJsonLdScriptHtml()`, `getInlineScriptJson()`, `blokRichText()`, `sanitizeContractHtml()`, or `renderGivebutterWidgetElementHtml()`.

Helper changes that require re-checking include escaping or encoding changes, sanitizer allowlist additions or removals, template interpolation changes, script/widget injection changes, and any CSP or security policy behavior that affects injected content.

Future automation: add a custom lint rule such as `no-unsafe-inner-html` that visits JSX attributes named `dangerouslySetInnerHTML` and fails unless the call site is present in this inventory and its safety mechanism references an approved helper or an approved audit exception. Configure it with `approvedHelpers` (`getJsonLdScriptHtml`, `getInlineScriptJson`, `blokRichText`, `sanitizeContractHtml`, `renderGivebutterWidgetElementHtml`, `sanitizeContent`, `sanitizeHtml`) and `exceptionFile: "docs/audits/dangerously-set-inner-html.md"`. A simpler CI fallback is `.github/scripts/audit-inner-html.sh`: grep for `dangerouslySetInnerHTML`, normalize results to `file:line`, parse this inventory table for allowed files, and exit nonzero while printing any missing call sites.

| Area | Call site | Safety mechanism |
| --- | --- | --- |
| Structured data | `src/app/layout.tsx` | JSON-LD serialized through `getJsonLdScriptHtml()` |
| Structured data | `src/app/(external)/page.tsx` | FAQ JSON-LD serialized through `getJsonLdScriptHtml()` |
| Structured data | `src/app/(marketing)/join/page.tsx` | FAQ JSON-LD serialized through `getJsonLdScriptHtml()` |
| Theme boot | `src/scripts/theme-boot.tsx` | Inline script uses app-authored code; embedded data is serialized through `getInlineScriptJson()` |
| Richtext | `src/components/storyblok-richtext.tsx` | HTML is produced by `blokRichText()`, which escapes plain strings and sanitizes trusted fallback markup |
| Email CMS | `src/lib/email/render-cms-body.tsx` | Interpolated CMS HTML is sanitized with `sanitize-html` allowlists |
| Email footer | `src/lib/email/templates/base-template.tsx` | Footer HTML is sanitized with `sanitize-html` allowlists |
| Broadcast email | `src/lib/email/templates/broadcast.tsx` | Admin-composed HTML is sanitized with `sanitize-html` allowlists |
| Documents | `src/components/documents/sign-dialog.tsx` | Contract HTML is sanitized with `sanitizeContractHtml()` before rendering |
| Givebutter widget | `src/components/payments/givebutter-widget.tsx` | Widget element HTML is built by `renderGivebutterWidgetElementHtml()`, which strips unsafe ID characters |
