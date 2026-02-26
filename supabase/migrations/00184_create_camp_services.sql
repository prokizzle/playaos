-- Configurable public services the camp offers. Each service can have
-- shift coverage, inventory, planning tools, and tasks. Links to existing
-- shift_types, inventory_items, and tasks via optional service_id.

CREATE TABLE camp_services (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT,
  sort_order INT NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true,

  -- Feature flags: when true, this service has its own shift coverage, inventory, planning, tasks
  has_shifts BOOLEAN NOT NULL DEFAULT false,
  has_inventory BOOLEAN NOT NULL DEFAULT false,
  has_planning BOOLEAN NOT NULL DEFAULT false,
  has_tasks BOOLEAN NOT NULL DEFAULT false,

  -- Optional: nav label or section for admin UI (e.g. "Kitchen", "Logistics")
  nav_label TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

COMMENT ON TABLE camp_services IS 'Configurable public services (e.g. Kitchen, Bike Fleet). Optional link for shifts, inventory, planning, tasks.';

CREATE INDEX idx_camp_services_slug ON camp_services(slug);
CREATE INDEX idx_camp_services_active_order ON camp_services(is_active, sort_order);

-- Link shift types to a service (e.g. "Waffle Lead" -> Kitchen service)
ALTER TABLE shift_types
  ADD COLUMN IF NOT EXISTS service_id UUID REFERENCES camp_services(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_shift_types_service ON shift_types(service_id);

-- Link inventory items to a service (e.g. kitchen supplies -> Kitchen service)
ALTER TABLE inventory_items
  ADD COLUMN IF NOT EXISTS service_id UUID REFERENCES camp_services(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_inventory_items_service ON inventory_items(service_id);

-- Link tasks to a service (planning/build/strike tasks for that service)
ALTER TABLE tasks
  ADD COLUMN IF NOT EXISTS service_id UUID REFERENCES camp_services(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_tasks_service ON tasks(service_id);

DROP TRIGGER IF EXISTS camp_services_updated_at ON camp_services;
CREATE TRIGGER camp_services_updated_at
  BEFORE UPDATE ON camp_services
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at();

-- RLS: read for authenticated, write for admin
ALTER TABLE camp_services ENABLE ROW LEVEL SECURITY;

CREATE POLICY "camp_services_read" ON camp_services
  FOR SELECT TO authenticated USING (true);

CREATE POLICY "camp_services_admin" ON camp_services
  FOR ALL TO authenticated
  USING (is_admin());

-- Seed default services (camps can add/edit via admin)
INSERT INTO camp_services (slug, name, description, sort_order, has_shifts, has_inventory, has_planning, has_tasks, nav_label) VALUES
  ('kitchen', 'Kitchen / Waffles', 'Public kitchen and waffle service', 10, true, true, true, true, 'Kitchen'),
  ('camp', 'Camp Infrastructure', 'Placement, power, water, camp shifts', 20, true, true, true, true, 'Camp'),
  ('bikes', 'Bike Fleet', 'Bike rentals and fleet management', 30, false, true, false, false, 'Logistics'),
  ('summer_camp', 'Summer Camp', 'Pre-burn work weekend and events', 40, false, false, true, false, 'Events')
ON CONFLICT (slug) DO NOTHING;
