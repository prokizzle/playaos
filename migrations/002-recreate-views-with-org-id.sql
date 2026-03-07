-- Migration 002: Recreate all views with org_id column
-- Each view must be dropped and recreated to include org_id from its source tables.
-- The original view definitions should be retrieved with \d+ <view_name> before applying.

-- View: member_current_year
-- TODO: Get original view definition with \d+ member_current_year, add org_id column
DROP VIEW IF EXISTS member_current_year;
-- CREATE VIEW member_current_year AS <original query with org_id added>;

-- View: shift_details
-- TODO: Get original view definition with \d+ shift_details, add org_id column
DROP VIEW IF EXISTS shift_details;
-- CREATE VIEW shift_details AS <original query with org_id added>;

-- View: rv_amperage_totals
-- TODO: Get original view definition with \d+ rv_amperage_totals, add org_id column
DROP VIEW IF EXISTS rv_amperage_totals;
-- CREATE VIEW rv_amperage_totals AS <original query with org_id added>;

-- View: shelter_type_distribution
-- TODO: Get original view definition with \d+ shelter_type_distribution, add org_id column
DROP VIEW IF EXISTS shelter_type_distribution;
-- CREATE VIEW shelter_type_distribution AS <original query with org_id added>;

-- View: budget_summary
-- TODO: Get original view definition with \d+ budget_summary, add org_id column
DROP VIEW IF EXISTS budget_summary;
-- CREATE VIEW budget_summary AS <original query with org_id added>;

-- View: budget_totals
-- TODO: Get original view definition with \d+ budget_totals, add org_id column
DROP VIEW IF EXISTS budget_totals;
-- CREATE VIEW budget_totals AS <original query with org_id added>;

-- View: tasks_by_phase
-- TODO: Get original view definition with \d+ tasks_by_phase, add org_id column
DROP VIEW IF EXISTS tasks_by_phase;
-- CREATE VIEW tasks_by_phase AS <original query with org_id added>;

-- View: tasks_by_team
-- TODO: Get original view definition with \d+ tasks_by_team, add org_id column
DROP VIEW IF EXISTS tasks_by_team;
-- CREATE VIEW tasks_by_team AS <original query with org_id added>;

-- View: inventory_by_location
-- TODO: Get original view definition with \d+ inventory_by_location, add org_id column
DROP VIEW IF EXISTS inventory_by_location;
-- CREATE VIEW inventory_by_location AS <original query with org_id added>;

-- View: email_broadcast_stats
-- TODO: Get original view definition with \d+ email_broadcast_stats, add org_id column
DROP VIEW IF EXISTS email_broadcast_stats;
-- CREATE VIEW email_broadcast_stats AS <original query with org_id added>;

-- View: container_manifest
-- TODO: Get original view definition with \d+ container_manifest, add org_id column
DROP VIEW IF EXISTS container_manifest;
-- CREATE VIEW container_manifest AS <original query with org_id added>;

-- View: bike_fleet_availability
-- TODO: Get original view definition with \d+ bike_fleet_availability, add org_id column
DROP VIEW IF EXISTS bike_fleet_availability;
-- CREATE VIEW bike_fleet_availability AS <original query with org_id added>;

-- View: user_payment_status
-- TODO: Get original view definition with \d+ user_payment_status, add org_id column
DROP VIEW IF EXISTS user_payment_status;
-- CREATE VIEW user_payment_status AS <original query with org_id added>;

-- View: shelter_occupancy
-- TODO: Get original view definition with \d+ shelter_occupancy, add org_id column
DROP VIEW IF EXISTS shelter_occupancy;
-- CREATE VIEW shelter_occupancy AS <original query with org_id added>;

-- View: sap_summary
-- TODO: Get original view definition with \d+ sap_summary, add org_id column
DROP VIEW IF EXISTS sap_summary;
-- CREATE VIEW sap_summary AS <original query with org_id added>;

-- View: overdue_tasks
-- TODO: Get original view definition with \d+ overdue_tasks, add org_id column
DROP VIEW IF EXISTS overdue_tasks;
-- CREATE VIEW overdue_tasks AS <original query with org_id added>;

-- View: interviewer_workload
-- TODO: Get original view definition with \d+ interviewer_workload, add org_id column
DROP VIEW IF EXISTS interviewer_workload;
-- CREATE VIEW interviewer_workload AS <original query with org_id added>;

-- View: mob_required_tasks
-- TODO: Get original view definition with \d+ mob_required_tasks, add org_id column
DROP VIEW IF EXISTS mob_required_tasks;
-- CREATE VIEW mob_required_tasks AS <original query with org_id added>;

-- View: will_call_rides
-- TODO: Get original view definition with \d+ will_call_rides, add org_id column
DROP VIEW IF EXISTS will_call_rides;
-- CREATE VIEW will_call_rides AS <original query with org_id added>;

