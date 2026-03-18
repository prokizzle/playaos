-- migrations/009-add-missing-fk-indexes.sql
-- Add indexes on FK columns that were missing, preventing sequential scans on JOINs.
-- Tables are currently empty/minimal so CONCURRENTLY is not needed.
-- Note: CONCURRENTLY omitted — safe at initial deploy when tables are empty.
-- If re-running against populated data, use CONCURRENTLY variants instead.

-- applications
CREATE INDEX IF NOT EXISTS idx_applications_reviewed_by ON applications(reviewed_by_user_id);
CREATE INDEX IF NOT EXISTS idx_applications_decision_made_by ON applications(decision_made_by_user_id);

-- bike_inventory
CREATE INDEX IF NOT EXISTS idx_bike_inventory_current_renter ON bike_inventory(current_renter_id);
CREATE INDEX IF NOT EXISTS idx_bike_inventory_owner ON bike_inventory(owner_id);

-- bike_rentals
CREATE INDEX IF NOT EXISTS idx_bike_rentals_bike ON bike_rentals(bike_id);
CREATE INDEX IF NOT EXISTS idx_bike_rentals_type ON bike_rentals(type_id);
CREATE INDEX IF NOT EXISTS idx_bike_rentals_waiver_doc ON bike_rentals(waiver_document_id);
CREATE INDEX IF NOT EXISTS idx_bike_rentals_checked_out_by ON bike_rentals(checked_out_by);
CREATE INDEX IF NOT EXISTS idx_bike_rentals_returned_to ON bike_rentals(returned_to);

-- budget_items
CREATE INDEX IF NOT EXISTS idx_budget_items_vendor ON budget_items(vendor_id);

-- camp_years
CREATE INDEX IF NOT EXISTS idx_camp_years_rolled_from ON camp_years(rolled_from_year);

-- caravans
CREATE INDEX IF NOT EXISTS idx_caravans_created_by ON caravans(created_by);

-- chat_group_invitations
CREATE INDEX IF NOT EXISTS idx_chat_group_invitations_invited_by ON chat_group_invitations(invited_by_user_id);

-- checklist_items
CREATE INDEX IF NOT EXISTS idx_checklist_items_category ON checklist_items(category_id);

-- discounts_applied
CREATE INDEX IF NOT EXISTS idx_discounts_applied_by ON discounts_applied(applied_by);

-- dues_payments
CREATE INDEX IF NOT EXISTS idx_dues_payments_paid_by ON dues_payments(paid_by_user_id);

-- email_broadcasts
CREATE INDEX IF NOT EXISTS idx_email_broadcasts_sent_by ON email_broadcasts(sent_by);

-- email_filter_presets
CREATE INDEX IF NOT EXISTS idx_email_filter_presets_created_by ON email_filter_presets(created_by);

-- email_logs
CREATE INDEX IF NOT EXISTS idx_email_logs_broadcast ON email_logs(broadcast_id);

-- email_templates
CREATE INDEX IF NOT EXISTS idx_email_templates_updated_by ON email_templates(updated_by);

-- fee_assignments
CREATE INDEX IF NOT EXISTS idx_fee_assignments_fee_tier ON fee_assignments(fee_tier_id);
CREATE INDEX IF NOT EXISTS idx_fee_assignments_assigned_by ON fee_assignments(assigned_by);

-- interview_bookings
CREATE INDEX IF NOT EXISTS idx_interview_bookings_booking_link ON interview_bookings(booking_link_id);

-- inventory_audit_logs
CREATE INDEX IF NOT EXISTS idx_inventory_audit_logs_audited_by ON inventory_audit_logs(audited_by);

-- inventory_items
CREATE INDEX IF NOT EXISTS idx_inventory_items_audited_by ON inventory_items(audited_by);

-- inventory_transactions
CREATE INDEX IF NOT EXISTS idx_inventory_transactions_performed_by ON inventory_transactions(performed_by);

-- kitchen_daily_notes
CREATE INDEX IF NOT EXISTS idx_kitchen_daily_notes_created_by ON kitchen_daily_notes(created_by);

-- listing_replies
CREATE INDEX IF NOT EXISTS idx_listing_replies_listing ON listing_replies(listing_id);

-- meeting_rsvps
CREATE INDEX IF NOT EXISTS idx_meeting_rsvps_date_option ON meeting_rsvps(date_option_id);

-- meetings
CREATE INDEX IF NOT EXISTS idx_meetings_created_by ON meetings(created_by);

-- member_custom_checklist_items
CREATE INDEX IF NOT EXISTS idx_member_custom_checklist_items_category ON member_custom_checklist_items(category_id);

-- member_custom_packing_items
CREATE INDEX IF NOT EXISTS idx_member_custom_packing_items_category ON member_custom_packing_items(category_id);

-- member_tag_assignments
CREATE INDEX IF NOT EXISTS idx_member_tag_assignments_assigned_by ON member_tag_assignments(assigned_by);

-- menu_items
CREATE INDEX IF NOT EXISTS idx_menu_items_created_by ON menu_items(created_by);

-- org_content
CREATE INDEX IF NOT EXISTS idx_org_content_updated_by ON org_content(updated_by);

-- packing_list_items
CREATE INDEX IF NOT EXISTS idx_packing_list_items_category ON packing_list_items(category_id);

-- pricing_windows
CREATE INDEX IF NOT EXISTS idx_pricing_windows_fee_tier ON pricing_windows(fee_tier_id);

-- rideshare_requests
CREATE INDEX IF NOT EXISTS idx_rideshare_requests_matched_offer ON rideshare_requests(matched_offer_id);

-- shift_signups
CREATE INDEX IF NOT EXISTS idx_shift_signups_signed_up_by ON shift_signups(signed_up_by_user_id);

-- shifts
CREATE INDEX IF NOT EXISTS idx_shifts_shift_type ON shifts(shift_type_id);

-- task_comments
CREATE INDEX IF NOT EXISTS idx_task_comments_user ON task_comments(user_id);

-- tasks
CREATE INDEX IF NOT EXISTS idx_tasks_completed_by ON tasks(completed_by);
