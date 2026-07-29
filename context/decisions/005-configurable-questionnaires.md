# Decision: Configurable Questionnaires

## Context

Every camp vets and onboards differently. Hard-coding one application form would make the product
unusable for camps whose process differs.

## Decision

Applications and onboarding are data-driven: camps define their own questions, including
conditional questions that appear based on earlier answers, and can map answers onto standard
profile fields (name, phone, dietary restrictions, shirt size, transport mode).

## Rationale

Camps will not change their admissions process to fit software. Making questions data rather than
code means a camp can adapt without a release, and the mapping to profile fields means custom
questions still populate the structured data the rest of the system depends on.

Gating access on required answers is what makes onboarding meaningful rather than optional.

## Alternatives Considered

A fixed form with a free-text "anything else" field would be far simpler but cannot support
conditional logic or produce structured data. Not documented as a considered alternative; inferred.

## Outcomes

Conditional questions must not be required when hidden — covered by the member layout gate tests.

## Related

- [Project Intent](../intent/project-intent.md)
- [Feature: Membership Lifecycle](../intent/feature-membership-lifecycle.md)

## Status
- **Created**: 2026-07-29 (Phase: Intent)
- **Status**: Accepted
- **Note**: Documented from existing implementation.
