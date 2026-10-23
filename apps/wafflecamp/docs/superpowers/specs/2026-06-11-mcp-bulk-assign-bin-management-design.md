# MCP: Bulk Assign + Bin Management (V2)

## Problem

V1 of the Waffles & House MCP server (PR #466) shipped a single-item `assign_item_to_bin` tool but no way to:

- Batch assignments. ChatGPT must call the tool N times to sort 30 items into bins. Slow round-trip count, model burns tokens narrating each call.
- Delete, rename, or merge bins. Once a bin exists, members are stuck with it. The portal supports these; the MCP doesn't. Real-world feedback from a ChatGPT sort session: "the app lets me create bins and assign items, but I don't currently have a delete/rename/merge-bin action, so I wouldn't create more app bins right now."

V2 adds 4 new MCP tools to close the gap.

## Scope

- 4 new oauth2 tools: `bulk_assign_items_to_bins`, `delete_bin`, `rename_bin`, `merge_bins`.
- Refactor: extract per-pair assign logic into a shared helper consumed by both the single-item and bulk-assign tools.
- No schema changes — all operations work on existing `pack_bins` / `pack_bin_items` tables.
- No new auth flow — reuses the existing `withMcpAuth` Bearer-token wiring.

Out of scope: capacity / size metadata on bins (would require a schema change; user can convey via conversation), bulk rename, bulk delete, undo.

## Architecture

```
ChatGPT (Apps SDK)
   ↓ POST /api/mcp  (Streamable HTTP, JSON-RPC 2.0)
   ↓ Authorization: Bearer <Supabase access token>
Next.js App
   ↓ verifyToken → createUserSupabaseClient(token)
   ↓ register(server) for each new tool
Supabase Postgres (RLS scopes pack_bins + pack_bin_items to auth.uid())
```

All 4 tools are oauth2. They reuse `requireAuthInfo` / `getAuthContext` / `throwSupabaseError` / `getDefaultCampYear`. Year auto-derived server-side.

## Tools

### `bulk_assign_items_to_bins`

**Input:**
```ts
{
  assignments: z.array(z.object({
    bin_id: z.string().uuid(),
    item_id: z.string().uuid(),
    is_custom: z.boolean(),
  })).min(1).max(100)
}
```

**Description** (LLM-facing — primes the workflow):
> Bulk-assign packing items to bins in a single call. Before calling, you should:
> 1. Call `list_my_bins` and `get_my_packing_list` to know the current state.
> 2. Ask the user about their physical packing constraints — how many real bins / totes / suitcases they have and the rough capacity / category of each. App bins are *categories* the user sorts mentally; the user may consolidate multiple app bins into one physical container.
> 3. Confirm the sort plan with the user before calling this tool.
>
> Partial success per row — read `results[]` and report any `status: "error"` rows back to the user.

**Output:**
```ts
{
  succeeded: number,
  failed: number,
  deduped: number,          // how many input entries were dropped as last-wins duplicates
  results: Array<{
    bin_id: string,
    item_id: string,
    is_custom: boolean,
    status: "ok" | "error",
    bin_item_id?: string,    // present on ok
    bin_name?: string,       // present on ok
    error?: string,          // present on error (sanitized)
    error_code?: number,     // present on error (-32602 | -32603)
  }>
}
```

**Logic:**
1. Dedupe `assignments[]` by `(item_id, is_custom)` — last entry wins. Track dropped count.
2. `Promise.all` over deduped pairs, each calling the shared helper `assignOneItemToBin(supabase, userId, year, args)`.
3. Map results back to original caller indices so `results[]` preserves input order (dedupe trims, so original index → result index map kept during step 1).
4. Tally `succeeded` / `failed` / `deduped` for the response envelope.

**Latency budget:** N=100 × ~3 round trips × ~50ms ≈ 15s worst case, but Supabase JS multiplexes Promise.all over HTTP/2 → wall-clock typically 1-3s for N=30. ChatGPT shows "still working" indicator.

### `delete_bin` (DESTRUCTIVE)

**Input:** `{ bin_id: z.string().uuid() }`

**Description:**
> Permanently delete a pack-organizer bin. All item assignments in that bin are removed and the items return to 'unassigned'. DESTRUCTIVE — confirm with the user before calling. Present the bin name and item count so the user knows what they're losing.

**Output:** `{ deleted: true, bin_id, name }`

**Logic:**
1. `SELECT name FROM pack_bins WHERE id = ? AND user_id = ? AND year = ?` (`.maybeSingle()`). Miss → -32602 "Bin not found".
2. Cascade behavior on `pack_bin_items.bin_id` verified against migration 00279 during implementation. If FK is `ON DELETE CASCADE`, single `DELETE FROM pack_bins WHERE id = ?` suffices. Otherwise: explicit `DELETE FROM pack_bin_items WHERE bin_id = ?` first.
3. `DELETE FROM pack_bins WHERE id = ? AND user_id = ?`. RLS double-scopes.
4. Return `{ deleted: true, bin_id, name }`.

### `rename_bin`

**Input:**
```ts
{
  bin_id: z.string().uuid(),
  name: z.string().min(1).max(80),
}
```

**Description:** "Rename an existing pack-organizer bin. Idempotent — calling with the current name is a no-op."

**Output:** `{ id, name, transport_type }` (matches `create_bin` output shape).

**Logic:**
1. `name.trim()` — if blank → -32602.
2. `UPDATE pack_bins SET name = ?, updated_at = now() WHERE id = ? AND user_id = ? AND year = ? RETURNING id, name, transport_type`.
3. Zero rows → -32602 "Bin not found".
4. Return the updated row.

### `merge_bins` (DESTRUCTIVE)

**Input:**
```ts
{
  source_bin_id: z.string().uuid(),
  target_bin_id: z.string().uuid(),
}
```

**Description:**
> Move all items from source bin into target bin, then delete source. If an item happens to be in both bins, the source assignment is dropped (target wins). DESTRUCTIVE — confirm with user. Present source/target names and item counts before calling.

**Output:** `{ merged: true, source_bin_id, target_bin_id, moved_count, deduped_count }`

**Logic:**
1. Reject `source == target` → -32602.
2. Verify both bins owned by user + same year: `SELECT id, name FROM pack_bins WHERE id IN (source, target) AND user_id = ? AND year = ?`. Must return exactly 2 rows.
3. Fetch existing items in both: `SELECT id, bin_id, item_id, custom_item_id FROM pack_bin_items WHERE bin_id IN (source, target)`.
4. Compute conflicts — source rows whose `(item_id ?? custom_item_id)` already exists in target.
5. Delete the conflict rows from source: `DELETE FROM pack_bin_items WHERE id IN (conflict_ids)`. Count → `deduped_count`.
6. Move remaining source rows: `UPDATE pack_bin_items SET bin_id = target WHERE bin_id = source`. Count → `moved_count`.
7. Delete source bin: `DELETE FROM pack_bins WHERE id = source AND user_id = ?`.
8. Return the envelope.

**Atomicity caveat:** Steps 5-7 are not wrapped in a Postgres transaction. If step 6 fails after step 5 succeeds, the user loses the deduped conflict assignments without the merge completing. Mitigation: order operations so the most reversible step runs first; if step 7 fails, items still in source remain accessible. Strict atomicity would require a Postgres RPC — deferred unless a real failure surfaces.

## Shared Refactor

Extract from current `src/lib/mcp/tools/assign-item-to-bin.ts` into `src/lib/mcp/tools/_shared/bin-helpers.ts`:

```ts
export async function assignOneItemToBin(
  supabase: SupabaseClient<Database>,
  userId: string,
  year: number,
  args: { bin_id: string; item_id: string; is_custom: boolean },
): Promise<
  | { ok: true; bin_item_id: string; bin_name: string }
  | { ok: false; code: number; error: string }
>;
```

Body = the current check-then-write flow:
1. Verify bin (`maybeSingle`, scoped by user + year). Miss → `{ok:false, code:-32602}`.
2. If `is_custom`, verify custom-item ownership. Miss → `{ok:false, code:-32602}`.
3. Lookup existing `pack_bin_items` row (RLS-scoped) → UPDATE bin_id or INSERT new.
4. Return `{ok:true, bin_item_id, bin_name}`.

The existing `assign_item_to_bin` collapses to one call:

```ts
const r = await assignOneItemToBin(supabase, user.id, year, args);
if (!r.ok) throw mcpError(r.code, r.error);
return wrapStructured({ bin_item_id: r.bin_item_id, bin_id: args.bin_id, bin_name: r.bin_name });
```

The bulk tool calls the helper N times via Promise.all.

## File Structure

```
src/
├── app/
│   └── api/
│       └── mcp/
│           └── route.ts                            # unchanged
└── lib/
    └── mcp/
        ├── server.ts                               # MODIFY: register 4 new tools
        └── tools/
            ├── _shared/
            │   └── bin-helpers.ts                  # NEW: assignOneItemToBin
            ├── assign-item-to-bin.ts               # MODIFY: call helper
            ├── assign-item-to-bin.test.ts          # unchanged (tests still cover existing behavior)
            ├── bulk-assign-items-to-bins.ts        # NEW
            ├── bulk-assign-items-to-bins.test.ts   # NEW
            ├── delete-bin.ts                       # NEW
            ├── delete-bin.test.ts                  # NEW
            ├── rename-bin.ts                       # NEW
            ├── rename-bin.test.ts                  # NEW
            ├── merge-bins.ts                       # NEW
            └── merge-bins.test.ts                  # NEW

src/app/api/mcp/route.test.ts                       # MODIFY: assert new tool names in tools/list
docs/api/README.md                                  # MODIFY: append 4 new tools under the MCP section
```

## Error Codes

Reuses existing MCP error space:

| Code     | Meaning            | When                                                          |
|----------|--------------------|---------------------------------------------------------------|
| `-32001` | Unauthorized       | Missing/invalid Bearer token (per-tool `requireAuthInfo`)     |
| `-32602` | Invalid params     | Bin not found, item not owned, blank name, zero-row update    |
| `-32603` | Internal error     | Supabase failure, unexpected null after `.single()`           |

All error messages routed through `throwSupabaseError` → sanitized; raw Postgres messages logged server-side via `logError`.

## Testing

### Unit (Vitest, one `.test.ts` per tool)

- **`bulk_assign_items_to_bins`:**
  - all ok: 3 valid pairs → succeeded=3, failed=0
  - mixed: 2 valid + 1 bad bin_id → succeeded=2, failed=1 with code -32602
  - dedupe: input has `(b1,i1,false)` and `(b2,i1,false)` → second wins, `deduped=1`
  - empty `assignments[]` → -32602 (Zod min(1))
  - >100 → -32602 (Zod max(100))
  - missing authInfo → -32001
- **`delete_bin`:**
  - happy path → `{deleted:true, bin_id, name}`
  - bin not owned / not found → -32602
  - missing authInfo → -32001
  - mock asserts cascade-or-explicit pack_bin_items delete depending on schema check
- **`rename_bin`:**
  - rename → returns updated row
  - blank/whitespace name → -32602
  - bin not found → -32602
  - missing authInfo → -32001
  - idempotent: renaming to current name still returns 200 with same row
- **`merge_bins`:**
  - no conflicts: source has 3 items, target has 0 → moved=3, deduped=0
  - with conflicts: source has (i1,i2), target has (i1,i3) → moved=1, deduped=1
  - source == target → -32602
  - either bin missing → -32602
  - missing authInfo → -32001

### Integration

`src/app/api/mcp/route.test.ts` — extend `tools/list` assertion to include the 4 new names (`bulk_assign_items_to_bins`, `delete_bin`, `rename_bin`, `merge_bins`).

### Manual

After deploy:
1. Open ChatGPT with the Waffles MCP connector active.
2. Prompt: "Sort all my packing items into the bins I have."
3. Verify ChatGPT calls `list_my_bins` + `get_my_packing_list`, asks about physical containers, confirms a plan, then calls `bulk_assign_items_to_bins` once.
4. Verify portal `/member/pack-organizer` reflects the assignments.
5. Prompt: "Rename the Blue Bin to 'Hygiene + Meds'." → verify `rename_bin` is called.
6. Prompt: "Merge the Tools bin into the Kitchen bin." → verify `merge_bins` is called, ChatGPT asks for confirmation first.
7. Prompt: "Delete the empty Donations bin." → verify `delete_bin` is called with confirmation prompt.

## Risks + Decisions

- **No transaction wrapping in `merge_bins`:** partial failure leaves the source bin with some items missing if step 7 fails after steps 5-6 succeed. Risk is low (deletes are usually fast and reliable) but real. Promote to Postgres RPC if a real failure surfaces.
- **`bulk_assign_items_to_bins` Promise.all latency:** at N=100, worst-case wall-clock is 5-15s. Acceptable for V2; ChatGPT shows progress. If user complaints surface, add prefetch optimization (3 batched IN queries before per-pair writes).
- **Description-driven workflow primer:** relies on ChatGPT honoring multi-step instructions in the tool description. Apps SDK + GPT-4 generally do, but a less-capable model may skip the "ask user about physical bins" step and just batch-write the existing app bins. Acceptable failure mode (no data loss, just suboptimal UX).
- **No undo:** delete/merge are permanent. If a user regrets, they have to re-create bins manually via `create_bin` and re-assign. Future tool: `undo_last_destructive_action` — not in V2.
- **Cross-user bin_id leakage:** all 4 tools rely on RLS + explicit `user_id` filter. Defense in depth matches existing tools.

## Out of Scope (V3+)

- Capacity / size metadata on bins (schema change required)
- Undo for destructive ops
- Bulk rename, bulk delete
- Categorical assignment ("put all hygiene items in any hygiene bin") — for now, the LLM does the categorization and emits explicit `(bin_id, item_id)` pairs
- Bin reorder (drag-and-drop equivalent over MCP)
