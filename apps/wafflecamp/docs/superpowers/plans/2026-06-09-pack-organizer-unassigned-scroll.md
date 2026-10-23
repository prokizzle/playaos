# Pack Organizer Unassigned Scroll Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Constrain pack-organizer Unassigned Items list to a fixed max-height scrollable container so the My Bins CRUD section stays visible without scrolling past the items list.

**Architecture:** Single-file UI change. Wrap the rendered `<ul>` in `pack-organizer-list.tsx` with a `<div className="max-h-[480px] overflow-y-auto">`. Search input, error alert, and section header remain outside the scroll container (existing sibling `border-b` div) so they stay visible. Empty-state branch unchanged.

**Tech Stack:** Next.js App Router, React, Tailwind, DaisyUI, Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-06-09-pack-organizer-unassigned-scroll-design.md`

---

## File Structure

- Modify: `src/app/(portal)/member/pack-organizer/pack-organizer-list.tsx`
  - Wrap list-rendering branch (`<ul>...</ul>`) inside `<div className="max-h-[480px] overflow-y-auto">`.
  - Empty-state branch untouched.
- Modify: `src/app/(portal)/member/pack-organizer/pack-organizer-list.test.tsx`
  - Add test asserting scroll wrapper present + classes when items populated.
  - Add test asserting wrapper absent on empty state.

No new files. No actions.ts changes. No DB changes.

---

### Task 1: Add failing tests for scroll wrapper

**Files:**
- Test: `src/app/(portal)/member/pack-organizer/pack-organizer-list.test.tsx`

- [ ] **Step 1: Add the two new tests at the bottom of the existing `describe` block**

Open `src/app/(portal)/member/pack-organizer/pack-organizer-list.test.tsx`. Inside the `describe("PackOrganizerList", () => { ... })` block, AFTER the last existing `it(...)` block (the "shows assign button on unassigned items when bins exist" test on line 137-149), add:

```tsx
  it("wraps unassigned items in fixed-height scrollable container", () => {
    const { container } = render(
      <PackOrganizerList
        bins={bins}
        unassignedItems={unassignedItems}
        totalPackableItems={6}
        assignedCount={3}
        actions={mockActions}
      />,
    );

    const list = screen.getByText("Socks").closest("ul");
    expect(list).not.toBeNull();
    const scrollWrapper = list?.parentElement;
    expect(scrollWrapper).not.toBeNull();
    expect(scrollWrapper?.className).toContain("overflow-y-auto");
    expect(scrollWrapper?.className).toContain("max-h-[480px]");
  });

  it("does not render scroll wrapper when unassigned list empty", () => {
    render(
      <PackOrganizerList
        bins={bins}
        unassignedItems={[]}
        totalPackableItems={3}
        assignedCount={3}
        actions={mockActions}
      />,
    );

    expect(screen.queryByRole("list")).toBeNull();
    expect(screen.getByText("All items assigned to bins!")).toBeInTheDocument();
  });
