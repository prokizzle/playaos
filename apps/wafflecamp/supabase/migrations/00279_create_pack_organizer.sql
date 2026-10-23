-- Migration: Create pack organizer tables for bin-based packing organization

CREATE TYPE pack_transport_type AS ENUM ('shipping', 'carrying', 'container');

CREATE TABLE pack_bins (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  transport_type pack_transport_type NOT NULL,
  sort_order INT DEFAULT 0,
  year INT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE pack_bin_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bin_id UUID NOT NULL REFERENCES pack_bins(id) ON DELETE CASCADE,
  item_id UUID REFERENCES packing_list_items(id) ON DELETE CASCADE,
  custom_item_id UUID REFERENCES member_custom_packing_items(id) ON DELETE CASCADE,
  year INT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT exactly_one_item CHECK (
    (item_id IS NOT NULL AND custom_item_id IS NULL) OR
    (item_id IS NULL AND custom_item_id IS NOT NULL)
  )
);

CREATE UNIQUE INDEX idx_pack_bin_items_item ON pack_bin_items (bin_id, item_id) WHERE item_id IS NOT NULL;
CREATE UNIQUE INDEX idx_pack_bin_items_custom_item ON pack_bin_items (bin_id, custom_item_id) WHERE custom_item_id IS NOT NULL;
CREATE INDEX idx_pack_bins_user_year ON pack_bins (user_id, year);
CREATE INDEX idx_pack_bin_items_bin ON pack_bin_items (bin_id);

ALTER TABLE pack_bins ENABLE ROW LEVEL SECURITY;
ALTER TABLE pack_bin_items ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Members can manage own bins" ON pack_bins
  FOR ALL USING (auth.uid() = user_id);

CREATE POLICY "Members can manage own bin items" ON pack_bin_items
  FOR ALL USING (bin_id IN (SELECT id FROM pack_bins WHERE user_id = auth.uid()));

COMMENT ON TABLE pack_bins IS 'Named containers for organizing packing items by transport method';
COMMENT ON TABLE pack_bin_items IS 'Join table assigning packing items to bins (exclusive: one item per bin)';
