# One Component Per File Refactor

## Problem

The codebase has 28 files violating one-component-per-file organization. Seven files exceed 500 lines. Five components are copy-pasted across multiple files. The admin dashboard alone packs 15 internal components into 750 lines.

## Scope

Full strict enforcement: extract every inline sub-component into its own file. Exception: tightly related small variant groups in `components/ui/` (e.g., `waffle-alert.tsx` with EmptyState + ErrorState + LoadingState) stay grouped.

## Directory Structure

Extracted components live in domain directories mirroring the route structure:

```
components/
├── ui/                              # Shared primitives
│   ├── section-card.tsx             # Deduplicated Section/SectionHeader (3 copies)
│   ├── waffle-chip-select.tsx       # Deduplicated ChipSelect (3 copies)
│   ├── waffle-toggle-row.tsx        # From edit.tsx
│   └── yes-no-chips.tsx             # From application/index.tsx
├── admin/
│   ├── dashboard/
│   │   ├── hero-stats-row.tsx
│   │   ├── alerts-tray.tsx
│   │   ├── application-pipeline.tsx
│   │   ├── upcoming-tasks-section.tsx
│   │   ├── interviewer-section.tsx
│   │   ├── inventory-section.tsx
│   │   ├── failed-sections-banner.tsx
│   │   └── member-view-card.tsx
│   ├── task-row.tsx                 # Deduplicated (dashboard + tasks)
│   ├── workload-row.tsx             # Deduplicated (dashboard + interviewers)
│   ├── application-row.tsx
│   ├── inventory-row.tsx
│   ├── inventory-summary-stats.tsx
│   ├── audit-banner.tsx
│   ├── shopping-banner.tsx
│   ├── audit-form-modal.tsx
│   ├── audit-history-card.tsx
│   ├── audit-item-row.tsx
│   ├── location-section.tsx
│   └── shopping-item-row.tsx
├── applicant/
│   └── application/
│       ├── step-info.tsx
│       ├── step-background.tsx
│       ├── step-camp.tsx
│       ├── step-participate.tsx
│       ├── step-review.tsx
│       ├── review-summary.tsx
│       └── chip-group.tsx
├── member/
│   ├── dashboard/
│   │   ├── peeking-cat.tsx
│   │   ├── payment-progress-bar.tsx
│   │   ├── readiness-bar.tsx
│   │   ├── checklist-item.tsx
│   │   └── section-error.tsx
│   ├── profile/
│   │   ├── profile-screen-content.tsx
│   │   ├── dietary-chips.tsx
│   │   └── transport-chip-select.tsx
│   ├── directory/
│   │   ├── member-row.tsx
│   │   ├── directory-header.tsx
│   │   ├── search-input.tsx
│   │   ├── directory-filters-bar.tsx
│   │   └── member-list.tsx
│   ├── shift-row.tsx
│   ├── document-row.tsx
│   └── requirement-card.tsx
├── dues/
│   ├── overview-step.tsx
│   ├── tier-intro-step.tsx
│   ├── select-tier-step.tsx
│   ├── payment-step.tsx
│   └── confirmation-step.tsx
├── auth-gate.tsx                    # From _layout.tsx
└── onboarding/                      # Existing — refactored to use shared ChipSelect
```

Shared utility `getGreeting()` moves to `lib/utils.ts`.

## Naming Convention

- Filenames: kebab-case (e.g., `hero-stats-row.tsx`)
- Exports: PascalCase, one default export per file
- Props types: colocated in same file as component

## Phases

### Phase 1 — Deduplicate shared components

Extract the 5 copy-pasted components into shared locations. All subsequent phases consume these.

| Component | Current locations | Target |
|---|---|---|
| Section/SectionHeader | `application/index.tsx`, `edit.tsx`, `profile.tsx` | `components/ui/section-card.tsx` |
| ChipSelect | `edit.tsx`, `profile-completion-gate.tsx`, `application/index.tsx` (as ChipGroup) | `components/ui/waffle-chip-select.tsx` |
| TaskRow | `admin/dashboard.tsx`, `admin/tasks.tsx` | `components/admin/task-row.tsx` |
| WorkloadRow | `admin/dashboard.tsx`, `admin/interviewers.tsx` | `components/admin/workload-row.tsx` |
| getGreeting() | `admin/dashboard.tsx`, `member/dashboard.tsx` | `lib/utils.ts` |

### Phase 2 — Break up 7 largest files (500+ lines)

| File | Lines | Internal components | After |
|---|---|---|---|
| `admin/(tabs)/dashboard.tsx` | 750 | 15 | 1 |
| `member/profile/edit.tsx` | 910 | 5 | 1 |
| `member/(tabs)/dashboard.tsx` | 784 | 5 | 1 |
| `applicant/application/index.tsx` | 680 | 10 | 1 |
| `member/pay-dues.tsx` | 651 | 5 | 1 |
| `admin/inventory-item/[id].tsx` | 652 | 3 | 1 |
| `admin/(tabs)/inventory.tsx` | 556 | 5 | 1 |

### Phase 3 — Extract from remaining 14 files

Smaller screens with 1-2 internal sub-components each. Mechanical extraction + import.

Files: `profile.tsx`, `directory.tsx`, `profile-completion-gate.tsx`, `inventory-audit.tsx`, `shopping-list.tsx`, `shifts.tsx`, `documents.tsx`, `applications.tsx`, `tasks.tsx`, `interviewers.tsx`, `onboarding/index.tsx`, `packing.tsx`, `_layout.tsx`, `(member)/_layout.tsx`.

## Rules

- Pure mechanical extraction — no logic, style, or behavior changes
- Props types colocated with component
- Shared types stay in `types/`
- Run `npm run lint:fix` + `npm test` after each phase
- Each phase is a separate commit for independent rollback

## What We're NOT Changing

- No component renaming (except deduplication)
- No refactoring of component logic or props
- No changes to hooks, stores, or data layer
- No style changes
- No new abstractions beyond deduplication
