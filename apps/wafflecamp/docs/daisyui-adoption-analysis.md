# DaisyUI Adoption Analysis: “Not All In”

**Summary:** DaisyUI is installed and themed, and a few places use it deliberately, but most of the app still runs on shadcn-style tokens and components. You’re half on Daisy (theme + apply flow + some ui primitives) and half on the old stack (tokens, alerts, labels, nav, dialogs, etc.).

---

## 1. What’s Already “Daisy”

### Themed and plugged in
- **globals.css:** `@plugin "daisyui"` plus `@plugin "daisyui/theme"` with `waffles-light` / `waffles-dark`.
- Semantic tokens exist: `--color-base-100`, `--color-primary`, `--color-error`, etc.

### Components that use Daisy classes
- **Button** (`components/ui/button.tsx`): `cva("btn ...", { variant: "btn-primary" | "btn-outline" | "btn-ghost" | ... })`  
  → Daisy under the hood, shadcn-style API.
- **Card** (`components/ui/card.tsx`): `"card card-border bg-base-100"`, `card-body`, `card-title`, `card-actions`  
  → Daisy.
- **Input** (`components/ui/input.tsx`): `"input input-bordered w-full"`  
  → Daisy.
- **Badge** (`components/ui/badge.tsx`): `"badge badge-primary" | "badge-neutral badge-soft" | ...`  
  → Daisy.
- **Dialog** (close control): `"btn btn-sm btn-circle btn-ghost"`  
  → Daisy only for that button.

### Apply flow (public)
- **Wizard container:** `card bg-base-100 shadow-lg`, `alert alert-error` / `alert alert-info`.
- **Steps:** `fieldset` + `fieldset-legend`, `input input-bordered`, `textarea textarea-bordered`, `btn btn-ghost` / `btn btn-primary`, `label-text`, etc.
- **Steps 1–5:** Consistent use of Daisy fieldset/label/input/textarea/alert/button classes.

So: **apply is the one area that’s “doing it the Daisy way.”**

---

## 2. What’s Still “Not Daisy”

### 2.1 Two token systems

**Shadcn-style (dominant):**  
`--background`, `--foreground`, `--primary`, `--muted`, `--muted-foreground`, `--destructive`, `--card`, …

- **~248 usages** of `bg-background`, `text-foreground`, `bg-muted`, `text-muted-foreground`, etc.
- Used in: layout, nav, tables, dialogs, sheets, alerts, most pages.

**Daisy-style:**  
`--color-base-100`, `--color-base-content`, `--color-primary`, …

- **~38 usages** of `bg-base-100`, `text-base-content`, `bg-primary`, etc.
- Used in: apply flow, a few ui components, login, some nav highlights.

So theming is “Daisy” in config, but **day-to-day you’re still writing shadcn token names** almost everywhere. The Daisy way would be to standardize on one set of tokens (preferably Daisy’s) and use them consistently.

---

### 2.2 Components that ignore Daisy

These stay on custom/shadcn-style markup and classes:

| Component | Current pattern | Daisy-style equivalent |
|-----------|------------------|-------------------------|
| **Alert** | Custom grid + `bg-card`, `text-destructive`, `text-muted-foreground` | `alert alert-error` / `alert alert-info` / `alert alert-warning` |
| **Label** | `label` + Tailwind (`text-sm font-medium`, `group-data-[disabled]`, …) | `label` + `label-text` (and optionally `label-text-alt` for hint/error) |
| **Form** | Radix + `data-slot="form-control"` and custom layout | `fieldset` + `fieldset-legend` + `label` (Daisy 5 replaced `form-control` with fieldset) |
| **Nav (admin/member)** | Raw Tailwind: `rounded-lg px-3 py-2`, `bg-primary`, `text-muted-foreground` | `menu` + `menuitem` + `btn btn-ghost` or Daisy `menu`/`menu-item` |
| **Dropdown, Dialog, Sheet, etc.** | Radix primitives + custom styling | Keep Radix for behavior; **surface** styling can use `btn`, `card`, `bg-base-100`, Daisy tokens |

So: structure and variants are still “the old way”; only a handful of primitives (Button, Card, Input, Badge) actually render Daisy.

---

### 2.3 Login and other auth

- Uses **Button**, **Input**, **Label**, **Alert** from `@/components/ui`.
- Button/Input are Daisy under the hood; Label and Alert are not.
- Copy still uses shadcn tokens: `text-primary-foreground`, `bg-background`, etc.

So login is another “half-Daisy” surface: same component mix as the rest of the app.

---

### 2.4 Catalyst vs Daisy

You have **Catalyst** (Headless UI–based) next to **Daisy**:

- **catalyst/fieldset.tsx** uses `form-control`, `label label-text`, `label-text-alt` — Daisy-style classes, but:
  - DaisyUI 5 has **deprecated `form-control`** in favor of `fieldset` + `fieldset-legend`.
