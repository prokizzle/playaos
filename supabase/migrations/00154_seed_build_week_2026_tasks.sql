-- Seed build week 2026 tasks
-- Pre-event: Fri Aug 21, Sat Aug 22
-- Build week: Sun Aug 23 - Sat Aug 29
-- Year is explicitly set to 2026 for all tasks in this seed

-- =============================================================================
-- THURSDAY AUG 21 — Travel / Load Day (pre_event)
-- =============================================================================

INSERT INTO tasks (title, description, team, phase, priority, due_date, sort_order, notes, year) VALUES
  ('Call bank re: NV charges', 'Riley calls bank to let them know she will be in NV so charges won''t be stopped — personal and camp cards.', 'logistics', 'pre_event', 'high', '2026-08-21', 10, NULL, 2026),
  ('Finish packing overnight bag and camp bins', 'Riley finishes packing overnight bag and camp stuff in bins + rollie thing.', 'logistics', 'pre_event', 'medium', '2026-08-21', 20, NULL, 2026),
  ('Move car for truck parking', 'Riley leaves her car on the street so Sam can park in her spot.', 'logistics', 'pre_event', 'medium', '2026-08-21', 30, NULL, 2026),
  ('Download backup camera app for Sam', 'Have app downloaded for Sam to use for the backup camera.', 'logistics', 'pre_event', 'medium', '2026-08-21', 40, NULL, 2026),
  ('Load Riley''s stuff into her car', NULL, 'logistics', 'pre_event', 'medium', '2026-08-21', 50, NULL, 2026),
  ('Load truck at the load-in address (9:30 AM)', 'Load Riley, Sam, and Jordan''s stuff into the big truck at the load-in address at 9:30 AM.', 'logistics', 'pre_event', 'high', '2026-08-21', 60, NULL, 2026),
  ('Meet Casey at Dorothy Trucking', 'Sam will sign onto the trucking papers.', 'logistics', 'pre_event', 'high', '2026-08-21', 70, NULL, 2026),
  ('Sam meets Riley''s dad for truck/car swap', 'Sam meets Riley''s dad at pickup location to grab big truck; dad takes her car home.', 'logistics', 'pre_event', 'high', '2026-08-21', 80, NULL, 2026),
  ('Call the camp lead with ETA', 'Let the camp lead know estimated time of arrival.', 'logistics', 'pre_event', 'high', '2026-08-21', 90, NULL, 2026),
  ('Golden Waffle Pickup', 'Thursday Aug 21st at the camp storage warehouse (Sacramento area).', 'kitchen', 'pre_event', 'urgent', '2026-08-21', 100, 'Vendor: Golden Malted.', 2026),
  ('Load Casey''s personal stuff + bikes into truck', NULL, 'logistics', 'pre_event', 'medium', '2026-08-21', 110, NULL, 2026),
  ('Grab In-N-Out and coffees — hit the road', 'Lunch for the 3 of us, then drive to Atlantis hotel.', 'logistics', 'pre_event', 'low', '2026-08-21', 120, NULL, 2026),
  ('Drive to Atlantis hotel — meet Casey', 'Casey will meet us at Atlantis. SLEEP.', 'logistics', 'pre_event', 'medium', '2026-08-21', 130, NULL, 2026);

-- =============================================================================
-- FRIDAY AUG 22 — Shopping / Load Day (pre_event)
-- =============================================================================

