# @playaos/ui-kit

Fully PlayaOS-branded React components — ships precompiled CSS for design tokens. Re-exported components from `@playaos/ui-default` still require Tailwind CSS.

## Choosing the right package

| Package | Style | When to use |
|---------|-------|-------------|
| `@playaos/ui` | Unstyled | Bring your own design system |
| `@playaos/ui-default` | Vanilla Tailwind | Shadcn-style, easy to override |
| `@playaos/ui-kit` | PlayaOS branded | Drop-in PlayaOS look and feel |

## Install

```bash
npm install @playaos/ui-kit @playaos/ui
```

## Usage

Import the stylesheet once at your app's entry point:

```tsx
import "@playaos/ui-kit/style.css";
```

Then use components:

```tsx
import { PlanLimitAlert, DataTable, DirectoryProfileCard } from "@playaos/ui-kit";
```

## Design tokens

All brand values are CSS custom properties defined in `style.css`. Override any token in your own CSS:

```css
:root {
  --playaos-color-primary: #6366f1; /* swap orange for indigo */
}
```

| Token | Default | Description |
|-------|---------|-------------|
| `--playaos-color-primary` | `#f97316` | Brand orange |
| `--playaos-color-secondary` | `#1e293b` | Dark slate |
| `--playaos-color-accent` | `#fed7aa` | Soft orange tint |
| `--playaos-color-border` | `#e2e8f0` | Neutral border |
| `--playaos-color-muted` | `#f8fafc` | Background muted |
| `--playaos-radius-md` | `0.5rem` | Standard corner radius |

## Waffles appearance pack

`@playaos/ui-kit/appearance/waffles.css` re-skins the kit with the Waffles Admin brand (PLA-1190). It is an opt-in token overlay — a DaisyUI `waffles-light` theme plus a `waffles-dark` companion and the matching `--playaos-*` overrides — not a fork. Import it into your Tailwind entry after the kit styles, then mark the root element:

```css
/* globals.css */
@import "@playaos/ui-kit/appearance/waffles.css";
```

```tsx
<html data-theme="waffles-light" data-playaos-appearance="waffles">
```

- `data-theme="waffles-light"` / `"waffles-dark"` activates the DaisyUI theme and the kit tokens together.
- `data-playaos-appearance="waffles"` activates the light kit tokens on its own, for consumers that render the kit without DaisyUI themes.

The pack declares DaisyUI themes, so `daisyui` must be present in the consuming Tailwind build (it is a peer dependency of the kit). It is built for the Waffles app: do not import it into an app that already declares its own `prefersdark: true` DaisyUI theme, since DaisyUI auto-applies the last such theme and `waffles-dark` would override it under an OS dark-mode preference.

The reviewed snapshot of every token lives in `src/appearance/waffles.test.ts`.

## Components

All components from `@playaos/ui-default` are re-exported. The following receive PlayaOS brand overrides:

| Component | Override |
|-----------|---------|
| `PlanLimitAlert` | Brand accent background |
| `DirectoryProfileCard` | Brand border, link, and badge colors |
| `DataTable` | Brand muted header and selected row |

All other components (`AdminShellLayout`, `DataTableColumnHeader`, `DataTablePagination`, `DataTableViewOptions`, `DraggableRow`) are re-exported as-is from `@playaos/ui-default`.


### Member onboarding

`MemberOnboarding` renders the gate selected by `MemberBootstrap.gates.nextGate`.
Supply `initialSnapshot`, an authenticated `loadSnapshot` function, and `actions`
for attendance, account acknowledgement, documents, profile and shelter workflows.
Use `onReady` to refresh the host shell once the API returns no next gate.
Failed writes or status reads display a retry action; they never complete a gate.

`appearance` supports `campName`, per-gate `artwork`, `titles`, `descriptions`, and
`classNames` (`root`, `header`, `content`, `progress`). `header`, `completed`, and
`accountSettingsUrl` customize the surrounding experience. Credentials belong in
server actions or the authenticated transport, never in appearance/browser props.
The API remains the only source for eligibility, ordering, and completion.

Default forms and `OnboardingGateContext` are also available from
`@playaos/ui-default/onboarding` for advanced composition. These forms must run
inside the shared container or a provider whose refresh reads canonical progress.

Supply `actions.getSignedCopyUrl` to retain signed-copy downloads outside the active gate. `SignedDocumentCopies` is also exported for host-level placement. Hosts that navigate away on `onReady` should retain their normal signed-documents surface. `actions.shelter.generateShelterName` is optional; the name-generation button is hidden without it. The shared package does not assume a host API route.

For server-rendered hosts, keep `MemberOnboarding` mounted and supply the portal shell through `readyContent` only when the server plan is complete. This outlet replaces the entire gate container once a canonical refresh confirms readiness; it preserves in-progress sharing/confirmation UI across server prop updates. `completed` remains the smaller completion message inside the gate container.

### Member documents

`MemberDocumentHub` renders the member-safe `MemberDocumentPage` returned by
`documents.memberPage()`. Supply `page`, an authenticated `loadPage`, and `actions`
(`sign`, `getDownloadUrl`, `getDownloadAttachmentUrl`, `getSignedCopyUrl`). The hub
reuses onboarding signing and previews, with current resources, past-year groups
and signed-copy receipts. It requires no application ID.

`onRefresh` runs after a successful canonical reload so the host can refresh its
layout/gates. Failed reloads retain saved receipts and retry only the read;
completion always comes from the API. `onError` connects host error reporting.
Use `className` and existing appearance tokens for branding, or the optional
`renderFilePreview({ url, fileName })` slot to retain a host's file renderer.
The neutral export is also available from `@playaos/ui-default/onboarding`.
