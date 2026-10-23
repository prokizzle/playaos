# Expandable Packing List Notes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add click-to-expand behavior to truncated packing list notes so members can read full admin-written notes.

**Architecture:** Add `expandedNoteId` state to `PackingList` component. Replace the static `<td>` with a conditional: truncated "more" link when > 120 chars, clickable toggle, and a `colSpan={4}` sub-row for the full text. Single-file change to an existing client component.

**Tech Stack:** React 19, TypeScript, Testing Library, Vitest, DaisyUI/Tailwind

---

## File Structure

| Action | File | Purpose |
|--------|------|---------|
| Create | `src/app/(portal)/member/packing/packing-list.test.tsx` | Tests for expandable notes behavior |
| Modify | `src/app/(portal)/member/packing/packing-list.tsx` | Add `expandedNoteId` state, conditional notes cell, sub-row |

---

### Task 1: Write tests for expandable notes

**Files:**
- Create: `src/app/(portal)/member/packing/packing-list.test.tsx`

- [ ] **Step 1: Create test file with scaffolding**

```tsx
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { PackingList } from "./packing-list";
import type { PackingListActions } from "./packing-list";

const mockActions: PackingListActions = {
  updateItemStatus: vi.fn().mockResolvedValue({ success: true }),
  addCustomItem: vi.fn().mockResolvedValue({ success: true }),
  deleteCustomItem: vi.fn().mockResolvedValue({ success: true }),
};

const categories = [
  { id: "cat-1", name: "Clothing", sort_order: 1 },
  { id: "cat-2", name: "Gear", sort_order: 2 },
];

const makeItems = (overrides: Array<Partial<{ notes: string | null; name: string; status: string }>> = []) =>
  [
    {
      id: "item-1",
      category_id: "cat-1",
      name: "Socks",
      priority: "must",
      notes: null,
      sort_order: 1,
      status: "review",
      isCustom: false,
    },
    {
      id: "item-2",
      category_id: "cat-1",
      name: "Jacket",
      priority: "nice",
      notes: "Bring a warm one",
      sort_order: 2,
      status: "have",
      isCustom: false,
    },
    {
      id: "item-3",
      category_id: "cat-2",
      name: "Tent",
      priority: "must",
      notes: "Rental vehicle companies have limitations around Burning Man & the ones that allow it get booked up very early in the spring so plan ahead of renting",
      sort_order: 1,
      status: "need",
      isCustom: false,
    },
  ].map((item, i) => ({ ...item, ...(overrides[i] ?? {}) }));
```

- [ ] **Step 2: Add test — renders "-" for null notes with no interactivity**

```tsx
describe("PackingList notes", () => {
  it('renders "-" for null notes with no interactivity', () => {
    const items = makeItems();
    render(<PackingList categories={categories} items={items} actions={mockActions} />);

    const nullNoteCell = screen.getAllByText("-")[0];
    expect(nullNoteCell).toBeInTheDocument();
    expect(nullNoteCell.closest("td")).not.toHaveClass("cursor-pointer");
  });
```

- [ ] **Step 3: Add test — renders short notes inline without truncation**

```tsx
  it("renders short notes inline without truncation or more link", () => {
    const items = makeItems();
    render(<PackingList categories={categories} items={items} actions={mockActions} />);

    expect(screen.getByText("Bring a warm one")).toBeInTheDocument();
    expect(screen.queryByText("more")).not.toBeInTheDocument();
  });
```

- [ ] **Step 4: Add test — truncates long notes with "more" link**

```tsx
  it('truncates long notes with "more" link', () => {
    const items = makeItems();
    render(<PackingList categories={categories} items={items} actions={mockActions} />);

    const noteCell = screen.getByText(/Rental vehicle companies/i);
    expect(noteCell.closest("td")).toHaveClass("truncate");
    expect(screen.getByText("more")).toBeInTheDocument();
  });
```

- [ ] **Step 5: Add test — clicking "more" expands the note**

```tsx
  it('clicking "more" expands the full note below the item row', async () => {
    const items = makeItems();
    render(<PackingList categories={categories} items={items} actions={mockActions} />);

    fireEvent.click(screen.getByText("more"));

    // Full note should now be visible without truncation
    const fullNote = screen.getByText(
      "Rental vehicle companies have limitations around Burning Man & the ones that allow it get booked up very early in the spring so plan ahead of renting",
    );
    expect(fullNote).toBeInTheDocument();
    expect(fullNote.closest("td")).toHaveAttribute("colspan", "4");
  });
```

- [ ] **Step 6: Add test — clicking expanded note collapses it**

```tsx
  it("clicking the expanded note collapses it", async () => {
    const items = makeItems();
    render(<PackingList categories={categories} items={items} actions={mockActions} />);

    fireEvent.click(screen.getByText("more"));
    expect(
      screen.getByText(/Rental vehicle companies have limitations around Burning Man/),
    ).toBeInTheDocument();

    // Click the note cell to collapse
    fireEvent.click(screen.getByText(/Rental vehicle companies have limitations around Burning Man/));
    // The full text should no longer be visible (only truncated + more)
    expect(screen.getByText("more")).toBeInTheDocument();
  });
```

- [ ] **Step 7: Add test — clicking a different note swaps expansion**