INSERT INTO tasks (title, description, team, phase, priority, due_date, sort_order, notes, year) VALUES
  ('Morning check-in calls', 'Contact Alex, Devon, and Taylor to see how they''re doing.', 'logistics', 'pre_event', 'medium', '2026-08-22', 10, NULL, 2026),
  ('Pick up trailer and Taylor', 'Riley and Casey drive to the trailer place and grab Taylor.', 'logistics', 'pre_event', 'high', '2026-08-22', 20, NULL, 2026),
  ('Storage unit run — coolers', 'Quinn + Sam + Alex + Devon drive to the Reno storage facility. Storage unit (code in the ops notes). Alex and Devon help Quinn bring coolers out to truck.', 'logistics', 'pre_event', 'high', '2026-08-22', 30, 'Truck may not fit inside storage yard — may need to park farther away.', 2026),
  ('Home Depot run', 'Pick up personal things + plywood + 1 big box of 10''x100'' 6 mil black plastic sheeting (28.7 lbs).', 'logistics', 'pre_event', 'high', '2026-08-22', 40, NULL, 2026),
  ('Walmart run — water pallet + shopping', 'Give Walmart heads up. Riley runs in for pallet of water while everyone else gets orders and does shopping. Get camp Walmart order + check off list.', 'logistics', 'pre_event', 'high', '2026-08-22', 50, NULL, 2026),
  ('Fill up coolers with ice', NULL, 'logistics', 'pre_event', 'high', '2026-08-22', 55, NULL, 2026),
  ('Costco run — loading + checklist', 'Give Costco heads up. Start loading + check off list. Run inside for anything they didn''t give us.', 'logistics', 'pre_event', 'high', '2026-08-22', 60, 'Grab lunch for everyone?', 2026),
  ('Gas up all vehicles + pre-departure checks', 'Everyone loads up on gas, gets directions to playa, checks vehicles for damage, clear license plates, brake/turn/driving lights.', 'logistics', 'pre_event', 'high', '2026-08-22', 70, NULL, 2026),
  ('Verify tickets, vehicle passes, and SAPs', 'Make sure everyone has their tickets, vehicle passes, and SAPs.', 'logistics', 'pre_event', 'urgent', '2026-08-22', 80, NULL, 2026),
  ('Plan meetup at Lovely''s for gas', 'Meet up at Lovely''s for gas for Sam + anywhere else. Casey, Sam, Alex, and Devon caravan because they''re will-call.', 'logistics', 'pre_event', 'medium', '2026-08-22', 90, NULL, 2026);

-- =============================================================================
-- SUNDAY AUG 23 — Build Day 1: Placement & Containers (build_week)
-- =============================================================================

INSERT INTO tasks (title, description, team, phase, priority, due_date, sort_order, notes, year) VALUES
  ('Get placed by Placement team', 'Go to Placers station and get placed. Confirm size: walk property, make sure we have at least 350'' x ___.', 'placement', 'build_week', 'urgent', '2026-08-23', 10, NULL, 2026),
  ('Message the water vendor — delivery location', 'The water vendor needs to know exactly where we are on playa, not just 9:30/F. Notes in his message. Contact: (775) 555-0110.', 'water', 'build_week', 'urgent', '2026-08-23', 20, 'WhatsApp + call + text — all the things!', 2026),
  ('Layout container grid location', 'Layout grid and location for shipping containers. B1 doors face camp. B2 and Chilly face each other. B3 faces into camp.', 'infrastructure', 'build_week', 'urgent', '2026-08-23', 30, 'Correct spacing between Chilly and B2 is critical.', 2026),
  ('Call the container team for delivery', 'Call dispatch at 775-555-0120 (or the driver at 415-555-0121). The driver only delivers 6AM-6PM. Someone must be on site. Drop containers EXACTLY where planned.', 'infrastructure', 'build_week', 'urgent', '2026-08-23', 40, 'Must be on site for delivery.', 2026),
  ('Layout generator location', 'Determine and mark where generator goes.', 'power', 'build_week', 'urgent', '2026-08-23', 50, NULL, 2026),
  ('Call CES Power for generator delivery', 'Contact the CES Power dispatcher: (714) 555-0161. Deliver generator to marked location.', 'power', 'build_week', 'urgent', '2026-08-23', 60, NULL, 2026),
  ('Complete rest of camp layout', 'Finish layout while waiting for containers and generator to arrive.', 'placement', 'build_week', 'high', '2026-08-23', 70, NULL, 2026),
  ('Contact shade structure team', 'Contact the shade structure crew on WhatsApp group "Waffles & House 9:300 & G Shade Structure". Front shade can be installed as soon as containers are dropped.', 'infrastructure', 'build_week', 'high', '2026-08-23', 80, NULL, 2026);

