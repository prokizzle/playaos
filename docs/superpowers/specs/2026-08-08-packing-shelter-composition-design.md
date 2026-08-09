# Three-layer packing list with shelter-aware defaults

Date: 2026-08-08
Status: Approved, not yet planned

## Problem

The packing list is a static TypeScript constant copied into each org at creation. Three defects follow from that:

**Camps are frozen at their creation date.** `seedDefaultPackingList` runs once, guarded by an existence check, and physically copies `DEFAULT_PACKING_LIST` into `packing_list_items`. A camp created in 2025 can never receive an improvement to the base list. There is no mechanism by which it could.

**Nothing knows what you sleep in.** `shelters.shelter_type` already distinguishes rv, shiftpod, tent, hexayurt, car, truck, van, and trailer, and `shelter_assignments` already links a member to one. The packing list ignores all of it, so a shiftpod camper reads tent-stake advice and an RV camper reads both.

**The content is one blog post.** The file header credits Jessie Newburn's list and says "Regenerate via the seed generator; do not hand-edit" — but no generator exists in the repo, so that instruction has never been enforceable. Some entries state contested advice as fact. "No under-tent tarp" is the clearest case: Surviving Burning Man argues against a tarp, while community gear advice favors a fitted footprint, and the list presents only one side.

Separately, "personal" is split across two unrelated stores — `personal_items` (global, keyed on `supabase_user_id`) and `member_packing_items` (org-scoped, keyed on `profiles.id` and year) — so a member's checkmarks do not follow them between the marketing dashboard and their camp portal.

## Goals

- A curated global base list that is researched, cited, and shelter-tagged, and that every camp and person sees updates to without a redeploy.
- Composition of three layers — global, camp, personal — resolved at read time instead of copied at seed time.
- Shelter filtering that infers the caller's shelter rather than requiring it as an argument.
- One place for item status, keyed so it survives regeneration of the base.

## Non-goals

- Replacing `packing_catalog_items`. It stays exactly as it is: a community-submitted, vote-ranked pool with a different trust level from the curated base. A maintainer may later promote a high-vote catalog item into the template; that promotion flow is not in this spec.
- Container/organizer features (`containers`, `personal_items.container_id`) are untouched.
- Any change to the checklist domain (`checklist_categories` / `checklist_items`), which shares a seeding function but not this problem.

## Architecture

### Layers

| Layer | Table | State |
|---|---|---|
| Global base | `packing_template_items` | New |
| Camp | `packing_list_items` | Exists, `org_id`-scoped |
| Personal | `personal_items` | Exists, `supabase_user_id`-scoped |

Personal is deliberately the global-scoped store, not the org-scoped one: a person's own gear is a fact about them, not about the camp they are in this year, and it should survive changing camps.

### Identity

Global items carry a stable `slug` (`shelter/rebar-caps`) in addition to a uuid primary key. Every hide, override, and status row references the slug.

This is the load-bearing decision in the design. The base list is regenerated wholesale by a generator, which means uuids are not stable across regenerations. Keying anything user-owned to a uuid would orphan it on the next regeneration. Slugs are assigned by the generator from category and name and are stable as long as the item means the same thing.

### Resolution

```
resolved = (global − hidden) + camp adds + personal adds
```

with `notes` and `qty` taken from the highest layer that specifies them (personal beats camp beats global), and the shelter filter applied last.

An item is included by the shelter filter when it declares no shelters at all (universal) or when it declares the caller's shelter. An item that declares shelters the caller does not have is excluded. Absent means universal — most items are, and requiring every item to enumerate nine shelter types would make "universal" something an author must remember to declare rather than the default.

One resolver function serves all three consumers: the MCP tools, `/dashboard/packing`, and `/member/packing`.

### Hides and overrides

Two hide tables rather than one with a nullable owner:

- `packing_template_hides_org` — (`org_id`, `slug`)
- `packing_template_hides_user` — (`supabase_user_id`, `slug`)

