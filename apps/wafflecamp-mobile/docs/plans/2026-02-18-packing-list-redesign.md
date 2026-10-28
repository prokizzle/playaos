# Packing List Redesign

## Problem

The current packing list uses flat rows with multiple badges (priority + status) that compress item descriptions and create a cluttered UI. Status badges are tappable (via ActionSheet) but priority badges are static — this inconsistency confuses users. Notes are not displayed at all despite being seeded in the database.

## Design

### Card Layout (All Items Tab)

Each packing item renders as a full `WaffleCard` containing:

- **Priority badge** (top-left, static): colored chip showing Must Have / Nice to Have / Optional. N/A items show no badge.
- **SegmentedControl** (top-right, interactive): 4 segments — Review | Camp Has | Have | Need. Replaces the ActionSheet for status changes.
- **Item name**: bold text below the badge row.
- **Notes**: if present, shown with 2-line truncation and a "Show more" toggle to expand. Notes can be paragraph-length.
- **Packed checkbox**: appears only when status is `Have`. Checking it marks the item packed.
- **Packed visual**: when packed, the card gets `opacity: 0.5`, name gets strikethrough, and a green checkmark icon appears next to the name. Controls remain interactive to allow undo.

### Status Flow

- SegmentedControl drives status directly — tap a segment, status updates immediately via `updatePackingStatus` mutation.
- "Packed" is a checkbox, not a segment. It only appears when status is `Have`.
- Switching away from `Have` auto-unsets packed.

### Tab Structure

Two tabs at the top of the screen via RNUI `SegmentedControl`:

1. **All Items** — current SectionList grouped by category. Each item is a card as described above.
2. **Need List (N)** — filtered shopping checklist. Badge shows count of items with status `need`.

### Need List Cards

Simplified card layout optimized for shopping:

- **Checkbox** (left): tapping transitions the item from Need → Have (removes it from the list).
- **Item name**: bold text.
- **Subtitle**: category + priority (e.g., "Shelter · Must Have").
- **Chevron** (right, if notes exist): expands to show full note text below. Chevron rotates when open.

### Visual Design

Priority badge colors:
- Must Have: `waffleError` red background, white text
- Nice to Have: `wafflePrimary` amber background, dark text
- Optional: `gray-200` background, gray text
- N/A: hidden

Packed state: `opacity: 0.5` + `textDecorationLine: 'strikethrough'` + green `waffleSuccess` checkmark icon.

Need List checkbox animation: brief green flash on the card background before the item leaves the list.

### Data & State

No new stores, queries, or API changes. Existing hooks (`packingItems`, `memberStatuses`, `updatePackingStatus`) cover all needs.

New local state:
- `activeTab: 'all' | 'need'` (default `'all'`)
- `expandedNotes: Set<string>` — tracks which item IDs have notes expanded

Need List is derived via `useMemo`: filter `memberStatuses` where `status === 'need'`, join with `packingItems` for display data. Count drives the tab badge number.

### Components

| Component | New/Edit | Notes |
|-----------|----------|-------|
| `app/(member)/(tabs)/packing.tsx` | Edit | Add tabs, swap rows for cards |
| `components/packing-item-card.tsx` | New | Card with SegmentedControl, notes, packed checkbox |
| `components/need-list-card.tsx` | New | Simplified shopping checklist card |

No changes to types, hooks, queries, or stores.
