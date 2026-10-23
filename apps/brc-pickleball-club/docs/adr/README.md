# Architecture Decision Records

Each ADR captures one significant decision: the context that forced the
choice, the option taken, and the consequences we accept.

Format: lightweight [MADR](https://adr.github.io/madr/) — Status / Context /
Decision / Consequences. Date in `YYYY-MM-DD`.

| # | Title | Status |
|---|---|---|
| [0001](./0001-visual-palette-override.md) | Override UI/UX skill's recommended palette to "Dusty Pickleball Court" | Accepted |
| [0002](./0002-interest-form-persistence-stub.md) | Interest form persists via server-action stub, not a backend | Superseded by [0005](./0005-resend-email-sentry-integration.md) |
| [0003](./0003-typography-archivo-black-geist.md) | Typography pairing — Archivo Black (display) + Geist (body) | Accepted |
| [0004](./0004-no-dark-mode-v1.md) | No dark mode in v1 | Accepted |
| [0005](./0005-resend-email-sentry-integration.md) | Outbound + inbound email via Resend; Sentry for error capture | Accepted |

## When to write one

Write an ADR when a decision:

- Changes the shape of the codebase or a major user-facing surface.
- Has a defensible alternative someone might propose to "fix" later.
- Costs something — money, complexity, dependency, vendor lock-in.

Skip an ADR for routine code-style choices, library swaps with no
trade-offs, or anything a reader can recover from the diff alone.

## How to add one

1. Copy an existing ADR as a template.
2. Increment the number, set status to `Proposed` until accepted.
3. Link related ADRs at the bottom.
4. Add a row to the table above.