```

- [ ] **Step 2: Run the new tests and verify they fail**

Run:

```bash
pnpm test -- pack-organizer-list.test.tsx
```

Expected: the two new tests FAIL. The "wraps unassigned items in fixed-height scrollable container" test fails because `list.parentElement` is the card div, not a scroll wrapper, and its className will not contain `overflow-y-auto`. The empty-state test should already pass (no `<ul>` rendered when empty) — that's fine, leave it.

Existing tests should continue to PASS.

- [ ] **Step 3: Commit the failing test**

```bash
git add src/app/(portal)/member/pack-organizer/pack-organizer-list.test.tsx
git commit -m "test(pack-organizer): assert scroll wrapper on unassigned items list"
```

---

### Task 2: Implement scroll wrapper

**Files:**
- Modify: `src/app/(portal)/member/pack-organizer/pack-organizer-list.tsx:130-181`

- [ ] **Step 1: Wrap the `<ul>` in scroll container**

Open `src/app/(portal)/member/pack-organizer/pack-organizer-list.tsx`. Find the conditional block starting at the line that reads:

```tsx
        {filteredUnassigned.length === 0 ? (
```

Replace the entire conditional (from `{filteredUnassigned.length === 0 ? (` through the closing `)}` of the ternary, which is the last line before the `</div>` that closes the Unassigned Items card) with:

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
                <li
                  key={`${item.isCustom ? "custom" : "default"}-${item.id}`}
                  className="flex items-center gap-3 px-4 py-3"
                >
                  {item.priority && PRIORITY_BADGES[item.priority] && (
                    <span className={`badge badge-sm ${PRIORITY_BADGES[item.priority].class}`}>
                      {PRIORITY_BADGES[item.priority].label}
                    </span>
                  )}
                  <span className="flex-1">{item.name}</span>
                  {bins.length > 0 ? (
                    assigningItemId === item.id ? (
                      <div className="flex items-center gap-1">
                        {bins.map((bin) => (
                          <button
                            key={bin.id}
                            type="button"
                            className="btn btn-xs btn-outline"
                            disabled={isPending}
                            onClick={() => handleAssign(bin.id, item.id, item.isCustom, item.name)}
                          >
                            {bin.name}
                          </button>
                        ))}
                        <button type="button" className="btn btn-xs btn-ghost" onClick={() => setAssigningItemId(null)}>
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-xs btn-outline"
                        disabled={isPending}
                        onClick={() => setAssigningItemId(item.id)}
                      >
                        Assign
                      </button>
                    )
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        )}
```

The only structural change: a new `<div className="max-h-[480px] overflow-y-auto">` wraps the existing `<ul>` in the truthy branch. Empty-state branch and `<li>` contents are unchanged from the existing code — they are repeated above so the engineer does not need to read the previous version.

- [ ] **Step 2: Run the test file and verify all tests pass**

Run:

```bash
pnpm test -- pack-organizer-list.test.tsx
```

Expected: all existing tests PASS and the two new tests PASS.

- [ ] **Step 3: Run Biome to verify formatting**

Run:

```bash
npx biome check src/app/\(portal\)/member/pack-organizer/pack-organizer-list.tsx
```

Expected: no diagnostics. If Biome reports issues, run `npx biome check --write src/app/\(portal\)/member/pack-organizer/pack-organizer-list.tsx` and re-run tests.

- [ ] **Step 4: Commit the implementation**

```bash
git add src/app/(portal)/member/pack-organizer/pack-organizer-list.tsx
git commit -m "fix(pack-organizer): scroll-cap unassigned items list at 480px"
```

---

### Task 3: Manual verification + push

- [ ] **Step 1: Run dev server and smoke-test**

Run:

```bash
pnpm dev
```

Open `http://localhost:3000/member/pack-organizer` while signed in as a test member. Verify:

1. With many unassigned items: list scrolls inside the card, search/header stay fixed above scroll region, My Bins section visible below without scrolling the page.
2. With zero unassigned items: empty-state message renders, no scroll container.
3. Assign flow still works (click Assign → click bin → item moves).

If any check fails, STOP and report. Do not push.

- [ ] **Step 2: Stop dev server, push branch**

```bash
git push -u origin fix/pack-organizer-unassigned-scroll
```

- [ ] **Step 3: Open PR**

Use `gh pr create --base main` with title `fix(pack-organizer): scroll-cap unassigned items list` and a body that links the spec at `docs/superpowers/specs/2026-06-09-pack-organizer-unassigned-scroll-design.md` and lists the manual verification steps from Step 1.

---

## Self-Review

1. **Spec coverage:**
   - Solution (max-h-[480px] + overflow-y-auto wrapper) → Task 2 Step 1.
   - Tests (scroll wrapper assertion + empty-state no-wrapper) → Task 1 Step 1.
   - Empty-state unwrapped → Task 2 Step 1 ternary preserves card-body branch.
   - Search/header outside scroll → unchanged sibling `border-b` block (lines 110-129 above the ternary) untouched.

2. **Placeholder scan:** None. All code blocks complete. All commands explicit.

3. **Type consistency:** Test uses existing `PackOrganizerListActions` type + `bins` / `unassignedItems` fixtures already in the test file. Component code repeats the existing `<li>` body verbatim — no new types.