-- =============================================================================
-- SUNDAY AUG 23 — Build Day 1: Container Unpack (build_week)
-- =============================================================================

INSERT INTO tasks (title, description, team, phase, priority, due_date, sort_order, notes, year) VALUES
  -- B1
  ('B1: Remove sign and secure', 'Remove sign and secure next to B1 so it won''t blow away. Numerous T25 screws holding 2x4s locked in wheels and case front/back. Note if items fell on sign — secure better for return trip.', 'infrastructure', 'build_week', 'high', '2026-08-23', 100, NULL, 2026),
  ('B1: Organize power tools into hanging slots', 'Put power tools in bins into hanging slots above tool chest.', 'infrastructure', 'build_week', 'medium', '2026-08-23', 110, NULL, 2026),
  ('B1: Remove walls and store hardware', 'Remove walls, store bolts and wingnuts in designated ammo box. Mark correct holes in shelving with white paint marker for easier remount. Walls can be used as roadway for palletainers.', 'infrastructure', 'build_week', 'medium', '2026-08-23', 120, NULL, 2026),
  ('B1: Relocate shade lag bolts to B2', 'Put one bucket of shade structure lag bolts in B2 so B1 doesn''t need to be emptied to get to them. Also confirm ratchets for shade are in B2.', 'infrastructure', 'build_week', 'medium', '2026-08-23', 130, '2024 lesson: Load B1 so it doesn''t need to be accessed to get camp started. Minimal crew, everything needed in one spot.', 2026),

  -- B2
  ('B2: Layout ground protection mat roadway', 'Pull out ground protection mats and layout a roadway for pallet jack. SAVE TWO MATS to use as cable ramps over 5-wire.', 'infrastructure', 'build_week', 'high', '2026-08-23', 140, NULL, 2026),
  ('B2: Remove palletainers', 'Pull out anything in the way of the 4 palletainers. Remove palletainers (power grid, inflatables, tarps, shade cloth).', 'infrastructure', 'build_week', 'high', '2026-08-23', 150, NULL, 2026),
  ('B2: Build minimum shade structure', 'Remove and build the minimum amount of shade structure required for camp members on playa by Tuesday night/Wednesday. Hold off on rest of B2 until Thursday when more camp has arrived.', 'infrastructure', 'build_week', 'high', '2026-08-23', 160, NULL, 2026),

  -- Power Grid
  ('Power: Get power grid palletainer from B2', 'Retrieve the power grid palletainer from B2.', 'power', 'build_week', 'urgent', '2026-08-23', 170, NULL, 2026),
  ('Power: Hook up 5-wire and spider boxes', 'Get 5-wire spider box. Hook up 5-wire. Make sure all breakers are off.', 'power', 'build_week', 'urgent', '2026-08-23', 180, NULL, 2026),
  ('Power: Run 50 amp to Chilly + turn on ACs', 'Run 50 amp twistlock to Chilly, turn on breakers, turn on AC units. Adjust CoolBot temp sensors as needed. Temporarily hook up RVs/Shiftpods to this power grid — important to have as much load running on genny as possible.', 'power', 'build_week', 'urgent', '2026-08-23', 190, NULL, 2026);

-- =============================================================================
-- SUNDAY/MONDAY AUG 23-24 — Chilly Setup (build_week)
-- =============================================================================

