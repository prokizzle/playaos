# 060. Nullable `profiles.email` for account-less members

## Status

Accepted — 2026-07-29

## Context

Camps do not join as individuals. Households, RVs, and crews arrive as units, and a
meaningful share of the people in them will **never have an account**: a partner who
doesn't want one, a child, an RV-mate who is happy for the group leader to handle
everything.

They still have to exist in the system. The camp counts them for meals, shelter,
vehicle passes, headcounts, and dues. A roster that omits them produces wrong food
orders and wrong space planning — the exact failures the product exists to prevent.

Member groups (ADR-059) made this concrete: a group leader is the single point of
contact for their crew and enters their people directly. PLA-975 part 1 decoupled the
invite from the add, so a leader can now add someone without emailing them. But
`profiles.email` is `NOT NULL`, so a person with **no email address at all** still
cannot be represented.

Relevant existing shape, verified against production (`exampleprojectrefaaa`):

| Column | State | Implication |
|---|---|---|
| `supabase_user_id` | nullable; unique index is **partial** (`WHERE supabase_user_id IS NOT NULL`) | Profiles can exist indefinitely with no auth account. Already supported. |
| `email` | **`NOT NULL`** (citext) | The sole blocker. |
| `email` uniqueness | none — only a plain btree `idx_profiles_email` | Duplicate addresses are already legal; ingest de-duplicates in application code. |

So "in the system but never logs in" is already a first-class state. Only the address
requirement stands in the way.

## Decision

**Make `profiles.email` nullable.**

`NULL` means "this person has no email address on file" — not "unknown" and not
"pending". A profile with `email IS NULL` is a full roster member: it counts for
logistics, can hold camp-year data, and can be managed by its group leader. It simply
cannot be emailed or invited until an address is added.

Consequences that follow from the decision, and are enforced rather than assumed:

- **Every email-sending path must skip, not fail, on a null address.** A member without
  an address is a normal state, so it must never surface as an error or a delivery
  failure.
- **Adding an address later is narrowly scoped.** `email` stays in
  `LEADER_FORBIDDEN_FIELDS` for general edits. A leader may set it **only** while
  `supabase_user_id IS NULL AND email IS NULL` — filling a blank, never changing an
  existing address. Allowing a general edit would make it an account-takeover path:
  change the address, then invite, then own the account.
- **Uniqueness is unchanged.** `email` was never unique, so nullability introduces no
  new collision semantics. Ingest continues to de-duplicate by address in application
  code, and simply cannot match a member who has none.

## Rationale

**A nullable column models the fact directly.** The person genuinely has no address.
Any encoding that stores something else has to be decoded correctly at every read, and
one missed decode sends real mail to a fake destination.

**TypeScript makes the migration tractable.** Flipping the Drizzle column to nullable
changes the inferred type to `string | null`, so `tsc` enumerates every consumer
mechanically. The blast radius is large (~231 `.email` reads across portal and
portal-data) but it is *discoverable*, not a matter of grep-and-hope. That property is
the main reason this is safe to do at this size.

**The alternative is worse in the failure case.** A synthetic placeholder
(`no-email+<uuid>@invalid`) avoids the migration, but every address becomes suspect: the
type system stops distinguishing "has an address" from "has a fake one", contact sync
exports garbage, and a bounce-handling path can mark real members undeliverable. The
migration cost is paid once; placeholder cost is paid on every future read.

## Alternatives Considered

**Synthetic placeholder addresses.** No migration, no type churn. Rejected: it moves the
problem from the type system (where the compiler finds every site) into runtime string
inspection (where nothing does). It also pollutes exports and risks outbound mail to
invalid addresses, which damages sending reputation.

**A separate `roster_members` table for account-less people.** Clean separation, no
change to `profiles`. Rejected: every feature that consumes members — dues, shifts,
shelter, packing, headcounts — would need to union two tables, and a person who later
claims an account would have to migrate between them. It converts a nullable column into
a permanent structural fork.

**Keep `NOT NULL` and require an address.** Simplest. Rejected because it does not solve
the problem: camps would enter fake addresses by hand, which is the placeholder option
with no guard rails at all.

## Consequences

- One migration: `ALTER TABLE public.profiles ALTER COLUMN email DROP NOT NULL`. It is
  metadata-only and takes no table rewrite, but still runs under the repo's
  `lock_timeout` / `statement_timeout` guards.
- **This is a widening change and is not trivially reversible.** Restoring `NOT NULL`
  requires backfilling every null first. Treat it as one-way.
- All existing rows are unaffected; nothing is backfilled.
- Consumers must handle `string | null`. The compiler surfaces them; each is resolved on
  its merits (skip the send, render a dash, exclude from sync) rather than with a blanket
  `?? ""`, which would reintroduce the placeholder problem in a subtler form.
- Reads that legitimately require an address — auth, invites, transactional mail — now
  fail closed with a clear reason instead of relying on a column guarantee.

## Related

- [ADR-059: Camp member groups + group leaders](059-camp-member-groups-group-leaders.md)
- [ADR-018: Supabase Auth as the account source](018-supabase-auth-account-source.md)
- PLA-975 — leader adds members who never log in
