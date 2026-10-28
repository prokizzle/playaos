# Decision: Application wizard and city input

## Context
The existing ADRs record applicant-journey validation and city-input choices. ADR-0003 was superseded; its curated-metro restriction is not the current implementation.

## Decision
Keep the six-step Basics → Story → Background → Camp → Contribute → Review wizard, step-local Zod schemas, and useStepValidation. Draft saving uses a debounced hook with cancellation/retry/error classification. CityAutocompleteField uses Mapbox suggestions while permitting free-form input; store the returned place name rather than forcing proximity to a curated metro.

Authoritative records: ADR-0002 and ADR-0005. ADR-0001 records an earlier two-PR shipping workflow, not a requirement to split this current migration into more PRs.

## Rationale
ADR-0002 places the essay after easy basics and before later logistics. ADR-0005 documents coverage and maintenance problems with a curated metro allowlist. Draft-save mechanics are supported by source/tests; their original library-selection rationale is not fully documented.

## Alternatives Considered
ADR-0002 discusses keeping five steps and other wizard orderings. ADR-0005 compares curated metros and external city datasets. Refer to those records rather than reconstructing their trade-offs here.

## Outcomes
The wizard, schemas, autosave, and free-form city input exist. No new applicant or city feature is introduced by this mesh.

## Evidence
- [docs/adr/0002-wizard-step-model.md](../../docs/adr/0002-wizard-step-model.md)
- [docs/adr/0005-free-form-city-autocomplete.md](../../docs/adr/0005-free-form-city-autocomplete.md)
- [docs/adr/0001-two-pr-shipping-pattern.md](../../docs/adr/0001-two-pr-shipping-pattern.md)
- [hooks/use-step-validation.ts](../../hooks/use-step-validation.ts)
- [hooks/use-auto-save-draft.ts](../../hooks/use-auto-save-draft.ts)
- [components/forms/CityAutocompleteField.tsx](../../components/forms/CityAutocompleteField.tsx)

## Related
- [Project Intent](../intent/project-intent.md)
- [Feature: Camp applications](../intent/feature-applications.md)
- [Feature: Member profiles and crew directory](../intent/feature-profiles-and-directory.md)

- [Pattern: Step-local validation](../knowledge/patterns/step-validation.md)

## Status
- **Created:** 2026-10-09 (Phase: Intent)
- **Status:** Accepted
- **Note:** Documented from current code/configuration; inferred rationale is labeled. Documentation date is not the original choice date.
