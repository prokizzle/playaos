# 004: Drizzle value vs complexity, and tsvector compatibility

## Context

The app uses **two data access layers**: Supabase JS (auth, RLS, real-time, most reads/writes) and **Drizzle ORM** (transactions, some complex queries, cron, webhooks). The Drizzle schema is **introspected** from the DB via `drizzle-kit pull` after Supabase migrations; migrations themselves are **Supabase-only** (`supabase/migrations/*.sql`).

We need to decide:

1. **Does Drizzle add enough value to justify its complexity?**
2. **How do we use tsvector column types, and do we need to improve Drizzle compatibility for them?**

---

## 1. Drizzle: value vs complexity

### Where Drizzle is used today

| Area | Usage | Purpose |
|------|--------|--------|
| Givebutter webhooks | `db.insert`, `db.execute`, (target: `db.transaction`) | Payments, dues, idempotency |
| Application actions | `db.update`, `db.execute` | Approve/reject, capacity checks |
| Fee calculator | `db.insert`, `sql` | Fee assignments, discount usage |
| Bulk gates | `db.execute(sql`...`)` | Single query instead of 8 |
| Cron (webhook-alerts, token-expiry, stale-bookings, draft-cleanup) | `db.execute(sql`...`)` | Aggregations, bulk updates |
| Inventory audit | `db.execute`, table refs | Audit query |

So: **~8 production call sites** (plus tests that mock `db`). The rest of the app (~100+ files) uses **Supabase** for DB access.

### Value Drizzle provides

- **Transactions** — `db.transaction()` for multi-table atomicity (webhooks, approvals, fee assignment). Supabase has no first-class transaction API for multi-step logic.
- **Complex SQL** — `db.execute(sql`...`)` with tagged templates: type-safe params, single round-trip for JOINs/aggregations. Replaces “N queries + client-side join” patterns.
- **Schema as types** — Introspected schema gives table/column types for query builder and raw SQL. Aligns with DB after `db:pull`.
- **Query builder** — Typed `db.insert().values()`, `db.update().set().where()` for simple CRUD where you already use Drizzle.

### Complexity Drizzle adds

- **Dual data layer** — Developers must choose Supabase vs Drizzle per use case; RLS vs no-RLS; real-time only via Supabase. Onboarding and “where do I query?” overhead.
- **Large introspected schema** — `schema.ts` is 3,400+ lines, one file. Pull includes auth, all tables, policies, indexes. No splitting by domain.
- **Post-pull fix ritual** — After every `db:pull`, 6 manual fixes are required (see `.claude/skills/db-regen/SKILL.md`):
  1. Re-add `customType` + `pgSchema` imports and **tsvector** custom type
  2. Re-add auth stub `usersInAuth` and fix `foreignColumns: [usersInAuth.id]`
  3. Replace `unknown("search_vector")` with `tsvector("search_vector")` (drizzle-kit doesn’t parse tsvector)
  4. Fix `.default(')` → `.default('')` (broken escape)
  5. Fix swapped index operator classes (e.g. uuid vs int4)
  6. Strip `usersInAuth` from `relations.ts` (Python script or by hand)
- **Testing** — Drizzle is mocked with queue-based fakes (e.g. givebutter tests, application actions tests). More brittle and verbose than mocking Supabase.
- **Migrations** — Drizzle does **not** run migrations. Supabase does. So you maintain Supabase migrations and then keep Drizzle schema in sync via pull + fixes.

### Recommendation: **Keep Drizzle, but contain its scope**

**Reasons to keep it:**

- **Transactions** are necessary for webhooks and approvals; Supabase doesn’t offer the same transaction story.
- **Complex reads** (e.g. bulk gates, cron aggregations) are already better as single SQL with `db.execute(sql`...`)`.
- The migration design doc’s direction (transaction safety first, then read consolidation) is sound and partially done.

**Ways to reduce complexity:**

1. **Don’t expand Drizzle to the whole app.** Keep the current split: Drizzle for transactions, complex server-side SQL, and cron; Supabase for auth, RLS-protected reads, real-time, and everything else.
2. **Automate post-pull fixes.** Turn the 6-step SKILL into a single script (e.g. `scripts/post-drizzle-pull.ts` or a small CLI) that runs after `pnpm db:pull` so humans don’t do it by hand.
3. **Document the “when to use which”** in CONTRIBUTING or a short “Data access” doc: “Use Drizzle when you need a transaction or a single complex SQL query; use Supabase for RLS and real-time.”
4. **Avoid pulling more tables into Drizzle usage than needed.** New features can stay on Supabase unless they need transactions or heavy JOINs.

