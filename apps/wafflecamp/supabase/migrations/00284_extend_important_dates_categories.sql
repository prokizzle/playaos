-- WAFW-410 — extend important_dates.category to include meeting/burn/on_playa.
-- Original constraint set in migration 00012. Existing rows keep their current
-- category values; all are still valid under the expanded allow-list.

ALTER TABLE important_dates DROP CONSTRAINT important_dates_category_check;
ALTER TABLE important_dates ADD CONSTRAINT important_dates_category_check
  CHECK (
    category IN (
      'dues',
      'documents',
      'tickets',
      'event',
      'meeting',
      'burn',
      'on_playa',
      'other'
    )
  );