- Apply steps use **Daisy 5** (`fieldset` + `fieldset-legend`) and don’t use Catalyst for the main layout.

So you have two “form” patterns: Catalyst (legacy Daisy form-control) and apply (current Daisy fieldset). The Daisy way would be to pick one and use it everywhere (preferably the fieldset-based one).

---

## 3. “The Daisy Way” in One Sentence

Use **Daisy’s semantic tokens** and **Daisy’s component classes** (`btn`, `card`, `input`, `fieldset`, `alert`, `menu`, etc.) as the default, and use **Daisy theme variables** for any custom values, instead of mixing in shadcn tokens and custom layouts.

---

## 4. Concrete Gaps (Checklist)

- [ ] **Token usage:** Replace widespread `bg-background` / `text-foreground` / `bg-muted` / `text-muted-foreground` (and similar) with Daisy equivalents (`bg-base-100`, `text-base-content`, `bg-base-200`, `text-base-content/60`, etc.) **or** clearly map Tailwind theme keys to Daisy vars and use only those keys.
- [ ] **Alert:** Implement or restyle with `alert`, `alert-error`, `alert-info`, `alert-warning`, `alert-success` and drop the custom grid/variant styling.
- [ ] **Label:** Use `label` + `label-text` (and `label-text-alt` where you have descriptions/errors) and remove shadcn-only utility classes so it matches Daisy docs.
- [ ] **Form structure:** Use `fieldset` + `fieldset-legend` + `label` everywhere (like apply steps), and stop using Catalyst’s `form-control`-based layout for new code.
- [ ] **Nav (admin/member):** Use `menu` (and `menuitem` / `btn btn-ghost`) or at least Daisy tokens for active/hover so nav is clearly “Daisy.”
- [ ] **Overlays (dialog, sheet, drawer):** Keep Radix/Headless for behavior; use Daisy for chrome (e.g. `card bg-base-100` for panes, `btn` for actions).
- [ ] **One source of truth for tokens:** Either:
  - Use only Daisy theme vars in `globals.css` and wire Tailwind `@theme` to those, or
  - Use only one set of names (e.g. always `bg-base-100` instead of `bg-background`) so “the Daisy way” is obvious in every file.

---

## 5. Recommendation

You’re not “all in” because:

1. **Tokens:** Most code still speaks shadcn (`background`, `foreground`, `muted`); Daisy themes exist but are underused.
2. **Components:** Only a few ui primitives (Button, Card, Input, Badge) are Daisy-backed; Alert, Label, Form, Nav, and complex surfaces are not.
3. **Form patterns:** Apply is Daisy 5 (fieldset); Catalyst and other forms are not aligned with that.

To get “all in” with Daisy:

- **Option A – Full Daisy:**  
  - Use Daisy tokens and Daisy class names everywhere.  
  - Swap Alert/Label/Form to Daisy’s `alert` / `label` / `fieldset` patterns.  
  - Restyle nav and overlays with Daisy classes.  
  - Treat Catalyst as legacy and migrate or remove `form-control` usage.

- **Option B – Daisy-first, keep Radix:**  
  - Same as above for tokens, typography, and “chrome” (buttons, cards, inputs, alerts, fieldsets).  
  - Keep Radix/Headless only for behavior (dropdown, dialog, etc.) and insist their containers/content use Daisy classes and tokens.

Either way, the main leverage is: **one token system, one form pattern (fieldset-based), and consistent use of `btn` / `card` / `input` / `alert` / `fieldset`** so that “the Daisy way” is the default everywhere, not only in the apply flow.

---

## 6. File-Level Snapshot

| Area | Token usage | Component usage | “Daisy-ness” |
|------|-------------|------------------|--------------|
| **globals.css** | Both shadcn + Daisy theme | — | Themed for Daisy, but shadcn vars still dominate via Tailwind |
| **Apply flow** | `base-content`, `base-100`, primary | `fieldset`, `input`, `textarea`, `btn`, `alert`, `card` | High |
| **Login** | Mixed | Button/Input Daisy; Label/Alert not | Medium |
| **Admin/Member nav** | shadcn-style | Raw Tailwind layout | Low |
| **Portal pages** | Mostly shadcn-style | ui/ components (mixed) | Low–medium |
| **components/ui** | — | Button, Card, Input, Badge = Daisy; Alert, Label, Form, etc. = not | Mixed |
| **components/catalyst** | — | form-control + label-text (old Daisy) | Legacy Daisy |

---

**Bottom line:** You *did* move toward Daisy (theme, apply flow, Button/Card/Input/Badge), but the rest of the app (tokens, alerts, labels, nav, forms outside apply) still follows the old stack. Going “all in” means making tokens and these components consistently Daisy-based and retiring or aligning the rest.
