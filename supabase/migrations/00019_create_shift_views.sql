-- View for shift details with signup counts
CREATE VIEW shift_details AS
SELECT
  s.id,
  s.shift_date,
  s.start_time,
  s.end_time,
  s.max_slots,
  s.notes,
  s.year,
  st.id AS shift_type_id,
  st.name AS shift_type_name,
  st.description AS shift_type_description,
  st.duration_hours,
  COUNT(ss.id) FILTER (WHERE ss.status != 'cancelled') AS current_signups,
  s.max_slots - COUNT(ss.id) FILTER (WHERE ss.status != 'cancelled') AS available_slots
FROM shifts s
JOIN shift_types st ON s.shift_type_id = st.id
LEFT JOIN shift_signups ss ON s.id = ss.shift_id
GROUP BY s.id, st.id;

-- View for member shift eligibility based on arrival/departure
CREATE VIEW member_shift_eligibility AS
SELECT
  m.id AS member_id,
  s.id AS shift_id,
  s.shift_date,
  CASE
    WHEN m.arrival_date IS NULL OR m.departure_date IS NULL THEN false
    WHEN s.shift_date >= m.arrival_date AND s.shift_date <= m.departure_date THEN true
    ELSE false
  END AS is_eligible,
  CASE
    WHEN m.is_build_week = true AND s.shift_date < '2026-08-25' THEN true
    ELSE false
  END AS is_build_week_shift
FROM members m
CROSS JOIN shifts s
WHERE m.status = 'active';