INSERT INTO tasks (title, description, team, phase, priority, due_date, sort_order, notes, year) VALUES
  ('Chilly Part 1: Get Christopher Walken running', 'Empty center aisle, remove retaining walls. Move grills to frontside of Chilly to set up kitchen.', 'kitchen', 'build_week', 'urgent', '2026-08-23', 200, NULL, 2026),
  ('Chilly: Install AC units', 'Install AC units. Use lots of metal silver tape inside and out to seal up. DO NOT USE SPRAY FOAM. Connect Chilly to power grid, get AC units operational, test.', 'kitchen', 'build_week', 'urgent', '2026-08-23', 210, 'CRITICAL: No spray foam!', 2026),
  ('Chilly: Unload build week food', 'As soon as AC units in Christopher Walken are running and freezers are at proper temps — unload build week food into Christopher Walkin / freezers.', 'kitchen', 'build_week', 'urgent', '2026-08-23', 220, NULL, 2026),
  ('Chilly: Set up kitchen from bins', 'Take all kitchen stuff from the 18 bins recovered from Camp Square One and the Uhaul. Set up Chilly.', 'kitchen', 'build_week', 'high', '2026-08-23', 230, NULL, 2026),
  ('Chilly: Full inventory', 'Inventory everything in Chilly. Important so we know how much we go through for efficiency in future years. Will save a ton of $$.', 'kitchen', 'build_week', 'high', '2026-08-24', 10, NULL, 2026),

  -- Shade
  ('Set up personal shade for Jules', 'Set up just enough shade to cover Jules and your setup.', 'infrastructure', 'build_week', 'medium', '2026-08-23', 240, NULL, 2026),

  -- Showers / Water
  ('Showers: Lay out grey water bladder', 'Lay out grey water bladder to get size. Layout grey water containment for showers, 1,100 gal main water tank, 275 gal kitchen water cube.', 'water', 'build_week', 'high', '2026-08-23', 250, NULL, 2026),
  ('Message the water vendor for water tank delivery', 'Contact (775) 555-0110 via WhatsApp, call, and text. Important info on how to tell the vendor to find camp are in his notes.', 'water', 'build_week', 'urgent', '2026-08-23', 260, NULL, 2026);

-- =============================================================================
-- MONDAY AUG 24 — HEAT Requests & Sign Prep (build_week)
-- =============================================================================

INSERT INTO tasks (title, description, team, phase, priority, due_date, sort_order, notes, year) VALUES
  ('Mark camp sign location', 'Mark off spot for camp sign after front stretch tent is installed.', 'infrastructure', 'build_week', 'high', '2026-08-24', 20, NULL, 2026),
  ('Mark ground anchor screw locations', 'Mark where 6 ground anchor screws go with flags. 3 per leg of sign, 5-10 ft from sign. Farther is better but can''t be in street or across entrance. Ratchet straps go from ground screw to truss.', 'infrastructure', 'build_week', 'high', '2026-08-24', 30, NULL, 2026),
  ('Mark 4x4 post locations for privacy screen', 'Mark where the 4x4 posts for the privacy screen will go with flags.', 'infrastructure', 'build_week', 'high', '2026-08-24', 40, NULL, 2026),
  ('Submit HEAT request for ground screws + posts', 'Flag down placer or go to Placer HQ: Esplanade+5:59 (next to Rangers, opposite DMV). Office hours build week 8/21-8/27: 9AM-9PM (closed 5:30-6:30 PM, Sunday only closed at 2 PM). Request 6 ground screws and 4x4 posts.', 'placement', 'build_week', 'urgent', '2026-08-24', 50, 'CRITICAL: Get on their work list ASAP!', 2026),
  ('Unload food from Uhaul into Chilly', 'Uhaul arrives Friday (likely late night). All hands on deck — unload food directly into Chilly. Also move items to B1, B2, pull out shade structure parts.', 'kitchen', 'build_week', 'high', '2026-08-24', 60, NULL, 2026),
  ('Fuel Depot setup — Jamie', 'Jamie: ASAP with your ID in hand. CC is backup but camp card should be set and ready.', 'logistics', 'build_week', 'high', '2026-08-24', 70, 'Assignee: Jamie.', 2026),
  ('United Site Services setup', 'Jamie / Jules handle United Site Services.', 'logistics', 'build_week', 'high', '2026-08-24', 80, 'Assignee: Jamie / Jules.', 2026);

-- =============================================================================
-- TUESDAY AUG 25 — Front of House + Kitchen (build_week)
-- =============================================================================