Each gets an RLS policy that is a plain equality check. A single table with a nullable owner column would need a branching policy, which is the shape that produced the deny-all incidents in ADR-061.

Overrides do not get their own tables. A camp overriding a note writes a `packing_list_items` row carrying the base slug in a new `overrides_slug` column; a person does the same in `personal_items`. The resolver treats a row with `overrides_slug` set as a patch on the base item rather than a new item. Neither layer may change a base item's `name` — the name is what the slug encodes, and letting it drift would break the join.

### Status

One store — `packing_item_status` — keyed `(supabase_user_id, slug, year)` and holding `have | need | packed | nope`. It works identically for a global item, a camp add, and a personal add, because camp and personal adds are given slugs too (`camp:<uuid>` / `me:<uuid>`).

`member_packing_items` migrates into it and is dropped. This is the piece that makes the MCP have one write path instead of two.

Two consequences worth stating, because both are easy to miss:

- `personal_items.status` becomes redundant and is dropped in the same migration. Leaving it would give one item two statuses that silently disagree.
- `personal_items` has no `year` column while status is year-keyed. That is intentional: a personal item is a thing you own across years, and only its status is per-year. The resolver joins the two, so the same tent shows up every year with a fresh unchecked status.

## Content rebuild

`packing_template_items` is populated by a real generator committed alongside the data it produces, so the "do not hand-edit" header becomes true.

Item shape:

```ts
{
  slug: "shelter/rebar-caps",
  category: "Shelter & Setup",
  name: "Rebar caps or tennis balls",
  notes: "Uncapped rebar is an impalement hazard; exposed rebar must be capped or marked.",
  shelters: ["tent", "hexayurt", "shiftpod"],  // absent = universal
  qty: null,
  unit: null,
  source: "https://survival.burningman.org/survival-health-and-safety/survival/",
  contested: null,
}
```

`source` is populated where the advice is contested, safety-relevant, or shelter-specific — a quantity, a spec, or a claim someone could reasonably dispute. It is left null for "sunscreen".

`contested` carries a disagreement instead of resolving it. The under-tent tarp becomes one item stating both positions and naming who argues each, rather than an assertion.

Categories restructure around the official Survival Guide's own spine (**You Must Bring** / **You Should Bring**) rather than a blog's ordering, with shelter-specific material in a `Shelter & Setup` category that the tag filter narrows.

### Research basis

Primary sources, in descending authority:

1. Burning Man 2026 Survival Guide — `survival.burningman.org` and the BMSG 2026 PDF. Source of official quantities: 1.5 gallons of water per person per day, hand sanitizer at 60%+ alcohol, 12-inch tent stakes, a 5-gallon bucket with liners, structures 20 feet from burning things, fires elevated at least 6 inches.
2. Burning Man Project preparation pages — Securing Your Structure, Generators, Gray Water Disposal, RV Guidelines.
3. Shiftpod manufacturer documentation and the SP3 manual — documents ~106 sq ft floor, 6'4" walls, 6'11" center height, 68 lb packed, six mid-wall attachment points, six corner grommets, six 12-inch stakes, twelve tie lines.
4. Community: ePlaya, r/BurningMan, Shiftpod Fan Club, long-running burner gear guides.

The three cited research reports backing this rebuild are committed to `docs/research/2026-08-08-packing/` alongside the generator, so a future maintainer can check a claim without re-running the research.

**Where sources are silent, the seed says so.** The research found no dependable model-specific anchor, port, or cooling specification for Shiftpod 1 and 2. Those items state the gap and tell the reader to verify the physical unit, rather than inventing a spec. An item asserting a number we cannot cite is worse than no item.

## MCP surface

`playaos_get_packing_template` gains an optional `shelter` parameter. When omitted, shelter resolves in order:

1. explicit `shelter` argument
2. the caller's `shelter_assignments` → `shelters.shelter_type` for the active year
3. `global_accounts.preferred_shelter` — a new nullable column, constrained to the same value set as `shelters.shelter_type`. It lives on the global account rather than `profiles` because it is a fact about the person, and because the marketing dashboard has no org context to read a per-org field from.
4. unfiltered

