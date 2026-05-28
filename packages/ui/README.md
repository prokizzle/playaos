# @playaos/ui

Headless React components for PlayaOS — application/member shells, data tables (with drag-and-drop), the block-canvas editor primitives, and form controls. Unstyled behavior; pair with [`@playaos/ui-default`](https://www.npmjs.com/package/@playaos/ui-default) for the vanilla-Tailwind styled layer.

## Install

```bash
pnpm add @playaos/ui
```

Peer dependencies: `react`, `next`, `@tanstack/react-table`, `lucide-react`, and `@dnd-kit/{core,modifiers,sortable,utilities}`.

## Usage

```tsx
import { AdminShellLayout, DataTable, Button } from "@playaos/ui";
```

Most consumers should use `@playaos/ui-default`, which re-exports these components with Tailwind styling applied.
