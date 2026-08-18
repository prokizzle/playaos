# Feature: Camp Logistics

## What

The physical side of camp: where people sleep, what they bring, and what the camp owns.

Covers shelter (tents, RVs, and shared structures, including who shares with whom), vehicle passes,
bike registration, camp inventory, vendor relationships, tickets, and collaborative packing lists
where the camp agrees on what is needed and members claim items.

Members track personal packing status as have / need / nope / packed / camp has (camp provides the
item so they need not bring it). Progress treats “camp has” as ready alongside have and packed.
Personal annotations on an item (member notes) are separate from the item’s own notes.

The member packing page and admin packing list show the three-layer composed list (shared base,
camp adds, personal adds), not a frozen per-camp copy alone.

Camps can define named services (Kitchen, Bike Fleet, Ice) and attach shift types,
inventory, and tasks to them. Kitchen remains a first-class planning page; a service
is a label and capability bundle, not a new admin section by itself.

## Why

Physical constraints are hard limits. A camp has a fixed footprint, a fixed number of vehicle
passes, and a fixed power budget — exceeding them is not a degraded experience, it is a failure.

Packing is the other half: anything forgotten cannot be bought once you are on the playa. Tracking
who is bringing what, collaboratively and in advance, is the difference between a camp that
functions and one that improvises. Distinguishing “I own it” from “camp provides it” keeps the list
honest when gear is communal.

## Acceptance Criteria

- [ ] Members can register their shelter and RV details
- [ ] Members can be grouped into shared shelters
- [ ] Administrators can see the camp's total space and power requirements
- [ ] Administrators can scan census, power, and shelter rollups from a sticky index without scrolling through every table
- [ ] Vehicle passes can be tracked against camp allocation
- [ ] Camps can maintain a shared packing list with member claims
- [ ] Members can mark packing items as camp-provided (`camp has`) without implying personal ownership
- [ ] Members can keep a personal note on an item without changing the shared item description
- [ ] New camps see the shared packing base on the member packing page, not an empty camp copy
- [ ] Camp-owned inventory can be tracked across years
- [ ] Camps can define named services and link shift types, inventory items, and tasks to them

## Related

- [Project Intent](project-intent.md)
- [Feature: Reporting and Audit](feature-reporting-and-audit.md)
- [Feature: Member Groups](feature-member-groups.md)
- [Feature: AI Agent Access](feature-ai-agent-access.md)
- [Decision: Packing status includes camp_has](../decisions/016-packing-status-camp-has.md)
- [Decision: Packing item placements](../decisions/017-packing-item-placements.md)
- [Decision: Camp services are org-scoped](../decisions/021-camp-services.md)
- [Decision: Member packing notes live on packing_item_status](../decisions/022-packing-status-member-notes.md)
- [Pattern: Org-Scoped Query](../knowledge/patterns/org-scoped-query.md)
- Developer guide: [`docs/guides/mcp-packing-tools.md`](../../docs/guides/mcp-packing-tools.md)

## Status
- **Created**: 2026-07-29 (Phase: Intent)
- **Updated**: 2026-08-18 (portal packing uses the composed list; member notes on status)
- **Status**: Active (already implemented)
