## 2026-11-18 — PLA-1145: pgAudit verified live in production

- `docs/runbooks/pgaudit.md` records the 2026-11-18 check. The role-scoped settings from migration `20261012203242` survived the 11-07 restart and the 11-15 repo transfer. Postgres logs carry about 13.8k AUDIT rows a day, and every one has the statement-text and parameter fields `<not logged>`.
- Log Drain retention (former AC 3) is split into bead `playa-2c6pt` and waits for the owner's cost and destination decision.
