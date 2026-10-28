# Architecture Decision Records

This directory contains Architecture Decision Records (ADRs) for the Waffles & House mobile app.
Each ADR captures a significant architectural choice along with the alternatives considered and
the consequences. ADRs are intended to be read in 2 minutes or less.

See `template.md` for the format used by all entries.

## Index

| ADR | Title | Status | Date |
|-----|-------|--------|------|
| [0001](0001-two-pr-shipping-pattern.md) | Foundation PR → Journey PR shipping pattern | accepted | 2026-05-18 |
| [0002](0002-wizard-step-model.md) | Wizard step model — Easy → Story → Easy (6 steps) | accepted | 2026-05-18 |
| [0003](0003-mapbox-major-metros.md) | City autocomplete via Mapbox, hard-restricted to MAJOR_METROS | superseded by ADR-0005 | 2026-05-18 |
| [0004](0004-md3-dark-mode-tokens.md) | All new components use MD3 theme tokens; no hardcoded hex | accepted | 2026-05-18 |
| [0005](0005-free-form-city-autocomplete.md) | City field is free-form Mapbox autocomplete, not MAJOR_METROS-restricted | accepted | 2026-05-18 |

| [0006](0006-bound-profile-replay.md) | Bound profile API saves and offline replay | accepted | 2026-10-09 |

| [0007](0007-pending-edit-recovery.md) | Manual recovery of pending edits | accepted | 2026-10-09 |

| [0008](0008-shift-api-reads.md) | Shift reads through the member API | accepted | 2026-10-09 |
| [0009](0009-directory-api-reads.md) | Safe directory API reads | accepted | 2026-10-10 |

| [0010](0010-inbox-api-reads-and-receipts.md) | Inbox API reads and selective receipts | accepted | 2026-10-10 |

| [0011](0011-camp-dates-api.md) | Camp dates through the member API | accepted | 2026-10-10 |

| [0012](0012-home-status-and-refresh.md) | Honest Home status and coordinated refresh | accepted | 2026-10-11 |

| [0013](0013-home-briefing-hierarchy.md) | Home briefing hierarchy | accepted | 2026-10-11 |

| [0014](0014-home-upcoming-camp-dates.md) | Upcoming camp dates on Home | accepted | 2026-10-11 |

| [0015](0015-dashboard-api-adoption.md) | Dashboard API adoption | accepted | 2026-10-11 |

| [0016](0016-remaining-member-api-boundaries.md) | Remaining member API boundaries | accepted | 2026-10-12 |

## When to add an ADR

Capture a decision as an ADR when:
- The choice will affect future maintainers — they'll wonder why
- There were real alternatives with meaningful trade-offs
- The decision adds a vendor dependency, a new pattern, or a new constraint
- Reversing the decision later would require significant rework

Skip ADRs for variable naming, formatting, or single-file refactors.

## Status lifecycle

```text
proposed → accepted → [deprecated | superseded by ADR-NNNN]
```

When superseding an ADR, link the replacement in the old ADR's status line and update the
new ADR's "Context" section to reference what it replaces.
