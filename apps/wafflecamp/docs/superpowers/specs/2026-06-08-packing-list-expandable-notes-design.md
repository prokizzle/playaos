# Expandable Packing List Notes

**Date:** 2026-06-08
**Status:** approved

## Problem

The Notes column on the member packing list renders with `max-w-[200px] truncate`. Notes are admin-written, paragraph-length practical tips. Members have no way to read truncated notes.

## Design

### Behavior

- Notes ≤ 120 chars render inline with no truncation
- Notes > 120 chars truncate with `…` and a clickable `more` link
- Tap the note cell to toggle inline expansion below the item row
- Tap again (or tap another note) collapses the previous and expands the new one
- Empty notes render `-` with no interactivity

### Visual treatment

**Collapsed (> 120 chars):**
```html
<td class="max-w-[200px] truncate text-xs text-base-content/70 cursor-pointer">
  Rental vehicle companies have limitations around Burning Man & the ones that…
  <span class="link ml-1 text-xs">more</span>
</td>
```

**Expanded — full-width sub-row inserted below the item row:**
```html
<tr>
  <td colspan="4" class="bg-base-200 p-3 text-sm text-base-content/80 rounded">
    Rental vehicle companies have limitations around Burning Man & the ones
    that allow it get booked up very early in the spring so plan ahead of renting
  </td>
</tr>
```

### State

- `useState<string | null>(null)` tracking the expanded item ID
- Clicking a different note swaps expansion
- Clicking the currently-expanded note collapses it
- No animation — instant show/hide

### Edge cases

- Notes ≤ 120: render full text, no click handler, no `more` cue
- Notes > 120: truncate + `more` link
- Notes null/empty: render `-`, no click handler
- Only one note expanded at a time

### Component

Modify `PackingList` in `src/app/(portal)/member/packing/packing-list.tsx`:
- Add `expandedNoteId` state
- Replace the static notes `<td>` with a conditional render
- Sub-row uses `colSpan={4}` to span full table width

### Test plan

- [ ] Renders note inline when ≤ 120 chars
- [ ] Renders truncated + `more` when > 120 chars
- [ ] Click "more" → expands sub-row with full text
- [ ] Click expanded note → collapses
- [ ] Clicking different note swaps to the new one
- [ ] Empty/null notes show `-` with no interactivity
- [ ] Existing status-change and custom-item interactions unaffected
