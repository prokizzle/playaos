-- Enforce uniqueness of (user_id, year, sort_order) on pack_bins so concurrent
-- inserts (e.g. multiple MCP create_bin calls) can't collide on a stale max+1
-- computation. The application layer now retries on the unique-violation error
-- code 23505 instead of guessing the next slot.

CREATE UNIQUE INDEX IF NOT EXISTS pack_bins_user_year_sort_order_key
  ON public.pack_bins (user_id, year, sort_order);
