# MCP V2: Bulk Assign + Bin Management Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add 4 new oauth2 MCP tools (`bulk_assign_items_to_bins`, `delete_bin`, `rename_bin`, `merge_bins`) so ChatGPT can sort, rename, and consolidate packing bins in a single conversation.

**Architecture:** Extract the per-pair assign logic from the existing `assign_item_to_bin` into a shared helper at `src/lib/mcp/tools/_shared/bin-helpers.ts`. The bulk tool calls it N times via `Promise.all`. The 3 bin-management tools are single-purpose DB operations scoped by RLS + explicit `user_id` filters. All tools register through the existing `mcpHandler` in `src/lib/mcp/server.ts`.

**Tech Stack:** Next.js App Router (Fluid Compute Node), `mcp-handler` + `@modelcontextprotocol/sdk`, `@supabase/supabase-js`, `zod`, Vitest. No schema changes (verified `pack_bin_items.bin_id ON DELETE CASCADE` in migration 00279).

---

## File Structure

**Create:**

- `src/lib/mcp/tools/_shared/bin-helpers.ts` — `assignOneItemToBin(supabase, userId, year, args)` helper.
- `src/lib/mcp/tools/bulk-assign-items-to-bins.ts` — `registerBulkAssignItemsToBins(server)`.
- `src/lib/mcp/tools/bulk-assign-items-to-bins.test.ts`.
- `src/lib/mcp/tools/delete-bin.ts` — `registerDeleteBin(server)`.
- `src/lib/mcp/tools/delete-bin.test.ts`.
- `src/lib/mcp/tools/rename-bin.ts` — `registerRenameBin(server)`.
- `src/lib/mcp/tools/rename-bin.test.ts`.
- `src/lib/mcp/tools/merge-bins.ts` — `registerMergeBins(server)`.
- `src/lib/mcp/tools/merge-bins.test.ts`.

**Modify:**

- `src/lib/mcp/tools/assign-item-to-bin.ts` — collapse handler body to one call to the shared helper.
- `src/lib/mcp/tools/assign-item-to-bin.test.ts` — refactor mock structure as needed (single helper call replaces the inline branches).
- `src/lib/mcp/server.ts` — register 4 new tools.
- `src/app/api/mcp/route.test.ts` — extend `tools/list` assertion to include the 4 new names.
- `docs/api/README.md` — append 4 new tools to the MCP server's tool list.

Each file has one responsibility: one tool per file, one helper module. Matches the existing V1 layout.

---

## Task 1: Extract shared assignOneItemToBin helper

**Files:**

- Create: `src/lib/mcp/tools/_shared/bin-helpers.ts`
- Create: `src/lib/mcp/tools/_shared/bin-helpers.test.ts`
- Modify: `src/lib/mcp/tools/assign-item-to-bin.ts`
- Modify: `src/lib/mcp/tools/assign-item-to-bin.test.ts`

- [ ] **Step 1: Write the failing helper test**

Create `src/lib/mcp/tools/_shared/bin-helpers.test.ts`:

```ts
import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";

import type { Database } from "@/types/database";

import { assignOneItemToBin } from "./bin-helpers";

function makeSupabase(opts: {
  binFound?: boolean;
  customOwned?: boolean;
  existingItemRow?: { id: string } | null;
  insertId?: string;
  updateId?: string;
}): SupabaseClient<Database> {
  return {
    from: (table: string) => {
      if (table === "pack_bins") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: () =>
                    Promise.resolve(
                      opts.binFound !== false
                        ? { data: { id: "b1", name: "Blue", year: 2026 }, error: null }
                        : { data: null, error: null },
                    ),
                }),
              }),
            }),
          }),
        };
      }
      if (table === "member_custom_packing_items") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: () =>
                    Promise.resolve(
                      opts.customOwned !== false ? { data: { id: "owned" }, error: null } : { data: null, error: null },
                    ),
                }),
              }),
            }),
          }),
        };
      }
      if (table === "pack_bin_items") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                order: () => ({
                  limit: () => ({
                    maybeSingle: () => Promise.resolve({ data: opts.existingItemRow ?? null, error: null }),
                  }),
                }),
              }),
            }),
          }),
          insert: () => ({
            select: () => ({
              single: () => Promise.resolve({ data: { id: opts.insertId ?? "ins-new" }, error: null }),
            }),
          }),
          update: () => ({
            eq: () => ({
              select: () => ({
                single: () => Promise.resolve({ data: { id: opts.updateId ?? "upd-existing" }, error: null }),
              }),
            }),
          }),
        };
      }
      return {};
    },
  } as unknown as SupabaseClient<Database>;
}

describe("assignOneItemToBin", () => {
  it("inserts when no prior assignment exists", async () => {
    const supabase = makeSupabase({ insertId: "bi-1" });
    const r = await assignOneItemToBin(supabase, "u1", 2026, {
      bin_id: "00000000-0000-0000-0000-0000000000b1",
      item_id: "00000000-0000-0000-0000-0000000000i1",
      is_custom: false,
    });
    expect(r).toEqual({ ok: true, bin_item_id: "bi-1", bin_name: "Blue" });
  });

  it("updates when an existing assignment row exists", async () => {
    const supabase = makeSupabase({ existingItemRow: { id: "bi-existing" }, updateId: "bi-existing" });
    const r = await assignOneItemToBin(supabase, "u1", 2026, {
      bin_id: "00000000-0000-0000-0000-0000000000b2",
      item_id: "00000000-0000-0000-0000-0000000000i2",
      is_custom: false,
    });
    expect(r).toEqual({ ok: true, bin_item_id: "bi-existing", bin_name: "Blue" });
  });

  it("returns -32602 when bin not found", async () => {
    const supabase = makeSupabase({ binFound: false });
    const r = await assignOneItemToBin(supabase, "u1", 2026, {
      bin_id: "00000000-0000-0000-0000-0000000000b9",
      item_id: "00000000-0000-0000-0000-0000000000i1",
      is_custom: false,
    });
    expect(r).toEqual(expect.objectContaining({ ok: false, code: -32602 }));
  });

  it("returns -32602 when custom item not owned", async () => {
    const supabase = makeSupabase({ customOwned: false });
    const r = await assignOneItemToBin(supabase, "u1", 2026, {
      bin_id: "00000000-0000-0000-0000-0000000000b1",
      item_id: "00000000-0000-0000-0000-0000000000c9",
      is_custom: true,
    });
    expect(r).toEqual(expect.objectContaining({ ok: false, code: -32602 }));
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node_modules/.bin/vitest run src/lib/mcp/tools/_shared/bin-helpers.test.ts`
Expected: FAIL with "Cannot find module './bin-helpers'".

- [ ] **Step 3: Implement the helper**

Create `src/lib/mcp/tools/_shared/bin-helpers.ts`:

