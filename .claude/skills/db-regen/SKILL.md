---
name: db-regen
description: "Regenerate Supabase types and Drizzle schema after database migrations. Runs pnpm db:types and pnpm db:pull, then applies the 4 known post-pull fixes (tsvector custom type, auth.users stub, empty-string defaults, usersInAuth relation cleanup). Use after applying migrations or when build fails on unknown table names."
user-invocable: true
---

# Regenerate Database Types & Drizzle Schema

## When to Use
- After applying a new Supabase migration
- When build fails with "not assignable to parameter of type" for a table name
- When `database.types.ts` or Drizzle schema is out of date
- User runs `/db-regen`

## Prerequisites
- `supabase start` must be running (local DB on port 54322)
- Migrations must already be applied (`supabase db push --local` or `supabase start`)

## Steps

### 1. Regenerate Supabase Types
```bash
pnpm db:types
```
This regenerates `src/types/database.ts` from the local Supabase instance.

### 2. Regenerate Drizzle Schema
```bash
pnpm db:pull
```
This re-introspects the DB and overwrites `src/lib/drizzle/schema/schema.ts` and `relations.ts`.

### 3. Apply Known Post-Pull Fixes

After `drizzle-kit pull`, the generated schema has 6 known issues that MUST be fixed:

#### Fix A: Add imports and custom type definitions
The pull strips `customType` and `pgSchema` imports and the tsvector/auth stubs.

**In `src/lib/drizzle/schema/schema.ts`:**
- Add `customType` and `pgSchema` to the `drizzle-orm/pg-core` import
- Add the tsvector custom type definition after imports:
  ```ts
  const tsvector = customType<{ data: string }>({
    dataType() {
      return "tsvector";
    },
  });
  ```
- Add the auth.users stub:
  ```ts
  const authSchema = pgSchema("auth");
  export const usersInAuth = authSchema.table("users", {
    id: uuid().primaryKey().notNull(),
  });
  ```

#### Fix B: Replace tsvector column type
Search for `unknown("search_vector")` in schema.ts and replace with `tsvector("search_vector")`.
Also remove the `// TODO: failed to parse database type 'tsvector'` comment above it.

#### Fix C: Fix empty-string defaults
Search for `.default(')` (broken escape) in schema.ts and replace with `.default('')`.
This typically affects `firstName` and `lastName` columns in the profiles table.

#### Fix D: Replace bare `users.id` foreign key references
Search for `foreignColumns: [users.id]` in schema.ts and replace ALL occurrences with `foreignColumns: [usersInAuth.id]`.
The pull generates references to a bare `users` variable for auth.users FKs — our stub exports it as `usersInAuth`.

#### Fix E: Fix swapped index operator classes
Drizzle introspection sometimes swaps operator classes on composite indexes (e.g., putting `int4_ops` on a uuid column and `uuid_ops` on an integer column). Check all `index(...)` definitions in schema.ts and verify each `.op("...")` matches its column type:
- `uuid` columns → `uuid_ops`
- `integer` columns → `int4_ops`
- `text` columns → `text_ops`

Known affected index: `idx_member_checklist_progress_user_year` — the `userId` (uuid) and `year` (integer) ops get swapped.

#### Fix F: Strip `usersInAuth` from relations.ts
In `src/lib/drizzle/schema/relations.ts`:
1. Remove `usersInAuth` from the import statement on line 1
2. Remove ALL `usersInAuth: one(usersInAuth, { ... })` relation blocks (typically 3-4 lines each)
3. Remove the entire `export const usersInAuthRelations = relations(usersInAuth, ...)` block

Use a Python script for this since there are many occurrences:
```python
python3 -c "
import re
with open('src/lib/drizzle/schema/relations.ts', 'r') as f:
    content = f.read()
# Remove usersInAuth relation blocks
content = re.sub(r'\tusersInAuth: one\(usersInAuth, \{\n\t\tfields: \[.*?\],\n\t\treferences: \[usersInAuth\.id\]\n\t\}\),?\n', '', content)
# Remove usersInAuthRelations export
content = re.sub(r'export const usersInAuthRelations = relations\(usersInAuth.*?\}\)\);\n', '', content, flags=re.DOTALL)
# Remove usersInAuth from import
content = re.sub(r', usersInAuth,', ',', content)
content = re.sub(r'usersInAuth, ', '', content)
with open('src/lib/drizzle/schema/relations.ts', 'w') as f:
    f.write(content)
"
```

### 4. Verify

After applying all fixes:
1. Run `grep -c 'usersInAuth' src/lib/drizzle/schema/relations.ts` — should be 0
2. Run `grep -c 'unknown("search_vector")' src/lib/drizzle/schema/schema.ts` — should be 0
3. Run `grep -c "\.default(')" src/lib/drizzle/schema/schema.ts` — should be 0
4. Run `grep -c 'foreignColumns: \[users\.id\]' src/lib/drizzle/schema/schema.ts` — should be 0
5. Spot-check index `.op(...)` values match column types
6. Run `pnpm run build` to confirm TypeScript compiles

### 5. Summary
Show a diff summary of what changed: `git diff --stat` for the schema files.