Step 2 is ambiguous when a person belongs to more than one camp and has an assignment in each. In that case, skip to step 3 rather than picking one arbitrarily; a wrong inferred shelter is worse than no filter, because the caller cannot see that filtering happened.

So a member assigned to a shiftpod gets a shiftpod-filtered list with no argument.

`playaos_my_resolved_packing_list` is added, returning the merged three-layer view with status. `playaos_my_packing_list` stays as the raw personal-layer read — it has a distinct meaning ("what have I personally added") and existing callers depend on it.

The response is filtered before serialization. An unfiltered template is a large payload and the whole point of the shelter tag is to not send RV plumbing to a tent camper.

## Migration

### New table and backfill

Create `packing_template_items`, the two hide tables, and the status table. Seed the template from the generator.

### Existing camps

Camps seeded before this change hold a physical copy of the old 301 items, which would duplicate the new base. Per camp, for each `packing_list_items` row:

| Condition | Action |
|---|---|
| Name matches no base item | Keep as a camp add |
| Matches a base item, notes unedited, no member status | Delete — the base now covers it |
| Matches a base item, notes edited | Convert to an override row (`overrides_slug` set, notes preserved) |
| Matches a base item, has member status | Convert to an override, and carry the status into the new status table |

Name matching is exact against the old `DEFAULT_PACKING_LIST`, which is in git and therefore a fixed, testable input. Every branch gets a test.

### Deprecations

- `seedDefaultPackingList` stops copying items into new orgs. New orgs start with an empty camp layer and compose against the base. The function is removed rather than left as a no-op, and its two callers (`apps/platform/src/app/orgs/new/actions.ts`, `scripts/seed-reviewer-demo.ts`) are updated.
- `member_packing_items` and `member_custom_packing_items` migrate into the unified status store and personal layer, then drop.
- `DEFAULT_PACKING_LIST` is deleted once `services/api/src/routes/public/packing-list.ts` reads the template table instead.

## Testing

The resolver is pure, so it is unit-tested per merge rule:

- hide beats base
- personal note beats camp note beats base note
- personal add and camp add both appear
- shelter filter excludes an item tagged for other shelters only
- shelter filter includes an untagged item
- a base item whose slug is hidden by the org is still visible to a user in a different org

Each of these is mutation-checked: disable the rule in the resolver and confirm the specific test fails. This repo has shipped vacuous tests recently — one landed in PR #1760 in this same session, where env was poisoned after the module had already been evaluated — and a merge resolver is exactly the kind of pure function where an assertion can look right and test nothing.

The migration gets one test per row of the dedupe table above, driven off the real `DEFAULT_PACKING_LIST` as fixture input.

RLS on the three new tables gets runtime coverage via `pnpm test:rls`, not just a static policy read. Per ADR-061 the static audit cannot distinguish a working policy from one keyed on a claim browser sessions never send.

## Risks

**The migration deletes camp data.** The untouched-and-unedited branch is a delete. It is guarded by exact name match plus no-status plus no-edit, but it is still a delete against every existing org. It runs in a transaction per org and is preceded by a dry-run mode that reports counts per branch without writing.

**Slug stability is an assumption.** If a regeneration renames an item, its slug changes and any hide, override, or status keyed to the old slug is orphaned. The generator emits a slug diff against the committed previous version, and a changed slug requires an explicit alias entry rather than passing silently.

**Scope.** This is a schema change, a content rebuild, a resolver, an MCP contract change, and a data migration. It is one spec because the pieces are not independently shippable — the base table without the resolver changes nothing user-visible, and the resolver without the migration double-counts every existing camp's items. The implementation plan should still stage it so each stage is independently verifiable.

## ADR

Warranted. This adds tables, changes an established seeding convention, and alters a published MCP tool contract. Ship `docs/decisions/NNN-packing-list-composition.md` in the same PR as the schema change.