INSERT INTO tasks (title, description, team, phase, priority, due_date, sort_order, notes, year) VALUES
  -- Front of House (after shade structure complete)
  ('Front of house: Ground tarps', 'Lay ground tarps in front of house area.', 'infrastructure', 'build_week', 'high', '2026-08-25', 10, NULL, 2026),
  ('Front of house: Stage setup', 'Set up stage and install staircase.', 'entertainment', 'build_week', 'high', '2026-08-25', 20, NULL, 2026),
  ('Front of house: Sound system', 'Set up sound system.', 'entertainment', 'build_week', 'high', '2026-08-25', 30, NULL, 2026),
  ('Front of house: LED lights (tent edges only)', 'Install LED lights around main tent edges only. Rest goes in back of house.', 'power', 'build_week', 'medium', '2026-08-25', 40, NULL, 2026),
  ('Front of house: Cooking flood lamps', 'Set up flood lamps in front of house for cooking. Robin made light trees out of wood last year — probably somewhat deconstructed in B1.', 'power', 'build_week', 'medium', '2026-08-25', 50, NULL, 2026),

  -- Kitchen
  ('Kitchen: Set up 3 flat tops', NULL, 'kitchen', 'build_week', 'high', '2026-08-25', 60, NULL, 2026),
  ('Kitchen: Set up 2 BBQs', NULL, 'kitchen', 'build_week', 'high', '2026-08-25', 70, NULL, 2026),
  ('Kitchen: Set up 2 double burners', NULL, 'kitchen', 'build_week', 'medium', '2026-08-25', 80, NULL, 2026),
  ('Kitchen: Hand washing station', 'Warm water in igloo, soap and paper towels.', 'kitchen', 'build_week', 'high', '2026-08-25', 90, NULL, 2026),
  ('Kitchen: Sink + grey water containment', 'Set up sink with grey water containment.', 'kitchen', 'build_week', 'high', '2026-08-25', 100, NULL, 2026),
  ('Kitchen: Magnetic paper towel holder on Chilly', 'Screw 2 large magnets into plywood. Mount Tork paper towel dispenser to plywood. Mount unit to side of Chilly near handwashing station.', 'kitchen', 'build_week', 'medium', '2026-08-25', 110, NULL, 2026),
  ('Kitchen: Set up dishwashing table', 'Dig down into playa to lower table to washing height.', 'kitchen', 'build_week', 'high', '2026-08-25', 120, NULL, 2026),

  -- Waffle Line
  ('Waffle line: Set up tables', '4 or 5 tables on main line, 1 table on back. White table cloths hang in front (not on top). Top must be plastic.', 'kitchen', 'build_week', 'high', '2026-08-25', 130, 'Don''t put out waffle makers till Sunday!', 2026),
  ('Waffle line: Power grid hookup', 'Only put big waffle makers using 20 amp cables into 20 amp circuits on the 20 amp spider boxes.', 'power', 'build_week', 'high', '2026-08-25', 140, NULL, 2026);

-- =============================================================================
-- TUESDAY/WEDNESDAY AUG 25-26 — Power Grid + B2 + Back of House (build_week)
-- =============================================================================

INSERT INTO tasks (title, description, team, phase, priority, due_date, sort_order, notes, year) VALUES
  -- Power Grid
  ('Power grid: Full deployment', 'Use 5-wire closer to generator, banded cable farther away. 3 power buses (see map).', 'power', 'build_week', 'urgent', '2026-08-25', 150, NULL, 2026),
  ('Power grid: Cable road crossing', 'Place 2 ground protection mats over cable running across road. Lag screw them in to prevent slipping.', 'power', 'build_week', 'high', '2026-08-25', 160, NULL, 2026),

  -- B2
  ('B2: Install shore power', NULL, 'power', 'build_week', 'high', '2026-08-26', 10, NULL, 2026),
  ('B2: Install two overhead lights', NULL, 'power', 'build_week', 'medium', '2026-08-26', 20, NULL, 2026),
  ('B2: Set up plastic shelving', 'Shelving for: swag, booze, mixers. Plus bin for lost and found.', 'logistics', 'build_week', 'medium', '2026-08-26', 30, NULL, 2026),

  -- Shade Structure back of house
  ('Shade structure: Back of house', 'Get ''er done!', 'infrastructure', 'build_week', 'high', '2026-08-26', 40, NULL, 2026),

  -- Ground tarps
  ('Ground tarps: Back of house', 'Lay ground tarps in back of house — lounge and dining area. Do after all shade is up.', 'infrastructure', 'build_week', 'high', '2026-08-26', 50, NULL, 2026);