**If we ever reconsider:** Removing Drizzle would mean reimplementing transactions (e.g. raw `postgres` or Supabase RPC that runs `BEGIN/COMMIT` in a function) and losing typed schema for those code paths. The main pain is the pull/fix cycle and dual mental model, not the call sites themselves—so automation and clear boundaries are the best lever.

---

## 2. tsvector: where and how it’s used

### Current usage

- **Single column:** `listings.search_vector` (table `listings`).
- **Definition:** Generated column, English FTS: title weighted `A`, body weighted `B`:
  ```sql
  search_vector tsvector GENERATED ALWAYS AS (
    setweight(to_tsvector('english', coalesce(title, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(body, '')), 'B')
  )
  ```
- **Index:** GIN on `search_vector` for fast `@@` queries.
- **Migration:** Defined in Supabase migration `00083_create_listings.sql`; Drizzle never creates it, only introspects it.

### Application code

- **No FTS query in app code yet.** There is no `WHERE search_vector @@ plainto_tsquery(...)` or `ts_rank` in `src/`. The column and index are ready for when listing search is implemented (e.g. “Camp List”-style search).
- **Drizzle schema:** Uses a **custom type** so the column is not `unknown`:
  ```ts
  const tsvector = customType<{ data: string }>({
    dataType() { return "tsvector"; },
  });
  // ...
  searchVector: tsvector("search_vector").generatedAlwaysAs(sql`(setweight(...))`),
  ```
- **GIN index** is declared with `.op("tsvector_ops")` on that column.

So tsvector is used **only for the listings table**, and only in the schema + migration; no runtime FTS yet.

### Do we need tsvector for “Drizzle compatibility”?

- **Schema compatibility:** Yes. Without the custom type, `drizzle-kit pull` emits `unknown("search_vector")`, which is wrong for types and for generated-column/introspection. The current **custom type + `generatedAlwaysAs`** is the right approach and is already in place.
- **Runtime compatibility:** When we add listing search, we’ll write a query that uses `search_vector` (e.g. `db.execute(sql`SELECT * FROM listings WHERE search_vector @@ plainto_tsquery('english', ${q}) ...`)`). We don’t need a special “tsvector type” at runtime for that; we only need the column to exist and the schema to reflect it. The custom type’s `data: string` is enough for TypeScript if we ever select the column; for FTS we’ll use raw SQL.

So:

- **We do need** the tsvector **custom type** in the Drizzle schema so that pull doesn’t leave `search_vector` as `unknown` and so the GIN index definition stays valid.
- **We don’t need** Drizzle to support tsvector as a first-class built-in type for our current or planned use. The custom type is sufficient.

### Recommendation: **Keep current tsvector approach; document it**

1. **Keep** the `tsvector` custom type and the `listings.search_vector` definition and GIN index as they are.
2. **Include** “Re-apply tsvector custom type and replace `unknown("search_vector")`” in the **automated** post-pull fix script so every pull doesn’t regress it.
3. **When adding listing search,** use `db.execute(sql`...`)` with `plainto_tsquery` / `to_tsquery` and optionally `ts_rank`; no need for a special Drizzle tsvector operator layer.
4. **If we add more FTS columns later** (e.g. on another table), reuse the same `tsvector` custom type and the same pattern (generated column in Supabase migration, same fix in post-pull script).

No change to Drizzle’s own codebase or “compatibility” is required; the project-only custom type and one-time (or scripted) fixes are enough.

---

## Summary

| Question | Conclusion |
|----------|------------|
| Does Drizzle add value? | Yes: transactions and complex SQL in a few critical paths. |
| Does it add too much complexity? | It adds meaningful complexity (two layers, big schema, post-pull fixes, test mocking). Containing scope and **automating post-pull fixes** keeps it net positive. |
| Keep or remove Drizzle? | **Keep**, with clear boundaries and automation. |
| How do we use tsvector? | One column: `listings.search_vector` (generated, GIN). No app FTS yet. |
| Do we need tsvector for Drizzle compatibility? | We need the **custom type** in our schema so pull doesn’t break the column; we don’t need built-in tsvector support in Drizzle. |
| Next steps | (1) Add a single script that runs after `db:pull` and applies all 6 fixes (including tsvector). (2) Document “when to use Drizzle vs Supabase” in CONTRIBUTING or a short doc. |
