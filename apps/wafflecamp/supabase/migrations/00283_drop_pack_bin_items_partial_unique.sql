-- Revert migration 00282. Two reasons surfaced in PR #466 review:
--
-- 1. PostgREST `onConflict` cannot target partial unique indexes — only true
--    UNIQUE CONSTRAINTs. The MCP assign_item_to_bin tool's upsert path would
--    fail at runtime against these indexes.
--
-- 2. The constraints scope by (item_id, year) globally, not per-user. Two
--    different users assigning the same catalog item to their own bins would
--    collide — actively wrong.
--
-- Proper per-user uniqueness would require either a new `user_id` column on
-- pack_bin_items (data migration + backfill) or a deferred trigger-based
-- check. Neither fits V1 scope. Drop the bad indexes; the MCP tool reverts
-- to check-then-write semantics (race is bounded by sequential LLM tool
-- calls in a single user's session).

DROP INDEX IF EXISTS public.pack_bin_items_default_item_year_key;
DROP INDEX IF EXISTS public.pack_bin_items_custom_item_year_key;
