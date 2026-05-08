-- Enable moddatetime extension for automatic updated_at maintenance (PLA-337)
-- moddatetime provides a trigger function that sets the specified column to NOW()
-- on every UPDATE, replacing ad-hoc `updatedAt: new Date()` calls in app code.
CREATE EXTENSION IF NOT EXISTS moddatetime;

-- One trigger per table that has an updated_at column (44 tables total).
-- Trigger name is consistent: handle_updated_at on every table.
-- BEFORE UPDATE fires before the row is written, so moddatetime's value wins
-- even if app code also sets updated_at (it gets overwritten by the trigger).

CREATE TRIGGER handle_updated_at BEFORE UPDATE ON admin_google_tokens
  FOR EACH ROW EXECUTE PROCEDURE moddatetime(updated_at);

CREATE TRIGGER handle_updated_at BEFORE UPDATE ON app_config
  FOR EACH ROW EXECUTE PROCEDURE moddatetime(updated_at);

CREATE TRIGGER handle_updated_at BEFORE UPDATE ON applications
  FOR EACH ROW EXECUTE PROCEDURE moddatetime(updated_at);

CREATE TRIGGER handle_updated_at BEFORE UPDATE ON bike_inventory
  FOR EACH ROW EXECUTE PROCEDURE moddatetime(updated_at);

CREATE TRIGGER handle_updated_at BEFORE UPDATE ON bike_rentals
  FOR EACH ROW EXECUTE PROCEDURE moddatetime(updated_at);

CREATE TRIGGER handle_updated_at BEFORE UPDATE ON booking_links
  FOR EACH ROW EXECUTE PROCEDURE moddatetime(updated_at);

CREATE TRIGGER handle_updated_at BEFORE UPDATE ON budget_items
  FOR EACH ROW EXECUTE PROCEDURE moddatetime(updated_at);

CREATE TRIGGER handle_updated_at BEFORE UPDATE ON camp_settings
  FOR EACH ROW EXECUTE PROCEDURE moddatetime(updated_at);

CREATE TRIGGER handle_updated_at BEFORE UPDATE ON device_tokens
  FOR EACH ROW EXECUTE PROCEDURE moddatetime(updated_at);

CREATE TRIGGER handle_updated_at BEFORE UPDATE ON discount_codes
  FOR EACH ROW EXECUTE PROCEDURE moddatetime(updated_at);

CREATE TRIGGER handle_updated_at BEFORE UPDATE ON documents
  FOR EACH ROW EXECUTE PROCEDURE moddatetime(updated_at);

CREATE TRIGGER handle_updated_at BEFORE UPDATE ON email_templates
  FOR EACH ROW EXECUTE PROCEDURE moddatetime(updated_at);

CREATE TRIGGER handle_updated_at BEFORE UPDATE ON fee_tiers
  FOR EACH ROW EXECUTE PROCEDURE moddatetime(updated_at);

CREATE TRIGGER handle_updated_at BEFORE UPDATE ON givebutter_widgets
  FOR EACH ROW EXECUTE PROCEDURE moddatetime(updated_at);

CREATE TRIGGER handle_updated_at BEFORE UPDATE ON important_dates
  FOR EACH ROW EXECUTE PROCEDURE moddatetime(updated_at);

CREATE TRIGGER handle_updated_at BEFORE UPDATE ON interview_bookings
  FOR EACH ROW EXECUTE PROCEDURE moddatetime(updated_at);

CREATE TRIGGER handle_updated_at BEFORE UPDATE ON interviewers
  FOR EACH ROW EXECUTE PROCEDURE moddatetime(updated_at);

CREATE TRIGGER handle_updated_at BEFORE UPDATE ON inventory_items
  FOR EACH ROW EXECUTE PROCEDURE moddatetime(updated_at);

CREATE TRIGGER handle_updated_at BEFORE UPDATE ON kitchen_daily_notes
  FOR EACH ROW EXECUTE PROCEDURE moddatetime(updated_at);

CREATE TRIGGER handle_updated_at BEFORE UPDATE ON meetings
  FOR EACH ROW EXECUTE PROCEDURE moddatetime(updated_at);

CREATE TRIGGER handle_updated_at BEFORE UPDATE ON member_camp_years
  FOR EACH ROW EXECUTE PROCEDURE moddatetime(updated_at);

