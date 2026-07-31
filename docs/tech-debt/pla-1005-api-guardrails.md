# PLA-1005 — API surface guardrails

Companion to [ADR-054](../decisions/054-api-paradigm-rest-canonical-trpc-frozen.md) and the
[PLA-903 dual-path inventory](./pla-903-dual-path-inventory.md) (when present on main).

## Do

- Add HTTP APIs under `services/api/src/routes/v1/` (or `routes/embed/`)
- Put camp domain logic in `@playa-os/portal-data`
- Keep portal/platform Server Actions as **thin** adapters that call `portal-data`

## Do not

- Recreate `services/api/src/trpc/` or mount `/trpc` (enforced by
  `services/api/src/__tests__/no-trpc.test.ts`)
- Add `@trpc/server`, `@hono/trpc-server`, or `superjson` back to `@playa-os/api`
- Grow fat Server Actions that import `@playa-os/db/schema` for multi-step domain
  workflows — extract to `portal-data` instead (PLA-1003)

## Why

tRPC had no production clients. Keeping an empty mount invited “just one more
procedure.” Removal + a unit-test guard closes that broken window.
