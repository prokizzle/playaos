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

## Components

All components from `@playaos/ui-default` are re-exported. The following receive PlayaOS brand overrides:

| Component | Override |
|-----------|---------|
| `PlanLimitAlert` | Brand accent background |
| `DirectoryProfileCard` | Brand border, link, and badge colors |
| `DataTable` | Brand muted header and selected row |

All other components (`AdminShellLayout`, `DataTableColumnHeader`, `DataTablePagination`, `DataTableViewOptions`, `DraggableRow`) are re-exported as-is from `@playaos/ui-default`.
