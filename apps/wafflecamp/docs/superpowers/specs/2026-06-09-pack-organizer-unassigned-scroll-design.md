# Pack Organizer: Scrollable Unassigned Items

## Problem

Member pack organizer page (`/member/pack-organizer`) renders Unassigned Items list above My Bins section. When unassigned list is long, bin CRUD (create button, bin cards, delete actions) pushed below fold. User must scroll past unassigned list to manage bins.

## Solution

Constrain unassigned-items list to `max-h-[480px]` with `overflow-y-auto`. Search input, error alert, and section header stay outside scroll container so they remain visible while scrolling items.

## Scope

Single file: `src/app/(portal)/member/pack-organizer/pack-organizer-list.tsx`

## Change

Wrap list-rendering branch (current lines ~137-180) in scrollable container:

```tsx
{filteredUnassigned.length === 0 ? (
  <div className="card-body text-center">
    <p className="text-base-content/60">
      {unassignedItems.length === 0 ? "All items assigned to bins!" : "No items match your search"}
    </p>
  </div>
) : (
  <div className="max-h-[480px] overflow-y-auto">
    <ul className="divide-y divide-base-300">
      {filteredUnassigned.map((item) => (
        // existing <li> unchanged
      ))}
    </ul>
  </div>
)}
```

## Decisions

- **480px max-height**: ~8 rows visible. Bin CRUD reachable on typical laptop without scrolling.
- **Wrap div, not ul**: keeps `divide-y` styling intact, avoids edge cases with list semantics + scroll.
- **Empty state unwrapped**: short content, no scroll needed.
- **Search/header outside scroll**: already in separate `border-b` sibling container, stays sticky-by-position.

## Test

Extend `pack-organizer-list.test.tsx`:

- Assert scroll container present (`overflow-y-auto` + `max-h-[480px]`) when `unassignedItems` populated.
- Assert no scroll wrapper when list empty.

No existing test assertions change.

## Risks

- **Mobile**: 480px max-h still scrollable on small viewports. No regression.
- **A11y**: native overflow scroll → keyboard scrollable + screen-reader announces scroll region. No extra ARIA needed.
- **Visual**: scrollbar inside card. Acceptable per existing card patterns elsewhere in app.

## Out of Scope

- Bin section relayout, sticky headers, virtualized lists, persistent scroll position.