```ts
import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/types/database";

import { MCP_INTERNAL, MCP_INVALID_PARAMS } from "../../errors";

export type AssignOneResult =
  | { ok: true; bin_item_id: string; bin_name: string }
  | { ok: false; code: number; error: string };

/**
 * Verify a bin belongs to the user, then assign one item to it. Used by both
 * the single-item `assign_item_to_bin` tool and the bulk variant.
 *
 * Errors are returned (not thrown) so the bulk caller can collect per-pair
 * outcomes without unwinding the full operation. Single-tool callers convert
 * `{ok:false}` → `mcpError(code, message)` at their boundary.
 */
export async function assignOneItemToBin(
  supabase: SupabaseClient<Database>,
  userId: string,
  year: number,
  args: { bin_id: string; item_id: string; is_custom: boolean },
): Promise<AssignOneResult> {
  // 1. Bin ownership + year scope. `.maybeSingle()` so a miss returns null
  //    instead of throwing PGRST116.
  const binRes = await supabase
    .from("pack_bins")
    .select("id, name, year")
    .eq("id", args.bin_id)
    .eq("user_id", userId)
    .eq("year", year)
    .maybeSingle();
  if (binRes.error) return { ok: false, code: MCP_INTERNAL, error: binRes.error.message };
  if (!binRes.data) {
    return { ok: false, code: MCP_INVALID_PARAMS, error: `Bin ${args.bin_id} not found for the current camp year` };
  }

  // 2. Custom item ownership check. RLS already restricts reads to the caller's
  //    own custom items, so a miss is "not yours or doesn't exist".
  if (args.is_custom) {
    const own = await supabase
      .from("member_custom_packing_items")
      .select("id")
      .eq("id", args.item_id)
      .eq("user_id", userId)
      .eq("year", year)
      .maybeSingle();
    if (own.error) return { ok: false, code: MCP_INTERNAL, error: own.error.message };
    if (!own.data) {
      return {
        ok: false,
        code: MCP_INVALID_PARAMS,
        error: `Custom item ${args.item_id} not found for the current camp year`,
      };
    }
  }

  // 3. Look up any existing assignment for this item across the user's bins.
  //    RLS scopes pack_bin_items by bin owner → already user-scoped. Order +
  //    limit make the "pick first match" deterministic.
  const existingQuery = args.is_custom
    ? supabase
        .from("pack_bin_items")
        .select("id")
        .eq("custom_item_id", args.item_id)
        .eq("year", year)
        .order("id")
        .limit(1)
        .maybeSingle()
    : supabase
        .from("pack_bin_items")
        .select("id")
        .eq("item_id", args.item_id)
        .eq("year", year)
        .order("id")
        .limit(1)
        .maybeSingle();
  const existing = await existingQuery;
  if (existing.error) return { ok: false, code: MCP_INTERNAL, error: existing.error.message };

  if (existing.data) {
    const upd = await supabase
      .from("pack_bin_items")
      .update({ bin_id: args.bin_id, year })
      .eq("id", existing.data.id)
      .select("id")
      .single();
    if (upd.error) return { ok: false, code: MCP_INTERNAL, error: upd.error.message };
    return { ok: true, bin_item_id: upd.data?.id ?? existing.data.id, bin_name: binRes.data.name };
  }

  const insertPayload: { bin_id: string; year: number; item_id?: string; custom_item_id?: string } = {
    bin_id: args.bin_id,
    year,
  };
  if (args.is_custom) insertPayload.custom_item_id = args.item_id;
  else insertPayload.item_id = args.item_id;
  const ins = await supabase.from("pack_bin_items").insert(insertPayload).select("id").single();
  if (ins.error) return { ok: false, code: MCP_INTERNAL, error: ins.error.message };
  if (!ins.data?.id) return { ok: false, code: MCP_INTERNAL, error: "Insert returned no row id" };
  return { ok: true, bin_item_id: ins.data.id, bin_name: binRes.data.name };
}
```

- [ ] **Step 4: Run helper test to verify it passes**

Run: `node_modules/.bin/vitest run src/lib/mcp/tools/_shared/bin-helpers.test.ts`
Expected: PASS (4/4).

- [ ] **Step 5: Refactor assign-item-to-bin.ts to call the helper**

Replace the entire body of `src/lib/mcp/tools/assign-item-to-bin.ts` with:

```ts
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import { getAuthContext } from "../auth";
import { mcpError, requireAuthInfo } from "../errors";
import { getDefaultCampYear } from "../year";

import { assignOneItemToBin } from "./_shared/bin-helpers";

const INPUT = z.object({
  bin_id: z.string().uuid(),
  item_id: z.string().uuid(),
  is_custom: z.boolean(),
});

export function registerAssignItemToBin(server: McpServer): void {
  server.registerTool(
    "assign_item_to_bin",
    {
      title: "Assign Item to Bin",
      description: "Assign a default or custom packing item to a bin for the current camp year.",
      inputSchema: INPUT.shape,
    },
    async (args, extra) => {
      const auth = requireAuthInfo(extra.authInfo);
      const { user, supabase } = getAuthContext(auth);
      const year = getDefaultCampYear();

      const r = await assignOneItemToBin(supabase, user.id, year, args);
      if (!r.ok) throw mcpError(r.code, r.error);

      const payload = { bin_item_id: r.bin_item_id, bin_id: args.bin_id, bin_name: r.bin_name };
      return {
        content: [{ type: "text", text: JSON.stringify(payload) }],
        structuredContent: payload,
      };
    },
  );
}
```

- [ ] **Step 6: Run existing assign-item-to-bin tests to verify they still pass**

Run: `node_modules/.bin/vitest run src/lib/mcp/tools/assign-item-to-bin.test.ts`
Expected: PASS — existing tests cover the same external behavior, so they should still pass against the helper-backed implementation.

If they fail because the mock chain shape differs from the helper's internal call sequence: the mock structure already covers `pack_bins` (maybeSingle), `member_custom_packing_items` (maybeSingle), `pack_bin_items` (select/eq/eq/order/limit/maybeSingle, insert, update) — which is exactly what the helper does. No changes needed.

- [ ] **Step 7: Lint + tsc**

Run: `node_modules/.bin/biome check src/lib/mcp/ && node_modules/.bin/tsc --noEmit`
Expected: both clean.

- [ ] **Step 8: Commit**

```bash
git add src/lib/mcp/tools/_shared/bin-helpers.ts src/lib/mcp/tools/_shared/bin-helpers.test.ts src/lib/mcp/tools/assign-item-to-bin.ts
git commit -m "refactor(mcp): extract assignOneItemToBin helper for bulk reuse"
```

---

## Task 2: bulk_assign_items_to_bins tool

**Files:**

- Create: `src/lib/mcp/tools/bulk-assign-items-to-bins.ts`
- Create: `src/lib/mcp/tools/bulk-assign-items-to-bins.test.ts`

- [ ] **Step 1: Write the failing test**

Create `src/lib/mcp/tools/bulk-assign-items-to-bins.test.ts`:

```ts
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { describe, expect, it, vi } from "vitest";

import { registerBulkAssignItemsToBins } from "./bulk-assign-items-to-bins";

function buildServer() {
  const tools = new Map<string, { handler: (args: unknown, extra: unknown) => Promise<unknown> }>();
  const server = {
    registerTool: vi.fn((name: string, _schema: unknown, handler: unknown) => {
      tools.set(name, { handler: handler as never });
    }),
  } as unknown as McpServer;
  return { server, tools };
}

const helperSpy = vi.fn();
vi.mock("./_shared/bin-helpers", () => ({
  assignOneItemToBin: (...args: unknown[]) => helperSpy(...args),
}));
vi.mock("../auth", () => ({
  getAuthContext: () => ({ user: { id: "u1", email: null }, supabase: {} }),
}));
vi.mock("../year", () => ({ getDefaultCampYear: () => 2026 }));

function reset() {
  helperSpy.mockReset();
}

const OK = (id: string) => ({ ok: true, bin_item_id: id, bin_name: "Blue" });
const ERR = (code: number, error: string) => ({ ok: false, code, error });

describe("bulk_assign_items_to_bins", () => {
  it("succeeds for 3 valid pairs", async () => {
    reset();
    helperSpy.mockResolvedValueOnce(OK("bi-1")).mockResolvedValueOnce(OK("bi-2")).mockResolvedValueOnce(OK("bi-3"));
    const { server, tools } = buildServer();
    registerBulkAssignItemsToBins(server);
    const result = (await tools.get("bulk_assign_items_to_bins")!.handler(
      {
        assignments: [
          { bin_id: "00000000-0000-0000-0000-0000000000b1", item_id: "00000000-0000-0000-0000-0000000000i1", is_custom: false },
          { bin_id: "00000000-0000-0000-0000-0000000000b1", item_id: "00000000-0000-0000-0000-0000000000i2", is_custom: false },
          { bin_id: "00000000-0000-0000-0000-0000000000b2", item_id: "00000000-0000-0000-0000-0000000000c1", is_custom: true },
        ],
      },
      { authInfo: { token: "t", extra: { userId: "u1" } } },
    )) as { structuredContent: { succeeded: number; failed: number; deduped: number; results: Array<{ status: string }> } };
    expect(result.structuredContent.succeeded).toBe(3);
    expect(result.structuredContent.failed).toBe(0);
    expect(result.structuredContent.deduped).toBe(0);
    expect(result.structuredContent.results.map((r) => r.status)).toEqual(["ok", "ok", "ok"]);
  });

  it("reports per-pair error from helper", async () => {
    reset();
    helperSpy
      .mockResolvedValueOnce(OK("bi-1"))
      .mockResolvedValueOnce(ERR(-32602, "Bin xyz not found for the current camp year"));
    const { server, tools } = buildServer();
    registerBulkAssignItemsToBins(server);
    const result = (await tools.get("bulk_assign_items_to_bins")!.handler(
      {
        assignments: [
          { bin_id: "00000000-0000-0000-0000-0000000000b1", item_id: "00000000-0000-0000-0000-0000000000i1", is_custom: false },
          { bin_id: "00000000-0000-0000-0000-0000000000b9", item_id: "00000000-0000-0000-0000-0000000000i2", is_custom: false },
        ],
      },
      { authInfo: { token: "t", extra: { userId: "u1" } } },
    )) as { structuredContent: { succeeded: number; failed: number; results: Array<{ status: string; error_code?: number }> } };
    expect(result.structuredContent.succeeded).toBe(1);
    expect(result.structuredContent.failed).toBe(1);
    expect(result.structuredContent.results[1]).toMatchObject({ status: "error", error_code: -32602 });
  });

  it("dedupes by (item_id, is_custom) — last entry wins", async () => {
    reset();
    helperSpy.mockResolvedValue(OK("bi-x"));
    const { server, tools } = buildServer();
    registerBulkAssignItemsToBins(server);
    const result = (await tools.get("bulk_assign_items_to_bins")!.handler(
      {
        assignments: [
          { bin_id: "00000000-0000-0000-0000-000000000bb1", item_id: "00000000-0000-0000-0000-0000000000i1", is_custom: false },
          { bin_id: "00000000-0000-0000-0000-000000000bb2", item_id: "00000000-0000-0000-0000-0000000000i1", is_custom: false },
        ],
      },
      { authInfo: { token: "t", extra: { userId: "u1" } } },
    )) as { structuredContent: { succeeded: number; failed: number; deduped: number; results: Array<{ bin_id: string }> } };
    expect(result.structuredContent.deduped).toBe(1);
    expect(result.structuredContent.succeeded).toBe(1);
    expect(helperSpy).toHaveBeenCalledTimes(1);
    // The surviving call uses bin_id from the LAST input entry
    expect(helperSpy).toHaveBeenCalledWith({}, "u1", 2026, expect.objectContaining({ bin_id: "00000000-0000-0000-0000-000000000bb2" }));
  });

  it("empty assignments → -32602", async () => {
    reset();
    const { server, tools } = buildServer();
    registerBulkAssignItemsToBins(server);
    await expect(
      tools.get("bulk_assign_items_to_bins")!.handler(
        { assignments: [] },
        { authInfo: { token: "t", extra: { userId: "u1" } } },
      ),
    ).rejects.toThrow();
  });

  it("throws -32001 when authInfo missing", async () => {
    reset();
    const { server, tools } = buildServer();
    registerBulkAssignItemsToBins(server);
    await expect(
      tools.get("bulk_assign_items_to_bins")!.handler(
        {
          assignments: [
            { bin_id: "00000000-0000-0000-0000-0000000000b1", item_id: "00000000-0000-0000-0000-0000000000i1", is_custom: false },
          ],
        },
        { authInfo: undefined },
      ),
    ).rejects.toMatchObject({ code: -32001 });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node_modules/.bin/vitest run src/lib/mcp/tools/bulk-assign-items-to-bins.test.ts`
Expected: FAIL with "Cannot find module './bulk-assign-items-to-bins'".

- [ ] **Step 3: Implement the tool**

Create `src/lib/mcp/tools/bulk-assign-items-to-bins.ts`:

```ts
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import { getAuthContext } from "../auth";
import { requireAuthInfo } from "../errors";
import { getDefaultCampYear } from "../year";

import { assignOneItemToBin, type AssignOneResult } from "./_shared/bin-helpers";

const ASSIGNMENT = z.object({
  bin_id: z.string().uuid(),
  item_id: z.string().uuid(),
  is_custom: z.boolean(),
});

const INPUT = z.object({
  assignments: z.array(ASSIGNMENT).min(1).max(100),
});

type Assignment = z.infer<typeof ASSIGNMENT>;

interface ResultRow {
  bin_id: string;
  item_id: string;
  is_custom: boolean;
  status: "ok" | "error";
  bin_item_id?: string;
  bin_name?: string;
  error?: string;
  error_code?: number;
}

function dedupeLastWins(assignments: Assignment[]): { kept: Assignment[]; deduped: number } {
  const seen = new Map<string, Assignment>();
  for (const a of assignments) {
    seen.set(`${a.is_custom ? "c" : "d"}:${a.item_id}`, a);
  }
  return { kept: [...seen.values()], deduped: assignments.length - seen.size };
}

function rowFromResult(a: Assignment, r: AssignOneResult): ResultRow {
  if (r.ok) {
    return {
      bin_id: a.bin_id,
      item_id: a.item_id,
      is_custom: a.is_custom,
      status: "ok",
      bin_item_id: r.bin_item_id,
      bin_name: r.bin_name,
    };
  }
  return {
    bin_id: a.bin_id,
    item_id: a.item_id,
    is_custom: a.is_custom,
    status: "error",
    error: r.error,
    error_code: r.code,
  };
}

export function registerBulkAssignItemsToBins(server: McpServer): void {
  server.registerTool(
    "bulk_assign_items_to_bins",
    {
      title: "Bulk Assign Items to Bins",
      description:
        "Assign many packing items to bins in a single call. Before calling, you should: " +
        "(1) call `list_my_bins` and `get_my_packing_list` to know the current state, " +
        "(2) ask the user about their physical packing constraints — how many real bins / totes / suitcases they have and the rough capacity / category of each (app bins are categories the user sorts mentally; they may consolidate multiple app bins into one physical container), " +
        "(3) confirm the sort plan with the user before calling. " +
        "Partial success per row — read `results[]` and surface any `status: \"error\"` rows to the user.",
      inputSchema: INPUT.shape,
    },
    async (args, extra) => {
      const auth = requireAuthInfo(extra.authInfo);
      const { user, supabase } = getAuthContext(auth);
      const year = getDefaultCampYear();

      const { kept, deduped } = dedupeLastWins(args.assignments);
      const settled = await Promise.all(kept.map((a) => assignOneItemToBin(supabase, user.id, year, a)));
      const results: ResultRow[] = kept.map((a, i) => rowFromResult(a, settled[i]));
      const succeeded = results.filter((r) => r.status === "ok").length;
      const failed = results.length - succeeded;

      const payload = { succeeded, failed, deduped, results };
      return {
        content: [{ type: "text", text: JSON.stringify(payload) }],
        structuredContent: payload,
      };
    },
  );
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node_modules/.bin/vitest run src/lib/mcp/tools/bulk-assign-items-to-bins.test.ts`
Expected: PASS (5/5).

- [ ] **Step 5: Lint + tsc**

Run: `node_modules/.bin/biome check src/lib/mcp/tools/bulk-assign-items-to-bins.ts src/lib/mcp/tools/bulk-assign-items-to-bins.test.ts && node_modules/.bin/tsc --noEmit`
Expected: both clean.

- [ ] **Step 6: Commit**

```bash
git add src/lib/mcp/tools/bulk-assign-items-to-bins.ts src/lib/mcp/tools/bulk-assign-items-to-bins.test.ts
git commit -m "feat(mcp): add bulk_assign_items_to_bins tool with last-wins dedupe"
```

---

## Task 3: delete_bin tool

**Files:**

- Create: `src/lib/mcp/tools/delete-bin.ts`
- Create: `src/lib/mcp/tools/delete-bin.test.ts`

- [ ] **Step 1: Write the failing test**

Create `src/lib/mcp/tools/delete-bin.test.ts`:

```ts
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { describe, expect, it, vi } from "vitest";

import { registerDeleteBin } from "./delete-bin";

function buildServer() {
  const tools = new Map<string, { handler: (args: unknown, extra: unknown) => Promise<unknown> }>();
  const server = {
    registerTool: vi.fn((name: string, _schema: unknown, handler: unknown) => {
      tools.set(name, { handler: handler as never });
    }),
  } as unknown as McpServer;
  return { server, tools };
}

const deleteSpy = vi.fn();
const state: {
  selectResult: { data: { id: string; name: string } | null; error: { message: string } | null };
  deleteResult: { error: { message: string } | null };
} = {
  selectResult: { data: { id: "b1", name: "Blue" }, error: null },
  deleteResult: { error: null },
};

vi.mock("../auth", () => ({
  getAuthContext: () => ({
    user: { id: "u1", email: null },
    supabase: {
      from: () => ({
        select: () => ({
          eq: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: () => Promise.resolve(state.selectResult),
              }),
            }),
          }),
        }),
        delete: () => ({
          eq: (col: string, val: unknown) => {
            deleteSpy(col, val);
            return { eq: () => Promise.resolve(state.deleteResult) };
          },
        }),
      }),
    },
  }),
}));
vi.mock("../year", () => ({ getDefaultCampYear: () => 2026 }));

function reset() {
  deleteSpy.mockClear();
  state.selectResult = { data: { id: "b1", name: "Blue" }, error: null };
  state.deleteResult = { error: null };
}

