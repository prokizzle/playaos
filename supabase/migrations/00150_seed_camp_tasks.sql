-- Seed camp tasks from last year's to-do list
-- Tasks with open questions are flagged needs_followup = true

-- =============================================================================
-- RAMP (Infrastructure)
-- =============================================================================

INSERT INTO tasks (title, description, team, phase, priority, needs_followup, notes) VALUES
  (
    'Design and build ramp connection to Chilly',
    'Maximum slope for a pallet jack is 10%. Need to determine if ramp stays connected permanently or is removable.',
    'infrastructure', 'pre_event', 'high', true,
    'Key decision: leave connected or make removable?'
  ),
  (
    'Document ramp measurements and angles',
    'Draw out measurements, angle of ramp once set. Document the run along the ground and how far it sticks out.',
    'infrastructure', 'build_week', 'medium', false,
    'Needed for future years so we don''t have to re-figure this out.'
  );

-- =============================================================================
-- CHILLY (Kitchen)
-- =============================================================================

INSERT INTO tasks (title, description, team, phase, priority, needs_followup, notes) VALUES
  (
    'Set up water storage in Chilly',
    'Position barrels, water cubes, and ACs. Put ground protection mats on top of cubes.',
    'kitchen', 'build_week', 'high', false,
    'Ground protection mats go on TOP of cubes.'
  ),
  (
    'Reorganize Chilly storage layout',
    'Move as much stuff out of B2 and put into Chilly so couches can go into B2. Have a big flat space along the top of B2 for couches.',
    'kitchen', 'pre_event', 'high', false,
    'Goal: free up B2 space for couches.'
  ),
  (
    'Measure Chilly interior for table sizing',
    'Measure all inside of Chilly to figure out table sizing for new stainless steel tables. Check if current ones still make sense — maybe just stored differently, like on top of cubes.',
    'kitchen', 'pre_event', 'high', true,
    'May not need new tables if current ones can be stored on top of cubes.'
  ),
  (
    'Plan freezer placement on ground protection mats',
    'Freezers are currently on the ground. They could be put on top of ground protection mats on top of cubes.',
    'kitchen', 'build_week', 'medium', false,
    NULL
  ),
  (
    'Plan Christopher Walkin AC airflow spacing',
    'There''s a certain amount of space needed around the ACs for adequate airflow. Ideally ACs go at the top. Under the ACs: water stacked in the back, in the middle. BBQs go under ACs during storage.',
    'kitchen', 'pre_event', 'medium', true,
    'Need to determine required clearance around AC units.'
  ),
  (
    'Organize Christopher Walkin storage layout',
    'Kitchen equipment and BBQs storage arrangement in Christopher Walkin. Waters stacked in back under ACs in the middle.',
    'kitchen', 'pre_event', 'medium', false,
    NULL
  ),
  (
    'Research lounge furniture replacements',
    'Look into replacements for lounge seating. Plan to replace inflatables with couches.',
    'lounge', 'pre_event', 'medium', true,
    'Budget and source couches to replace inflatables.'
  );

-- =============================================================================
-- RACKS (Kitchen/Infrastructure)
-- =============================================================================

INSERT INTO tasks (title, description, team, phase, priority, needs_followup, notes) VALUES
  (
    'Measure Chilly and Christopher Walkin for rack fitment',
    'Will the racks actually fit if the back wall of Christopher Walkin is recessed? Measure everything.',
    'kitchen', 'pre_event', 'high', true,
    'Critical: verify racks fit before buying new ones.'
  ),
  (
    'Audit rack condition and depth',
    'Check where racks work and if they''re damaged. Are they too shallow? Could deeper ones work better?',
    'kitchen', 'pre_event', 'medium', true,
    'Determine if we need to replace with deeper racks.'
  ),
  (
    'Toss small square rack',
    'Small square rack is not useful — dispose of it.',
    'kitchen', 'pre_event', 'low', false,
    NULL
  ),
  (
    'Get plastic stacking rack for B1',
    'Need a plastic rack that stacks for Container B1.',
    'infrastructure', 'pre_event', 'medium', true,
    NULL
  ),
  (
    'Designate one rack as drying rack',
    'Set aside one rack specifically for use as a drying rack.',
    'kitchen', 'build_week', 'medium', false,
    NULL
  );

-- =============================================================================
-- B1 (Tools / Infrastructure)
-- =============================================================================

INSERT INTO tasks (title, description, team, phase, priority, needs_followup, notes) VALUES
  (
    'Inventory lag screw socket kits',
    'Check if we need more lag screw socket kits. Count what we have during inventory audit.',
    'infrastructure', 'pre_event', 'medium', true,
    'Cross-reference with inventory audit counts.'
  ),
  (
    'Remove and audit survey equipment',
    'Take out the survey equipment from B1. Determine if we need more.',
    'infrastructure', 'pre_event', 'medium', true,
    NULL
  ),
  (
    'Repair or replace broken bike racks',
    'Assess broken bike racks — can we make new ones or need to buy replacements?',
    'infrastructure', 'pre_event', 'medium', true,
    NULL
  );

-- =============================================================================
-- LOUNGE
-- =============================================================================

INSERT INTO tasks (title, description, team, phase, priority, needs_followup, notes) VALUES
  (
    'Figure out curtain mounting for shade structure',
    'Determine how to hold up the new curtains to the shade structure.',
    'lounge', 'pre_event', 'medium', true,
    NULL
  ),
  (
    'Plan lounge layout — inflatables, tables, couches',
    'Figure out how many round inflatables, tables, and couches would make sense for the lounge area.',
    'lounge', 'pre_event', 'medium', true,
    NULL
  ),
  (
    'Inventory floor tarps and shade cloth',
    'Count how many floor tarps we have vs need. Same with shade cloth.',
    'lounge', 'pre_event', 'medium', true,
    'Cross-reference with inventory audit.'
  );
