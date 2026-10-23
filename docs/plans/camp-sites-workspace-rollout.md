# Camp website workspace rollout — playa-17o

## Source and ownership

| App | Pinned source | Existing Vercel project | New root |
| --- | --- | --- | --- |
| Wafflecamp | waffles-admin `50903033b80effe6bd83441d3fc56cbdeab5a697` | waffles-admin | apps/wafflecamp |
| BRC | brcpickleballclub-com `039b64e31c467c7ebef2b45d4102d7576976d485` | brcpickleballclub-com | apps/brc-pickleball-club |

Each `source-import.json` records the original bytes and exclusions. Workspace adaptations intentionally differ: manifests and build/lint/test config, scoped guides, explicit Tailwind shared-package scanning, BRC current shared table compatibility, availability counts and application-event labels; the shared UI table development dependencies and Wafflecamp’s generic Sanity wrapper are aligned with current workspace dependencies. Original Git histories and dirty local source checkouts remain intact. Neither database ownership nor operational credentials move.

## Verification and rollout

1. Install the workspace and build shared dependencies. On the dev laptop, use the resource-limited validation wrapper and two test workers. Wafflecamp may require separate Next compile, standalone typecheck and Next generate phases to fit the memory cap; CI/Vercel still run the ordinary full build. Validate each app with its own lint/typecheck/build; run Wafflecamp's existing tests in its own alias/setup context. BRC has no imported unit suite; do not claim functional coverage from compilation.
2. Verify CI selection for camp-only, shared-contract, rename and fallback cases. Keep required check names. Shared/unknown paths check everything; only paths entirely inside a camp app narrow the checks.
3. Open one ready PR for the import and compatibility adjustments. Resolve CI/reviews before merge.
4. Record existing Vercel Git link, root/build/install settings, project IDs and production deployment IDs outside Git; do not export secret values into the repository.
5. Build preview deployments against the imported app and existing project environment. Check public pages, login/callback paths and member/admin navigation. Never submit interest forms, send email, sign documents or trigger payment/jobs during passive smoke checks.
6. Reconnect each existing Vercel project to feeling-mindful/playa-os, with the root above and workspace access enabled. Build command: `pnpm run build:dependencies && pnpm run build`. Retain environment variables, cron configuration and domains. Verify the resulting deployment before promotion.
7. Confirm production aliases and routes. Keep the old repository and prior deployment available; do not archive or purge legacy data as part of this migration.

## Captured production baseline

At import validation on 2026-10-22 (domain-alias lookup, rather than the most recent preview):

- Wafflecamp project `prj_<redacted>`, domain `wafflecamp.com`, deployment `dpl_<redacted>`.
- BRC project `prj_<redacted>`, domain `brcpickleballclub.com`, deployment `dpl_<redacted>`.
- Both projects have unset root/build/install overrides and their original standalone Git links. Re-read these settings immediately before switching; local private snapshots contain the full settings, not repository secrets.

## Rollback

Restore the captured Git link/root/build/install settings and promote the captured previous production deployment on the same Vercel project. Revert the workspace PR if code rollback is needed. No data migration or destructive contraction is included, so rollback does not require restoring a database.

## References

- [ADR-120](../decisions/120-camp-sites-in-the-workspace.md)
- [Feature: Camp websites](../../context/intent/feature-camp-websites.md)