-- =============================================================================
-- WEDNESDAY AUG 26 — Lounge, Showers, Sign (build_week)
-- =============================================================================

INSERT INTO tasks (title, description, team, phase, priority, due_date, sort_order, notes, year) VALUES
  ('Lounge: Make it look pretty', 'Full lounge setup and decoration.', 'lounge', 'build_week', 'high', '2026-08-26', 60, NULL, 2026),
  ('Showers: Finish building', 'Complete shower construction.', 'water', 'build_week', 'high', '2026-08-26', 70, NULL, 2026),
  ('LED rope lights: Road perimeter', 'Install LED rope lights around road perimeter.', 'power', 'build_week', 'medium', '2026-08-26', 80, NULL, 2026),
  ('Magnetic whiteboard on Chilly', 'Add several magnets to 747 whiteboard, hang on side of Chilly for message board.', 'infrastructure', 'build_week', 'low', '2026-08-26', 90, NULL, 2026);

-- =============================================================================
-- THURSDAY AUG 27 — Sign, Burn Barrels, Polish (build_week)
-- =============================================================================

INSERT INTO tasks (title, description, team, phase, priority, due_date, sort_order, notes, year) VALUES
  ('L''eggo my Ego sign: Reassemble', 'Put the sign back together!', 'infrastructure', 'build_week', 'high', '2026-08-27', 10, NULL, 2026),
  ('Sign: Bolt together truss and lift', 'Bolt together truss on ground. Lay sign on truss and attach. Lift sign up with straps and lots of people to prevent toppling.', 'infrastructure', 'build_week', 'high', '2026-08-27', 20, 'Needs many hands! Min 8+ people.', 2026),
  ('4x4 posts: Install after HEAT digs holes', 'Insert 4x4s into holes. Hang wall to hide internal road.', 'infrastructure', 'build_week', 'high', '2026-08-27', 30, 'Blocked on HEAT request completion.', 2026),
  ('Burn barrel setup', 'Add 3 eye hooks to lip of each burn barrel (triangle pattern). Put circular welding cloth on playa, cinder blocks on top. Put burn barrels on 6" cinder blocks. Ratchet and ground screw into ground so they won''t fall in high wind. Add steel grates on top.', 'infrastructure', 'build_week', 'high', '2026-08-27', 40, NULL, 2026),
  ('Build easels from 2x4s for blackboards', 'Use 2x4s to make easels for the heavy black whiteboards.', 'infrastructure', 'build_week', 'low', '2026-08-27', 50, NULL, 2026),
  ('4x4 stand for Waffolympics signup board', 'Use spare 4x4s and 2x4s to build moveable stand. Screw warped whiteboard into stand.', 'infrastructure', 'build_week', 'low', '2026-08-27', 60, NULL, 2026),
  ('Hang banners', 'Hang all camp banners.', 'infrastructure', 'build_week', 'medium', '2026-08-27', 70, NULL, 2026);

-- =============================================================================
-- FRIDAY/SATURDAY AUG 28-29 — Food Permit + Final Polish (build_week)
-- =============================================================================

INSERT INTO tasks (title, description, team, phase, priority, due_date, sort_order, notes, year) VALUES
  ('Pick up food permit at Center Camp', 'Visit Playa Info area at Center Camp before food service begins. Pickup hours: 11AM-5PM daily Sat-Wed. Quinn should go — maybe bring Sam or Alex so they know for future.', 'kitchen', 'build_week', 'urgent', '2026-08-28', 10, 'Assignee: Quinn (+ Sam or Alex for training).', 2026);