describe("delete_bin", () => {
  it("deletes a bin owned by the user", async () => {
    reset();
    const { server, tools } = buildServer();
    registerDeleteBin(server);
    const result = (await tools.get("delete_bin")!.handler(
      { bin_id: "00000000-0000-0000-0000-0000000000b1" },
      { authInfo: { token: "t", extra: { userId: "u1" } } },
    )) as { structuredContent: { deleted: boolean; bin_id: string; name: string } };
    expect(result.structuredContent).toEqual({
      deleted: true,
      bin_id: "00000000-0000-0000-0000-0000000000b1",
      name: "Blue",
    });
    expect(deleteSpy).toHaveBeenCalledWith("id", "00000000-0000-0000-0000-0000000000b1");
  });

  it("throws -32602 when bin not found", async () => {
    reset();
    state.selectResult = { data: null, error: null };
    const { server, tools } = buildServer();
    registerDeleteBin(server);
    await expect(
      tools.get("delete_bin")!.handler(
        { bin_id: "00000000-0000-0000-0000-0000000000b9" },
        { authInfo: { token: "t", extra: { userId: "u1" } } },
      ),
    ).rejects.toMatchObject({ code: -32602 });
    expect(deleteSpy).not.toHaveBeenCalled();
  });

  it("throws -32001 when authInfo missing", async () => {
    reset();
    const { server, tools } = buildServer();
    registerDeleteBin(server);
    await expect(
      tools
        .get("delete_bin")!
        .handler({ bin_id: "00000000-0000-0000-0000-0000000000b1" }, { authInfo: undefined }),
    ).rejects.toMatchObject({ code: -32001 });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node_modules/.bin/vitest run src/lib/mcp/tools/delete-bin.test.ts`
Expected: FAIL with "Cannot find module './delete-bin'".

- [ ] **Step 3: Implement the tool**

Create `src/lib/mcp/tools/delete-bin.ts`:

```ts
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import { getAuthContext } from "../auth";
import { mcpError, MCP_INVALID_PARAMS, requireAuthInfo, throwSupabaseError } from "../errors";
import { getDefaultCampYear } from "../year";

const INPUT = z.object({
  bin_id: z.string().uuid(),
});

export function registerDeleteBin(server: McpServer): void {
  server.registerTool(
    "delete_bin",
    {
      title: "Delete Bin",
      description:
        "Permanently delete a pack-organizer bin. All item assignments in that bin are removed and the items return to 'unassigned'. DESTRUCTIVE — confirm with the user before calling. Present the bin name and item count so the user knows what they're losing.",
      inputSchema: INPUT.shape,
    },
    async (args, extra) => {
      const auth = requireAuthInfo(extra.authInfo);
      const { user, supabase } = getAuthContext(auth);
      const year = getDefaultCampYear();

      // 1. Verify bin owned by user + scoped to current year. RLS would block
      //    cross-user reads anyway, but the explicit filter gives us a clean
      //    -32602 instead of leaking a "no rows deleted" silent path.
      const found = await supabase
        .from("pack_bins")
        .select("id, name")
        .eq("id", args.bin_id)
        .eq("user_id", user.id)
        .eq("year", year)
        .maybeSingle();
      throwSupabaseError(found.error, "delete_bin");
      if (!found.data) {
        throw mcpError(MCP_INVALID_PARAMS, `Bin ${args.bin_id} not found for the current camp year`);
      }

      // 2. Delete the bin. pack_bin_items.bin_id is ON DELETE CASCADE
      //    (migration 00279), so all assignments cascade away.
      const del = await supabase.from("pack_bins").delete().eq("id", args.bin_id).eq("user_id", user.id);
      throwSupabaseError(del.error, "delete_bin");

      const payload = { deleted: true, bin_id: args.bin_id, name: found.data.name };
      return {
        content: [{ type: "text", text: JSON.stringify(payload) }],
        structuredContent: payload,
      };
    },
  );
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node_modules/.bin/vitest run src/lib/mcp/tools/delete-bin.test.ts`
Expected: PASS (3/3).

- [ ] **Step 5: Lint + tsc**

Run: `node_modules/.bin/biome check src/lib/mcp/tools/delete-bin.ts src/lib/mcp/tools/delete-bin.test.ts && node_modules/.bin/tsc --noEmit`
Expected: both clean.

- [ ] **Step 6: Commit**

```bash
git add src/lib/mcp/tools/delete-bin.ts src/lib/mcp/tools/delete-bin.test.ts
git commit -m "feat(mcp): add delete_bin tool (cascade via FK on pack_bin_items)"
```

---

## Task 4: rename_bin tool

**Files:**

- Create: `src/lib/mcp/tools/rename-bin.ts`
- Create: `src/lib/mcp/tools/rename-bin.test.ts`

- [ ] **Step 1: Write the failing test**

Create `src/lib/mcp/tools/rename-bin.test.ts`:

```ts
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { describe, expect, it, vi } from "vitest";

import { registerRenameBin } from "./rename-bin";

function buildServer() {
  const tools = new Map<string, { handler: (args: unknown, extra: unknown) => Promise<unknown> }>();
  const server = {
    registerTool: vi.fn((name: string, _schema: unknown, handler: unknown) => {
      tools.set(name, { handler: handler as never });
    }),
  } as unknown as McpServer;
  return { server, tools };
}

const updateSpy = vi.fn();
const state: {
  result: {
    data: { id: string; name: string; transport_type: string } | null;
    error: { message: string } | null;
  };
} = {
  result: { data: { id: "b1", name: "Renamed", transport_type: "carrying" }, error: null },
};

vi.mock("../auth", () => ({
  getAuthContext: () => ({
    user: { id: "u1", email: null },
    supabase: {
      from: () => ({
        update: (payload: unknown) => {
          updateSpy(payload);
          return {
            eq: () => ({
              eq: () => ({
                eq: () => ({
                  select: () => ({
                    maybeSingle: () => Promise.resolve(state.result),
                  }),
                }),
              }),
            }),
          };
        },
      }),
    },
  }),
}));
vi.mock("../year", () => ({ getDefaultCampYear: () => 2026 }));

function reset() {
  updateSpy.mockClear();
  state.result = { data: { id: "b1", name: "Renamed", transport_type: "carrying" }, error: null };
}

describe("rename_bin", () => {
  it("renames a bin", async () => {
    reset();
    const { server, tools } = buildServer();
    registerRenameBin(server);
    const result = (await tools.get("rename_bin")!.handler(
      { bin_id: "00000000-0000-0000-0000-0000000000b1", name: "Renamed" },
      { authInfo: { token: "t", extra: { userId: "u1" } } },
    )) as { structuredContent: { id: string; name: string; transport_type: string } };
    expect(result.structuredContent).toEqual({ id: "b1", name: "Renamed", transport_type: "carrying" });
    expect(updateSpy).toHaveBeenCalledWith(expect.objectContaining({ name: "Renamed" }));
  });

  it("trims whitespace from name", async () => {
    reset();
    const { server, tools } = buildServer();
    registerRenameBin(server);
    await tools.get("rename_bin")!.handler(
      { bin_id: "00000000-0000-0000-0000-0000000000b1", name: "  Padded  " },
      { authInfo: { token: "t", extra: { userId: "u1" } } },
    );
    expect(updateSpy).toHaveBeenCalledWith(expect.objectContaining({ name: "Padded" }));
  });

  it("rejects blank/whitespace-only name", async () => {
    reset();
    const { server, tools } = buildServer();
    registerRenameBin(server);
    await expect(
      tools.get("rename_bin")!.handler(
        { bin_id: "00000000-0000-0000-0000-0000000000b1", name: "   " },
        { authInfo: { token: "t", extra: { userId: "u1" } } },
      ),
    ).rejects.toMatchObject({ code: -32602 });
    expect(updateSpy).not.toHaveBeenCalled();
  });

  it("throws -32602 when bin not found (zero rows updated)", async () => {
    reset();
    state.result = { data: null, error: null };
    const { server, tools } = buildServer();
    registerRenameBin(server);
    await expect(
      tools.get("rename_bin")!.handler(
        { bin_id: "00000000-0000-0000-0000-0000000000b9", name: "Anything" },
        { authInfo: { token: "t", extra: { userId: "u1" } } },
      ),
    ).rejects.toMatchObject({ code: -32602 });
  });

  it("throws -32001 when authInfo missing", async () => {
    reset();
    const { server, tools } = buildServer();
    registerRenameBin(server);
    await expect(
      tools
        .get("rename_bin")!
        .handler(
          { bin_id: "00000000-0000-0000-0000-0000000000b1", name: "X" },
          { authInfo: undefined },
        ),
    ).rejects.toMatchObject({ code: -32001 });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node_modules/.bin/vitest run src/lib/mcp/tools/rename-bin.test.ts`
Expected: FAIL with "Cannot find module './rename-bin'".

- [ ] **Step 3: Implement the tool**

Create `src/lib/mcp/tools/rename-bin.ts`:

```ts
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import { getAuthContext } from "../auth";
import { mcpError, MCP_INVALID_PARAMS, requireAuthInfo, throwSupabaseError } from "../errors";
import { getDefaultCampYear } from "../year";

const INPUT = z.object({
  bin_id: z.string().uuid(),
  name: z.string().min(1).max(80),
});

export function registerRenameBin(server: McpServer): void {
  server.registerTool(
    "rename_bin",
    {
      title: "Rename Bin",
      description: "Rename an existing pack-organizer bin. Idempotent — calling with the current name is a no-op.",
      inputSchema: INPUT.shape,
    },
    async (args, extra) => {
      const auth = requireAuthInfo(extra.authInfo);
      const { user, supabase } = getAuthContext(auth);
      const year = getDefaultCampYear();

      const name = args.name.trim();
      if (!name) throw mcpError(MCP_INVALID_PARAMS, "name cannot be blank");

      const upd = await supabase
        .from("pack_bins")
        .update({ name, updated_at: new Date().toISOString() })
        .eq("id", args.bin_id)
        .eq("user_id", user.id)
        .eq("year", year)
        .select("id, name, transport_type")
        .maybeSingle();
      throwSupabaseError(upd.error, "rename_bin");
      if (!upd.data) {
        throw mcpError(MCP_INVALID_PARAMS, `Bin ${args.bin_id} not found for the current camp year`);
      }

      const payload = { id: upd.data.id, name: upd.data.name, transport_type: upd.data.transport_type };
      return {
        content: [{ type: "text", text: JSON.stringify(payload) }],
        structuredContent: payload,
      };
    },
  );
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node_modules/.bin/vitest run src/lib/mcp/tools/rename-bin.test.ts`
Expected: PASS (5/5).

- [ ] **Step 5: Lint + tsc**

Run: `node_modules/.bin/biome check src/lib/mcp/tools/rename-bin.ts src/lib/mcp/tools/rename-bin.test.ts && node_modules/.bin/tsc --noEmit`
Expected: both clean.

- [ ] **Step 6: Commit**

```bash
git add src/lib/mcp/tools/rename-bin.ts src/lib/mcp/tools/rename-bin.test.ts
git commit -m "feat(mcp): add rename_bin tool"
```

---

## Task 5: merge_bins tool

**Files:**

- Create: `src/lib/mcp/tools/merge-bins.ts`
- Create: `src/lib/mcp/tools/merge-bins.test.ts`

- [ ] **Step 1: Write the failing test**

Create `src/lib/mcp/tools/merge-bins.test.ts`:

```ts
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { describe, expect, it, vi } from "vitest";

import { registerMergeBins } from "./merge-bins";

function buildServer() {
  const tools = new Map<string, { handler: (args: unknown, extra: unknown) => Promise<unknown> }>();
  const server = {
    registerTool: vi.fn((name: string, _schema: unknown, handler: unknown) => {
      tools.set(name, { handler: handler as never });
    }),
  } as unknown as McpServer;
  return { server, tools };
}

interface BinItemRow {
  id: string;
  bin_id: string;
  item_id: string | null;
  custom_item_id: string | null;
}

const deleteByIdsSpy = vi.fn();
const updateBinIdSpy = vi.fn();
const deleteBinSpy = vi.fn();
const state: {
  bins: Array<{ id: string; name: string }>;
  binItems: BinItemRow[];
} = { bins: [], binItems: [] };

vi.mock("../auth", () => ({
  getAuthContext: () => ({
    user: { id: "u1", email: null },
    supabase: {
      from: (table: string) => {
        if (table === "pack_bins") {
          return {
            // select for verifying both bins exist
            select: () => ({
              in: () => ({
                eq: () => ({
                  eq: () => Promise.resolve({ data: state.bins, error: null }),
                }),
              }),
            }),
            // delete source bin
            delete: () => ({
              eq: (_col: string, val: unknown) => {
                deleteBinSpy(val);
                return { eq: () => Promise.resolve({ error: null }) };
              },
            }),
          };
        }
        if (table === "pack_bin_items") {
          return {
            // select all bin_items in (source, target)
            select: () => ({
              in: () => Promise.resolve({ data: state.binItems, error: null }),
            }),
            // delete conflicts by id list
            delete: () => ({
              in: (_col: string, ids: string[]) => {
                deleteByIdsSpy(ids);
                return Promise.resolve({ error: null });
              },
            }),
            // update remaining source → target
            update: (payload: unknown) => {
              updateBinIdSpy(payload);
              return {
                eq: () => Promise.resolve({ error: null }),
              };
            },
          };
        }
        return {};
      },
    },
  }),
}));
vi.mock("../year", () => ({ getDefaultCampYear: () => 2026 }));

function reset() {
  deleteByIdsSpy.mockClear();
  updateBinIdSpy.mockClear();
  deleteBinSpy.mockClear();
  state.bins = [];
  state.binItems = [];
}

describe("merge_bins", () => {
  it("moves all source items into target when no conflicts", async () => {
    reset();
    state.bins = [
      { id: "src", name: "Source" },
      { id: "tgt", name: "Target" },
    ];
    state.binItems = [
      { id: "x1", bin_id: "src", item_id: "i1", custom_item_id: null },
      { id: "x2", bin_id: "src", item_id: "i2", custom_item_id: null },
      { id: "x3", bin_id: "src", item_id: null, custom_item_id: "c1" },
    ];
    const { server, tools } = buildServer();
    registerMergeBins(server);
    const result = (await tools.get("merge_bins")!.handler(
      {
        source_bin_id: "00000000-0000-0000-0000-00000000csrc",
        target_bin_id: "00000000-0000-0000-0000-00000000ctgt",
      },
      { authInfo: { token: "t", extra: { userId: "u1" } } },
    )) as { structuredContent: { moved_count: number; deduped_count: number; merged: boolean } };
    expect(result.structuredContent).toMatchObject({ merged: true, moved_count: 3, deduped_count: 0 });
    expect(deleteByIdsSpy).not.toHaveBeenCalled();
    expect(updateBinIdSpy).toHaveBeenCalledWith(expect.objectContaining({ bin_id: "00000000-0000-0000-0000-00000000ctgt" }));
    expect(deleteBinSpy).toHaveBeenCalledWith("00000000-0000-0000-0000-00000000csrc");
  });

  it("deduplicates conflicts before merging (target wins)", async () => {
    reset();
    state.bins = [
      { id: "src", name: "Source" },
      { id: "tgt", name: "Target" },
    ];
    state.binItems = [
      { id: "s1", bin_id: "src", item_id: "i1", custom_item_id: null }, // conflicts with t1
      { id: "s2", bin_id: "src", item_id: "i2", custom_item_id: null }, // moves
      { id: "t1", bin_id: "tgt", item_id: "i1", custom_item_id: null }, // target's existing
    ];
    const { server, tools } = buildServer();
    registerMergeBins(server);
    const result = (await tools.get("merge_bins")!.handler(
      {
        source_bin_id: "00000000-0000-0000-0000-00000000csrc",
        target_bin_id: "00000000-0000-0000-0000-00000000ctgt",
      },
      { authInfo: { token: "t", extra: { userId: "u1" } } },
    )) as { structuredContent: { moved_count: number; deduped_count: number } };
    expect(result.structuredContent.deduped_count).toBe(1);
    expect(result.structuredContent.moved_count).toBe(1);
    expect(deleteByIdsSpy).toHaveBeenCalledWith(["s1"]);
  });

  it("rejects when source_bin_id == target_bin_id", async () => {
    reset();
    const { server, tools } = buildServer();
    registerMergeBins(server);
    await expect(
      tools.get("merge_bins")!.handler(
        {
          source_bin_id: "00000000-0000-0000-0000-00000000csrc",
          target_bin_id: "00000000-0000-0000-0000-00000000csrc",
        },
        { authInfo: { token: "t", extra: { userId: "u1" } } },
      ),
    ).rejects.toMatchObject({ code: -32602 });
  });

  it("rejects when one of the bins is missing", async () => {
    reset();
    state.bins = [{ id: "src", name: "Source" }]; // target missing
    const { server, tools } = buildServer();
    registerMergeBins(server);
    await expect(
      tools.get("merge_bins")!.handler(
        {
          source_bin_id: "00000000-0000-0000-0000-00000000csrc",
          target_bin_id: "00000000-0000-0000-0000-00000000ctgt",
        },
        { authInfo: { token: "t", extra: { userId: "u1" } } },
      ),
    ).rejects.toMatchObject({ code: -32602 });
  });

  it("throws -32001 when authInfo missing", async () => {
    reset();
    const { server, tools } = buildServer();
    registerMergeBins(server);
    await expect(
      tools.get("merge_bins")!.handler(
        {
          source_bin_id: "00000000-0000-0000-0000-00000000csrc",
          target_bin_id: "00000000-0000-0000-0000-00000000ctgt",
        },
        { authInfo: undefined },
      ),
    ).rejects.toMatchObject({ code: -32001 });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node_modules/.bin/vitest run src/lib/mcp/tools/merge-bins.test.ts`
Expected: FAIL with "Cannot find module './merge-bins'".

- [ ] **Step 3: Implement the tool**

Create `src/lib/mcp/tools/merge-bins.ts`:

```ts
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import { getAuthContext } from "../auth";
import { mcpError, MCP_INVALID_PARAMS, requireAuthInfo, throwSupabaseError } from "../errors";
import { getDefaultCampYear } from "../year";

const INPUT = z.object({
  source_bin_id: z.string().uuid(),
  target_bin_id: z.string().uuid(),
});

interface BinItemRow {
  id: string;
  bin_id: string;
  item_id: string | null;
  custom_item_id: string | null;
}

function rowKey(r: BinItemRow): string | null {
  if (r.item_id) return `d:${r.item_id}`;
  if (r.custom_item_id) return `c:${r.custom_item_id}`;
  return null;
}

export function registerMergeBins(server: McpServer): void {
  server.registerTool(
    "merge_bins",
    {
      title: "Merge Bins",
      description:
        "Move all items from source bin into target bin, then delete source. If an item happens to be in both bins, the source assignment is dropped (target wins). DESTRUCTIVE — confirm with user. Present source/target names and item counts before calling.",
      inputSchema: INPUT.shape,
    },
    async (args, extra) => {
      const auth = requireAuthInfo(extra.authInfo);
      const { user, supabase } = getAuthContext(auth);
      const year = getDefaultCampYear();

      if (args.source_bin_id === args.target_bin_id) {
        throw mcpError(MCP_INVALID_PARAMS, "source_bin_id and target_bin_id must differ");
      }

      // 1. Verify both bins owned by user + scoped to current year. Single
      //    SELECT with IN() — must return exactly 2 rows or one is missing.
      const binsRes = await supabase
        .from("pack_bins")
        .select("id, name")
        .in("id", [args.source_bin_id, args.target_bin_id])
        .eq("user_id", user.id)
        .eq("year", year);
      throwSupabaseError(binsRes.error, "merge_bins");
      const bins = binsRes.data ?? [];
      if (bins.length !== 2) {
        throw mcpError(MCP_INVALID_PARAMS, "One or both bins not found for the current camp year");
      }

      // 2. Fetch existing items in both bins. RLS already scopes to bins owned
      //    by auth.uid() — the IN() filter is just an optimization.
      const itemsRes = await supabase
        .from("pack_bin_items")
        .select("id, bin_id, item_id, custom_item_id")
        .in("bin_id", [args.source_bin_id, args.target_bin_id]);
      throwSupabaseError(itemsRes.error, "merge_bins");
      const allItems = (itemsRes.data ?? []) as BinItemRow[];

      // 3. Compute conflict source rows: source rows whose (item_id or
      //    custom_item_id) is already present in target.
      const targetKeys = new Set(
        allItems.filter((r) => r.bin_id === args.target_bin_id).map(rowKey).filter((k): k is string => k !== null),
      );
      const sourceRows = allItems.filter((r) => r.bin_id === args.source_bin_id);
      const conflicts = sourceRows.filter((r) => {
        const k = rowKey(r);
        return k !== null && targetKeys.has(k);
      });
      const moves = sourceRows.filter((r) => !conflicts.some((c) => c.id === r.id));

      // 4. Delete conflict rows from source. Avoids the (bin_id, item_id) /
      //    (bin_id, custom_item_id) unique-index collision when we UPDATE the
      //    rest to target's bin_id (indexes from migration 00279).
      if (conflicts.length > 0) {
        const del = await supabase
          .from("pack_bin_items")
          .delete()
          .in(
            "id",
            conflicts.map((c) => c.id),
          );
        throwSupabaseError(del.error, "merge_bins");
      }

      // 5. Move remaining source rows to target.
      if (moves.length > 0) {
        const upd = await supabase
          .from("pack_bin_items")
          .update({ bin_id: args.target_bin_id })
          .eq("bin_id", args.source_bin_id);
        throwSupabaseError(upd.error, "merge_bins");
      }

      // 6. Delete source bin. pack_bin_items.bin_id ON DELETE CASCADE catches
      //    any stragglers (shouldn't happen but defensive).
      const delBin = await supabase
        .from("pack_bins")
        .delete()
        .eq("id", args.source_bin_id)
        .eq("user_id", user.id);
      throwSupabaseError(delBin.error, "merge_bins");

      const payload = {
        merged: true,
        source_bin_id: args.source_bin_id,
        target_bin_id: args.target_bin_id,
        moved_count: moves.length,
        deduped_count: conflicts.length,
      };
      return {
        content: [{ type: "text", text: JSON.stringify(payload) }],
        structuredContent: payload,
      };
    },
  );
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node_modules/.bin/vitest run src/lib/mcp/tools/merge-bins.test.ts`
Expected: PASS (5/5).

- [ ] **Step 5: Lint + tsc**

Run: `node_modules/.bin/biome check src/lib/mcp/tools/merge-bins.ts src/lib/mcp/tools/merge-bins.test.ts && node_modules/.bin/tsc --noEmit`
Expected: both clean.

- [ ] **Step 6: Commit**

```bash
git add src/lib/mcp/tools/merge-bins.ts src/lib/mcp/tools/merge-bins.test.ts
git commit -m "feat(mcp): add merge_bins tool with conflict dedupe (target wins)"
```

---

## Task 6: Register all 4 new tools in server.ts

**Files:**

- Modify: `src/lib/mcp/server.ts`

- [ ] **Step 1: Add register imports + calls**

Open `src/lib/mcp/server.ts` and add the 4 imports + 4 register calls. The final file should look like:

```ts
import { createMcpHandler, withMcpAuth } from "mcp-handler";

import { verifyToken } from "./auth";
import { registerAddPackingItem } from "./tools/add-packing-item";
import { registerAssignItemToBin } from "./tools/assign-item-to-bin";
import { registerBulkAssignItemsToBins } from "./tools/bulk-assign-items-to-bins";
import { registerCreateBin } from "./tools/create-bin";
import { registerDeleteBin } from "./tools/delete-bin";
import { registerGetMyPackingList } from "./tools/get-my-packing-list";
import { registerListMyBins } from "./tools/list-my-bins";
import { registerMergeBins } from "./tools/merge-bins";
import { registerRenameBin } from "./tools/rename-bin";
import { registerSearchPackingList } from "./tools/search-packing-list";
import { registerUpdateItemStatus } from "./tools/update-item-status";
import { registerWhatAmIMissing } from "./tools/what-am-i-missing";

const baseHandler = createMcpHandler(
  (server) => {
    registerSearchPackingList(server);
    registerGetMyPackingList(server);
    registerAddPackingItem(server);
    registerUpdateItemStatus(server);
    registerListMyBins(server);
    registerCreateBin(server);
    registerAssignItemToBin(server);
    registerBulkAssignItemsToBins(server);
    registerDeleteBin(server);
    registerRenameBin(server);
    registerMergeBins(server);
    registerWhatAmIMissing(server);
  },
  {
    serverInfo: { name: "waffles-camp-packing", version: "0.2.0" },
    capabilities: { tools: {} },
  },
  {
    basePath: "/api",
    maxDuration: 60,
    verboseLogs: process.env.NODE_ENV !== "production",
  },
);

export const mcpHandler = withMcpAuth(baseHandler, verifyToken, {
  required: false,
  resourceMetadataPath: "/.well-known/oauth-protected-resource",
});
```

Note: bumped `version` from `0.1.0` → `0.2.0` to signal the V2 tool surface.

- [ ] **Step 2: Run all MCP tests to verify the wiring still passes**

Run: `node_modules/.bin/vitest run src/lib/mcp src/app/api/mcp`
Expected: every existing test still passes, plus the 4 new tool test suites all green.

- [ ] **Step 3: Lint + tsc**

Run: `node_modules/.bin/biome check src/lib/mcp/server.ts && node_modules/.bin/tsc --noEmit`
Expected: both clean.

- [ ] **Step 4: Commit**

```bash
git add src/lib/mcp/server.ts
git commit -m "feat(mcp): register V2 tools (bulk_assign, delete_bin, rename_bin, merge_bins)"
```

---

## Task 7: Extend integration test for tools/list

**Files:**

- Modify: `src/app/api/mcp/route.test.ts`

- [ ] **Step 1: Add the 4 new tool names to the tools/list assertion**

Find the existing test in `src/app/api/mcp/route.test.ts` that asserts `tools/list` returns a known set of names. Extend the assertions to include the 4 new names.

Locate the block that looks like:

```ts
expect(text).toContain("search_packing_list");
expect(text).toContain("get_my_packing_list");
```

Add the 4 new names directly after:

```ts
expect(text).toContain("bulk_assign_items_to_bins");
expect(text).toContain("delete_bin");
expect(text).toContain("rename_bin");
expect(text).toContain("merge_bins");
```

- [ ] **Step 2: Run the integration test**

Run: `node_modules/.bin/vitest run src/app/api/mcp/route.test.ts`
Expected: PASS (existing tests + the strengthened `tools/list` assertion).

- [ ] **Step 3: Commit**

```bash
git add src/app/api/mcp/route.test.ts
git commit -m "test(mcp): integration assertion includes V2 tool names"
```

---

## Task 8: Update docs/api/README.md

**Files:**

- Modify: `docs/api/README.md`

- [ ] **Step 1: Update the MCP tool list**

In `docs/api/README.md`, find the `## /api/mcp` section. Update the `**Tools:**` bullet to include the new tools. The bullet should read:

```markdown
- **Tools:** `search_packing_list` (noauth), `get_my_packing_list`, `add_packing_item`,
  `update_item_status`, `list_my_bins`, `create_bin`, `assign_item_to_bin`,
  `bulk_assign_items_to_bins`, `delete_bin`, `rename_bin`, `merge_bins`,
  `what_am_i_missing`.
```

Replace the existing `**Tools:**` bullet with the new one — the wording is the same shape, only the names changed.

- [ ] **Step 2: Commit**

```bash
git add docs/api/README.md
git commit -m "docs(mcp): list V2 tools (bulk_assign, delete_bin, rename_bin, merge_bins)"
```

---

## Task 9: Push branch + open PR

- [ ] **Step 1: Push the branch**

```bash
git push -u origin feat/mcp-bulk-assign-bin-mgmt
```

- [ ] **Step 2: Create PR**

```bash
gh pr create --title "feat(mcp): V2 — bulk_assign + delete/rename/merge bin tools" --body "$(cat <<'EOF'
## Summary

Adds 4 oauth2 MCP tools so ChatGPT can sort, rename, and consolidate packing bins in one conversation:

- \`bulk_assign_items_to_bins\` — N pairs in one call, partial success per row, last-wins dedupe by \`(item_id, is_custom)\`.
- \`delete_bin\` (DESTRUCTIVE) — deletes a bin; \`pack_bin_items.bin_id ON DELETE CASCADE\` cascades assignments.
- \`rename_bin\` — UPDATE name; idempotent.
- \`merge_bins\` (DESTRUCTIVE) — moves source items into target, target-wins on (item_id) conflicts, deletes source.

Refactor: per-pair assign logic extracted into \`src/lib/mcp/tools/_shared/bin-helpers.ts::assignOneItemToBin\` and consumed by both the existing single tool and the new bulk tool.

No schema changes. No new auth flow.

Spec: \`docs/superpowers/specs/2026-06-11-mcp-bulk-assign-bin-management-design.md\`.

## Test plan

- [x] Vitest: 4 new tool test suites + helper tests + extended integration tools/list assertion
- [x] Biome + tsc clean
- [ ] Manual: \`bulk_assign_items_to_bins\` via ChatGPT — verify primer description triggers list_my_bins + user-question workflow
- [ ] Manual: \`delete_bin\` via ChatGPT — confirmation prompt, then portal reflects removal
- [ ] Manual: \`merge_bins\` via ChatGPT — items consolidate, source disappears
- [ ] Manual: \`rename_bin\` via ChatGPT — name updates in portal
EOF
)"
```

- [ ] **Step 3: Enable Graphite auto-merge**

```bash
PR=$(gh pr list --head feat/mcp-bulk-assign-bin-mgmt --json number --jq '.[0].number')
gh pr merge "$PR" --auto --squash
```

---

## Self-Review

### Spec coverage check

| Spec section | Covered by task |
|---|---|
| `bulk_assign_items_to_bins` tool | T2 |
| `delete_bin` tool | T3 |
| `rename_bin` tool | T4 |
| `merge_bins` tool | T5 |
| Shared `assignOneItemToBin` refactor | T1 |
| Existing `assign_item_to_bin` collapses to helper call | T1 step 5 |
| Server registration of 4 new tools | T6 |
| Integration test extension | T7 |
| Docs update | T8 |
| Cascade verification on `pack_bin_items.bin_id` | Already confirmed in T3 / T5 (migration 00279) |
| Workflow primer in `bulk_assign` description | T2 step 3 (description text) |
| Sanitized error messages | All tools use existing `throwSupabaseError` / `mcpError` (T3-T5 step 3) |
| Per-row error structure with `error_code` | T2 step 3 (`rowFromResult` helper) |
| Year auto-scoping | Each tool calls `getDefaultCampYear()` (T2-T5 step 3) |

No gaps.

### Type consistency check

- `AssignOneResult` defined in T1 → consumed in T2 step 3 with matching shape (`{ok:true, bin_item_id, bin_name}` / `{ok:false, code, error}`).
- All 4 new register functions follow the naming pattern `register<PascalCaseName>(server: McpServer): void`. T6 imports use these exact names.
- `ResultRow.error_code` in T2 matches the tests' assertion `error_code: -32602`.
- `payload.deduped` in T2 step 3 matches the test's `state.deduped`.

### Placeholder scan

No "TBD", "TODO", "implement later", "similar to Task N", or hand-waved error handling. Each step has the full code or the full command.
