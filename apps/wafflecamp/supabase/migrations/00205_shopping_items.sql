-- Shopping Items table for procurement tracking
-- Uses text check constraint for status (independent of task_status enum)

CREATE TABLE shopping_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  quantity integer,
  unit_cost decimal,
  store text,
  notes text,
  status text NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'completed', 'cancelled')),
  assignee_id uuid REFERENCES profiles(id),
  team text,
  due_date date,
  inventory_item_id uuid REFERENCES inventory_items(id),
  year integer NOT NULL DEFAULT EXTRACT(year FROM CURRENT_DATE)::int,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- RLS
ALTER TABLE shopping_items ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can view shopping items"
  ON shopping_items FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role = 'admin'
    )
  );

CREATE POLICY "Admins can insert shopping items"
  ON shopping_items FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role = 'admin'
    )
  );

CREATE POLICY "Admins can update shopping items"
  ON shopping_items FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role = 'admin'
    )
  );

CREATE POLICY "Admins can delete shopping items"
  ON shopping_items FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role = 'admin'
    )
  );

-- Indexes
CREATE INDEX idx_shopping_items_year_status ON shopping_items(year, status);
CREATE INDEX idx_shopping_items_inventory ON shopping_items(inventory_item_id) WHERE inventory_item_id IS NOT NULL;