CREATE TRIGGER handle_updated_at BEFORE UPDATE ON member_checklist_progress
  FOR EACH ROW EXECUTE PROCEDURE moddatetime(updated_at);

CREATE TRIGGER handle_updated_at BEFORE UPDATE ON member_custom_checklist_items
  FOR EACH ROW EXECUTE PROCEDURE moddatetime(updated_at);

CREATE TRIGGER handle_updated_at BEFORE UPDATE ON member_custom_packing_items
  FOR EACH ROW EXECUTE PROCEDURE moddatetime(updated_at);

CREATE TRIGGER handle_updated_at BEFORE UPDATE ON member_packing_items
  FOR EACH ROW EXECUTE PROCEDURE moddatetime(updated_at);

CREATE TRIGGER handle_updated_at BEFORE UPDATE ON menu_items
  FOR EACH ROW EXECUTE PROCEDURE moddatetime(updated_at);

CREATE TRIGGER handle_updated_at BEFORE UPDATE ON organizations
  FOR EACH ROW EXECUTE PROCEDURE moddatetime(updated_at);

CREATE TRIGGER handle_updated_at BEFORE UPDATE ON org_content
  FOR EACH ROW EXECUTE PROCEDURE moddatetime(updated_at);

CREATE TRIGGER handle_updated_at BEFORE UPDATE ON org_integrations
  FOR EACH ROW EXECUTE PROCEDURE moddatetime(updated_at);

CREATE TRIGGER handle_updated_at BEFORE UPDATE ON pricing_windows
  FOR EACH ROW EXECUTE PROCEDURE moddatetime(updated_at);

CREATE TRIGGER handle_updated_at BEFORE UPDATE ON profiles
  FOR EACH ROW EXECUTE PROCEDURE moddatetime(updated_at);

CREATE TRIGGER handle_updated_at BEFORE UPDATE ON push_queue
  FOR EACH ROW EXECUTE PROCEDURE moddatetime(updated_at);

CREATE TRIGGER handle_updated_at BEFORE UPDATE ON push_settings
  FOR EACH ROW EXECUTE PROCEDURE moddatetime(updated_at);

CREATE TRIGGER handle_updated_at BEFORE UPDATE ON sap_allocations
  FOR EACH ROW EXECUTE PROCEDURE moddatetime(updated_at);

CREATE TRIGGER handle_updated_at BEFORE UPDATE ON sap_assignments
  FOR EACH ROW EXECUTE PROCEDURE moddatetime(updated_at);

CREATE TRIGGER handle_updated_at BEFORE UPDATE ON sap_day_allocations
  FOR EACH ROW EXECUTE PROCEDURE moddatetime(updated_at);

CREATE TRIGGER handle_updated_at BEFORE UPDATE ON scholarships
  FOR EACH ROW EXECUTE PROCEDURE moddatetime(updated_at);

CREATE TRIGGER handle_updated_at BEFORE UPDATE ON shelter_assignments
  FOR EACH ROW EXECUTE PROCEDURE moddatetime(updated_at);

CREATE TRIGGER handle_updated_at BEFORE UPDATE ON shelters
  FOR EACH ROW EXECUTE PROCEDURE moddatetime(updated_at);

CREATE TRIGGER handle_updated_at BEFORE UPDATE ON shifts
  FOR EACH ROW EXECUTE PROCEDURE moddatetime(updated_at);

CREATE TRIGGER handle_updated_at BEFORE UPDATE ON shift_signups
  FOR EACH ROW EXECUTE PROCEDURE moddatetime(updated_at);

CREATE TRIGGER handle_updated_at BEFORE UPDATE ON tasks
  FOR EACH ROW EXECUTE PROCEDURE moddatetime(updated_at);

CREATE TRIGGER handle_updated_at BEFORE UPDATE ON vendor_payments
  FOR EACH ROW EXECUTE PROCEDURE moddatetime(updated_at);

CREATE TRIGGER handle_updated_at BEFORE UPDATE ON vendors
  FOR EACH ROW EXECUTE PROCEDURE moddatetime(updated_at);

CREATE TRIGGER handle_updated_at BEFORE UPDATE ON page_blocks
  FOR EACH ROW EXECUTE PROCEDURE moddatetime(updated_at);
