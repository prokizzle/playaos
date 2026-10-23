-- Enforce "one bin per (item, year)" at the database level so concurrent
-- assign_item_to_bin calls can't race and produce duplicate rows. Item rows
-- come in two flavors (default item_id or custom_item_id) — each gets its
-- own partial unique index so NULL on the unused column doesn't block legit
-- rows on the other side.
--
-- Once these indexes are in place, the MCP tool can switch to UPSERT
-- (insert ... ON CONFLICT DO UPDATE SET bin_id = excluded.bin_id), which
-- is atomic — the check-then-insert race goes away entirely.

CREATE UNIQUE INDEX IF NOT EXISTS pack_bin_items_default_item_year_key
  ON public.pack_bin_items (item_id, year)
  WHERE item_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS pack_bin_items_custom_item_year_key
  ON public.pack_bin_items (custom_item_id, year)
  WHERE custom_item_id IS NOT NULL;
