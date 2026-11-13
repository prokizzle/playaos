## 2026-11-13 — Portal member gates remount when the rendered event changes (playa-0i3qp.11.136)

- `apps/portal/src/app/member/layout.tsx` keys its gate and page area on the rendered event (`renderedEventId ?? "annual"`). A scope change remounts every gate and the page under it: typed profile and questionnaire values, documents signed during the visit, and the shelter wizard's steps never carry into the next event's form or action.
- The shelter wizard's zustand store is one per mounted wizard (`createShelterWizardStore` and `ShelterWizardStoreProvider` in `use-shelter-wizard-store.ts`), not a tab-global module store that outlived the remount.
- No other member-side client state holds per-event values. The preferences store holds the theme, and the React Query provider has no member queries.