```tsx
  it("clicking a different note collapses the first and expands the new one", async () => {
    const items = makeItems([
      {},
      {},
      {},
      {
        id: "item-4",
        category_id: "cat-2",
        name: "Stove",
        priority: "must",
        notes: "Propane canisters are provided by camp. Bring your own stove attachment if you have one",
        sort_order: 2,
        status: "need",
        isCustom: false,
      },
    ]);
    render(<PackingList categories={categories} items={items} actions={mockActions} />);

    // Expand first long note
    const moreLinks = screen.getAllByText("more");
    fireEvent.click(moreLinks[0]);
    expect(
      screen.getByText(/Rental vehicle companies have limitations/),
    ).toBeInTheDocument();

    // Click second long note
    fireEvent.click(moreLinks[1]);
    // Second note should be expanded
    expect(
      screen.getByText(/Propane canisters are provided by camp/),
    ).toBeInTheDocument();
    // First note should be collapsed back
    expect(screen.getAllByText("more")).toHaveLength(2);
  });
```

- [ ] **Step 8: Add test — status buttons still work after notes change**

```tsx
  it("status change buttons still work with notes expansion", async () => {
    const items = makeItems();
    render(<PackingList categories={categories} items={items} actions={mockActions} />);

    // Expand a note first
    fireEvent.click(screen.getByText("more"));

    // Click a status button
    const packedButton = screen.getAllByText("Packed")[0];
    fireEvent.click(packedButton);

    expect(mockActions.updateItemStatus).toHaveBeenCalledWith("item-1", "packed", false);
  });
});

// Run: npx vitest run src/app/(portal)/member/packing/packing-list.test.tsx --reporter=verbose
// Expected: 7 tests FAIL (component doesn't have expandable notes yet)
```

- [ ] **Step 9: Run tests to verify they fail**

```bash
npx vitest run src/app/(portal)/member/packing/packing-list.test.tsx --reporter=verbose
```

Expected: FAIL with errors about missing `more` text, missing colSpan sub-rows, etc.

- [ ] **Step 10: Commit tests**

```bash
git add src/app/(portal)/member/packing/packing-list.test.tsx
git commit -m "test: add expandable notes tests for packing list"
```

---

### Task 2: Implement expandable notes

**Files:**
- Modify: `src/app/(portal)/member/packing/packing-list.tsx:55,232`

- [ ] **Step 1: Add `expandedNoteId` state**

At line 59 (after `pendingItems` state), add:

```tsx
const [expandedNoteId, setExpandedNoteId] = useState<string | null>(null);
```

- [ ] **Step 2: Replace the notes `<td>` with conditional render**

Replace line 232:
```tsx
<td className="max-w-[200px] truncate text-base-content/70 text-xs">{item.notes || "-"}</td>
```

With:

```tsx
<td
  className={`text-base-content/70 text-xs ${isLongNote ? "max-w-[200px] truncate cursor-pointer" : ""}`}
  onClick={isLongNote ? () => setExpandedNoteId(expandedNoteId === item.id ? null : item.id) : undefined}
  role={isLongNote ? "button" : undefined}
  tabIndex={isLongNote ? 0 : undefined}
  onKeyDown={isLongNote ? (e) => { if (e.key === "Enter" || e.key === " ") setExpandedNoteId(expandedNoteId === item.id ? null : item.id); } : undefined}
>
  {!item.notes ? "-" : isLongNote ? (
    <>
      {item.notes.slice(0, TRUNCATE_AT)}…
      <span className="link ml-1 text-xs">more</span>
    </>
  ) : (
    item.notes
  )}
</td>
```

- [ ] **Step 3: Add truncation constant and helper at the top of the component**

At line 55 (inside the `PackingList` function), before the return:

```tsx
const TRUNCATE_AT = 120;
const getIsLongNote = (notes: string | null): boolean =>
  notes !== null && notes.length > TRUNCATE_AT;
```

- [ ] **Step 4: Insert expanded sub-row after each item row**

After the closing `</tr>` of the item row (around line 249, before the `</tbody>`), add:

```tsx
{expandedNoteId === item.id && item.notes && (
  <tr key={`${item.id}-notes-expanded`}>
    <td colSpan={4} className="bg-base-200 p-3 text-sm text-base-content/80 rounded">
      {item.notes}
    </td>
  </tr>
)}
```

- [ ] **Step 5: Use the helper in the item row's notes cell**

Update the conditional in the notes `<td>` to use `getIsLongNote`:

```tsx
const isLongNote = getIsLongNote(item.notes);
```

(Place this line inside the `.map()` callback, before the return JSX.)

- [ ] **Step 6: Run tests to verify they pass**

```bash
npx vitest run src/app/(portal)/member/packing/packing-list.test.tsx --reporter=verbose
```

Expected: all 7 tests PASS

- [ ] **Step 7: Run existing tests to verify no regressions**

```bash
npx vitest run src/app/ --reporter=verbose 2>&1 | grep -E "FAIL|Tests"
```

Expected: no unexpected failures

- [ ] **Step 8: Commit implementation**

```bash
git add src/app/(portal)/member/packing/packing-list.tsx
git commit -m "feat: expandable notes on member packing list"
```