-- View: member_stored_bikes
-- TODO: Get original view definition with \d+ member_stored_bikes, add org_id column
DROP VIEW IF EXISTS member_stored_bikes;
-- CREATE VIEW member_stored_bikes AS <original query with org_id added>;

-- View: user_payment_breakdown
-- TODO: Get original view definition with \d+ user_payment_breakdown, add org_id column
DROP VIEW IF EXISTS user_payment_breakdown;
-- CREATE VIEW user_payment_breakdown AS <original query with org_id added>;

-- View: vendor_payment_summary
-- TODO: Get original view definition with \d+ vendor_payment_summary, add org_id column
DROP VIEW IF EXISTS vendor_payment_summary;
-- CREATE VIEW vendor_payment_summary AS <original query with org_id added>;

-- View: member_dues_status
-- TODO: Get original view definition with \d+ member_dues_status, add org_id column
DROP VIEW IF EXISTS member_dues_status;
-- CREATE VIEW member_dues_status AS <original query with org_id added>;

-- View: dues_summary
-- TODO: Get original view definition with \d+ dues_summary, add org_id column
DROP VIEW IF EXISTS dues_summary;
-- CREATE VIEW dues_summary AS <original query with org_id added>;

-- View: build_week_tasks_by_day
-- TODO: Get original view definition with \d+ build_week_tasks_by_day, add org_id column
DROP VIEW IF EXISTS build_week_tasks_by_day;
-- CREATE VIEW build_week_tasks_by_day AS <original query with org_id added>;

-- View: task_tree
-- TODO: Get original view definition with \d+ task_tree, add org_id column
DROP VIEW IF EXISTS task_tree;
-- CREATE VIEW task_tree AS <original query with org_id added>;

-- View: inventory_shopping_list
-- TODO: Get original view definition with \d+ inventory_shopping_list, add org_id column
DROP VIEW IF EXISTS inventory_shopping_list;
-- CREATE VIEW inventory_shopping_list AS <original query with org_id added>;

-- View: inventory_by_category
-- TODO: Get original view definition with \d+ inventory_by_category, add org_id column
DROP VIEW IF EXISTS inventory_by_category;
-- CREATE VIEW inventory_by_category AS <original query with org_id added>;

-- View: ticket_gaps
-- TODO: Get original view definition with \d+ ticket_gaps, add org_id column
DROP VIEW IF EXISTS ticket_gaps;
-- CREATE VIEW ticket_gaps AS <original query with org_id added>;

-- View: daily_headcount
-- TODO: Get original view definition with \d+ daily_headcount, add org_id column
DROP VIEW IF EXISTS daily_headcount;
-- CREATE VIEW daily_headcount AS <original query with org_id added>;

-- View: kitchen_ingredient_needs
-- TODO: Get original view definition with \d+ kitchen_ingredient_needs, add org_id column
DROP VIEW IF EXISTS kitchen_ingredient_needs;
-- CREATE VIEW kitchen_ingredient_needs AS <original query with org_id added>;

-- View: build_week_headcount
-- TODO: Get original view definition with \d+ build_week_headcount, add org_id column
DROP VIEW IF EXISTS build_week_headcount;
-- CREATE VIEW build_week_headcount AS <original query with org_id added>;

-- View: strike_crew_headcount
-- TODO: Get original view definition with \d+ strike_crew_headcount, add org_id column
DROP VIEW IF EXISTS strike_crew_headcount;
-- CREATE VIEW strike_crew_headcount AS <original query with org_id added>;

-- View: tshirt_size_totals
-- TODO: Get original view definition with \d+ tshirt_size_totals, add org_id column
DROP VIEW IF EXISTS tshirt_size_totals;
-- CREATE VIEW tshirt_size_totals AS <original query with org_id added>;

-- View: shift_eligibility_pool
-- TODO: Get original view definition with \d+ shift_eligibility_pool, add org_id column
DROP VIEW IF EXISTS shift_eligibility_pool;
-- CREATE VIEW shift_eligibility_pool AS <original query with org_id added>;

-- View: liability_alerts
-- TODO: Get original view definition with \d+ liability_alerts, add org_id column
DROP VIEW IF EXISTS liability_alerts;
-- CREATE VIEW liability_alerts AS <original query with org_id added>;

-- View: shift_gap_members
-- TODO: Get original view definition with \d+ shift_gap_members, add org_id column
DROP VIEW IF EXISTS shift_gap_members;
-- CREATE VIEW shift_gap_members AS <original query with org_id added>;

-- View: kitchen_allergy_alerts
-- TODO: Get original view definition with \d+ kitchen_allergy_alerts, add org_id column
DROP VIEW IF EXISTS kitchen_allergy_alerts;
-- CREATE VIEW kitchen_allergy_alerts AS <original query with org_id added>;

-- View: user_shift_eligibility
-- TODO: Get original view definition with \d+ user_shift_eligibility, add org_id column
DROP VIEW IF EXISTS user_shift_eligibility;
-- CREATE VIEW user_shift_eligibility AS <original query with org_id added>;
