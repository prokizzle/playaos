# Feature: Playa Reference Data

## What

Members can browse and search Burning Man's public playa data — camps, art installations, and
events — from inside their camp portal. Search understands both exact wording and intent-heavy
phrasing (for example "something calm at sunrise"), and results stay useful even when the current
year's official data is not yet published.

Camps may eventually claim their official Burning Man registry listing so the public playa entry
and the PlayaOS organization can be linked without conflating the two.

## Why

Members plan their week on playa by discovering camps, art, and events. Relying on a live call to
an external API made that experience fragile — a missing key or upstream outage looked like
"there is nothing happening." Keeping a searchable local mirror means the camp portal stays the
place members look first, and organizers can point people at playa context without leaving the
product.

## Acceptance Criteria

- [ ] Members can browse and search playa events, art, and camps for a given year
- [ ] Search returns useful results for both keyword and intent-style queries
- [ ] When the current year is unpublished, the product explains availability instead of showing an empty failure
- [ ] Public playa data is shared across all camps (not duplicated per tenant)
- [ ] Contact PII from the public dataset is not exposed through ordinary member surfaces
- [ ] Scheduled event times are available as denormalized occurrence rows for mobile sync consumers

## Related

- [Project Intent](project-intent.md)
- [Decision: Burning Man Search and Embeddings](../decisions/014-bm-search-and-embeddings.md)
- [Decision: BM occurrences materialization](../decisions/036-bm-occurrences-materialization.md)
- [Decision: Multi-Tenancy Model](../decisions/003-multi-tenancy-model.md)
- [Pattern: Schema Domain Imports](../knowledge/patterns/schema-domain-imports.md)
- [Feature: AI Agent Access](feature-ai-agent-access.md)

## Status
- **Created**: 2026-08-04 (Phase: Intent)
- **Updated**: 2026-09-16 (bm_occurrences materialization — ADR-094 / PLA-1183)
- **Status**: Active (already available to members; camp claiming and recommendations still in progress)
