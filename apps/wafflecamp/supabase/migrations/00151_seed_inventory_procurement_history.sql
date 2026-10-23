-- Seed inventory from procurement/purchase history spreadsheet
-- TRUE items = delivered/purchased (qty from notes or 1)
-- FALSE items = not yet purchased (qty 0, flagged need_to_purchase where still relevant)

-- =============================================================================
-- KITCHEN / FOOD & BEVERAGE
-- =============================================================================

INSERT INTO inventory_items (name, category, location, quantity_on_hand, quantity_needed, need_to_purchase, notes) VALUES
  ('Pitchers', 'kitchen', 'chilly', 0, 0, true, 'Need count during audit.'),
  ('Waffle Mix - Regular', 'kitchen', 'chilly', 0, 0, true, 'Vendor: Golden Malted. Ordered annually.'),
  ('Waffle Mix - Gluten Free', 'kitchen', 'chilly', 0, 0, true, 'Vendor: Golden Malted. Ordered annually.'),
  ('Syrup', 'kitchen', 'chilly', 0, 0, true, 'Vendor: Golden Malted. Ordered annually.'),
  ('Cinnamon Toast Crunch Spread', 'kitchen', 'chilly', 5, 0, false, 'Vendor: Amazon. Bought 5 bottles 8/10/24.'),
  ('Cinnamon Toast Crunch Powder Sprinkles', 'kitchen', 'chilly', 1, 0, false, 'Purchased 2024.'),
  ('Electrolyte Powder Mix', 'kitchen', 'chilly', 0, 0, true, 'Vendor: Amazon. Ordered 8/4/2023.'),
  ('Snacks for Camp', 'kitchen', 'chilly', 0, 0, true, 'Assorted snacks — determine quantity needed.'),
  ('Aluminum Serving Pans with Tops', 'kitchen', 'chilly', 0, 0, true, 'For dinner/waffles service.'),
  ('Ladles for Waffles', 'kitchen', 'chilly', 0, 0, true, 'Need count during audit.'),
  ('Coffee for Camp', 'kitchen', 'chilly', 1, 0, false, 'Purchased 2024. Reorder annually.'),
  ('Creamer for Coffee', 'kitchen', 'chilly', 1, 0, false, 'Purchased 2024. Reorder annually.'),
  ('48-Cup Big Coffee Carafe', 'kitchen', 'chilly', 1, 0, false, 'Purchased 2024.'),
  ('Syringes for Doping Shots (300ct)', 'kitchen', 'chilly', 1, 0, false, 'Vendor: Amazon. $124.95. Delivered 8/4/24.'),
  ('Jello for Doping Shots (19 packets)', 'kitchen', 'chilly', 1, 0, false, 'Vendor: Amazon. $170.05. Delivered 8/4/24.'),
  ('Whisky for Pump Drivers', 'kitchen', 'unknown', 0, 0, true, 'Vendor: Reno Costco. Determine quantity needed.'),
  ('Booze for Doping Shots', 'kitchen', 'unknown', 0, 0, true, 'Vendor: Reno Costco.'),
  ('Burnable Paper Plates', 'kitchen', 'chilly', 0, 0, true, 'Vendor: Reno Costco. For dirty hippies.'),

  -- Cleaning & Sanitation
  ('Sanitizer Buckets', 'kitchen', 'chilly', 4, 0, false, 'Vendor: Amazon. 4 purchased 8/4/24.'),
  ('Sanitizer Test Strips (2 bottles, 100ea)', 'kitchen', 'chilly', 2, 0, false, 'Vendor: Amazon. Purchased 8/4/24.'),
  ('Sanitizing Tablets (2 bottles, 150ea)', 'kitchen', 'chilly', 2, 0, false, 'Vendor: Amazon. Purchased 8/4/24.'),
  ('Spray Bottles for Sanitizing', 'kitchen', 'chilly', 1, 0, false, 'Purchased 2024. For surfaces and showers.'),
  ('5-Gal Food Grade Buckets', 'kitchen', 'chilly', 6, 0, false, 'Vendor: Amazon. 6 purchased 8/4/24.'),
  ('Food Grade Buckets 5-6 (Reno)', 'kitchen', 'chilly', 6, 0, false, 'Purchased in Reno 2024.'),
  ('Home Depot Buckets', 'kitchen', 'chilly', 5, 0, false, '5 purchased in Reno 2024.'),
  ('Disposable Paper Towels', 'kitchen', 'chilly', 1, 0, false, 'Purchased 2024. Reorder annually.'),
  ('Hand Soap', 'kitchen', 'chilly', 1, 0, false, 'Purchased 2024. Reorder annually.'),
  ('Bleach', 'kitchen', 'chilly', 1, 0, false, 'Purchased 2024. Reorder annually.'),
  ('Rags', 'kitchen', 'chilly', 0, 0, true, 'Need count during audit.'),
  ('Dishwashing Aprons - Rubber', 'kitchen', 'chilly', 1, 0, false, 'Purchased 2024.'),
  ('Hooks for Hanging Utensils', 'kitchen', 'chilly', 1, 0, false, 'Vendor: Amazon. Ordered 8/4/2023.'),
  ('Thermometers', 'kitchen', 'chilly', 0, 0, true, 'Need for food safety.'),
  ('Plastic Pull-Out Shelves', 'kitchen', 'chilly', 0, 0, true, 'For Chilly organization.');

-- =============================================================================
-- INFRASTRUCTURE / SHADE / BUILD
-- =============================================================================

INSERT INTO inventory_items (name, category, location, quantity_on_hand, quantity_needed, need_to_purchase, notes) VALUES
  ('16ft Pipe for Shade', 'infrastructure', 'container_b1', 5, 0, false, 'Vendor: MP Canopies. 5 ordered 8/7/2023.'),
  ('Shade Structure F5 (5-Way Center) 1-5/8"', 'infrastructure', 'container_b1', 18, 0, false, 'Vendor: MP Canopies. 18 ordered 8/7/2023.'),
  ('2x4 Lumber', 'infrastructure', 'container_b1', 0, 0, true, 'Need count. Purchase as needed.'),
  ('Cinder Blocks for Burn Barrels', 'infrastructure', 'onsite', 1, 0, false, 'Vendor: Home Depot. Purchased 2024.'),
  ('Metal Grating for Burn Barrels', 'infrastructure', 'container_b1', 0, 0, true, 'Vendor: Home Depot.'),
  ('Folding Benches', 'infrastructure', 'container_b2', 0, 0, true, 'Need count and assess if more needed.'),
  ('Heavy Duty Clear Plastic (tables/drying rack)', 'infrastructure', 'chilly', 0, 0, true, 'For covering tables and drying rack.'),
  ('Heavy Duty Clamps for Clear Plastic', 'infrastructure', 'chilly', 1, 0, false, 'Purchased 2024.');

-- =============================================================================
-- POWER / ELECTRICAL
-- =============================================================================

INSERT INTO inventory_items (name, category, location, quantity_on_hand, quantity_needed, need_to_purchase, notes) VALUES
  ('15/20A Household w/ 20A Breaker', 'power', 'container_b1', 2, 0, false, 'Vendor: Amazon. 2 purchased 6/12/24.'),
  ('Lighted Plug and Connector Set 20 Amp', 'power', 'container_b1', 5, 0, false, 'Vendor: Amazon. 5 purchased 6/11/24.'),
  ('50 Amp Twist Lock Adapter', 'power', 'container_b1', 4, 0, false, 'Vendor: Amazon. 4 purchased 6/12/24.'),
  ('Shore Power Port', 'power', 'container_b1', 0, 0, true, 'Vendor: Amazon. Ordered 8/4/2023.'),
  ('Timer for AC Unit', 'power', 'chilly', 1, 0, false, 'Vendor: Amazon. Delivered 8/4/2023.'),
  ('Wifi Router for Lights and Starlink', 'power', 'chilly', 0, 0, true, 'Determine if needed for light control.'),
  ('2ft Shop Light with Pull Chain', 'power', 'chilly', 1, 0, false, 'Vendor: Amazon. Delivered 8/4/2023.'),
  ('Alarm for Christopher Walkin', 'power', 'chilly', 0, 0, true, 'Noted 4/27/24. Not yet purchased.');

-- =============================================================================
-- TOOLS / HARDWARE
-- =============================================================================

INSERT INTO inventory_items (name, category, location, quantity_on_hand, quantity_needed, need_to_purchase, notes) VALUES
  ('2" Drill Bit', 'tools', 'container_b1', 1, 0, false, 'Vendor: Amazon. Delivered 8/4/2023.'),
  ('3/8 x 6 Lag Bolts (100ct) with Washers', 'tools', 'container_b1', 100, 0, false, 'Vendor: Amazon. Purchased 6/23/24.'),
  ('3/8" Lag Bolt Sockets', 'tools', 'container_b1', 1, 0, false, 'Vendor: Amazon. Purchased 6/25/24.'),
  ('Lag Screw Socket Sets', 'tools', 'container_b1', 0, 0, true, 'NEED MORE! Cross-reference with inventory audit.'),
  ('Ratchet Straps', 'tools', 'container_b1', 0, 0, true, 'Maybe more needed for tying stuff down.'),
  ('Blue Masking Tape', 'tools', 'container_b1', 0, 0, true, 'Need count during audit.'),
  ('Clear Packing Tape', 'tools', 'container_b1', 1, 0, false, 'Purchased 2024.');

-- =============================================================================
-- WATER / PLUMBING
-- =============================================================================

INSERT INTO inventory_items (name, category, location, quantity_on_hand, quantity_needed, need_to_purchase, notes) VALUES
  ('Hand Washing Station Igloo', 'water', 'chilly', 1, 0, false, 'Vendor: Amazon. Purchased 5/25/24.'),
  ('Hand Washing Station Stickers', 'water', 'chilly', 1, 0, false, 'Vendor: Amazon. Purchased 5/27/24.'),
  ('3-Gallon Gatorade Jugs', 'water', 'chilly', 3, 0, false, 'Vendor: Home Depot. 3 purchased 8/9/2023.'),
  ('Extra Water', 'water', 'unknown', 0, 0, true, 'Vendor: Reno Walmart. Purchase before event.'),
  ('Various Water Hose Parts/Attachments', 'water', 'container_b1', 0, 0, true, 'Vendor: Home Depot. Need inventory.'),
  ('25ft Water Hose', 'water', 'container_b1', 1, 0, false, 'Vendor: Amazon. Purchased 8/13/24.');

-- =============================================================================
-- SAFETY
-- =============================================================================

INSERT INTO inventory_items (name, category, location, quantity_on_hand, quantity_needed, need_to_purchase, notes) VALUES
  ('48" Round FirePit Mat for Burn Barrels', 'safety', 'container_b1', 2, 0, false, 'Vendor: Amazon. 2 purchased 4/27/24.'),
  ('40x40" Fire Blankets', 'safety', 'chilly', 4, 0, false, 'Vendor: Amazon. 4 purchased 4/27/24.'),
  ('No Smoking Signs', 'safety', 'onsite', 2, 0, false, 'Vendor: Amazon. 2 purchased 7/18/24.'),
  ('Fuel and Tiki Burner for Waffle Torch', 'safety', 'container_b1', 0, 0, true, 'Need to source fuel.');

-- =============================================================================
-- DECOR / LIGHTING
-- =============================================================================

INSERT INTO inventory_items (name, category, location, quantity_on_hand, quantity_needed, need_to_purchase, notes) VALUES
  ('LED Rope Lights for Road', 'decor', 'container_b1', 1, 0, false, 'Vendor: Amazon. Ordered 8/7/2023.'),
  ('LED Tea Lights', 'decor', 'container_b2', 1, 0, false, 'Vendor: Amazon. Purchased 8/3/24.'),
  ('Inflatable Waffle Decorations', 'decor', 'container_b2', 0, 0, true, 'Vendor: Amazon. Ordered 8/6/2023.'),
  ('30 Round Glass Tiles', 'decor', 'container_b2', 30, 0, false, 'Vendor: Amazon. Purchased 8/3/24.'),
  ('Flowy Fabric for Lounge', 'decor', 'container_b2', 1, 0, false, 'Purchased 2024.'),
  ('Party Lighting / Lasers for Monday Night', 'decor', 'container_b2', 0, 0, true, 'For Monday night party.'),
  ('Table Cloths (replacements)', 'decor', 'container_b1', 0, 0, true, 'In case current ones are rough.');

-- =============================================================================
-- SWAG / EVENTS / WAFFOLYMPICS
-- =============================================================================

INSERT INTO inventory_items (name, category, location, quantity_on_hand, quantity_needed, need_to_purchase, notes) VALUES
  ('Referee Uniforms', 'swag', 'container_b1', 4, 0, false, 'Vendor: Amazon. 4 purchased 8/18/24 — $39.99.'),
  ('Ribbon Lanyards for Medals (90ct)', 'swag', 'container_b1', 90, 0, false, 'Vendor: Amazon. Purchased 8/9/24.'),
  ('Waffolympics Headbands', 'swag', 'container_b1', 0, 0, true, 'Determine if needed.'),
  ('Waffolympics Flag', 'swag', 'container_b1', 1, 0, false, 'Purchased 2024.'),
  ('Blindfolds for Waffolympics', 'swag', 'container_b1', 1, 0, false, 'Purchased 2024.'),
  ('Privacy Screen for Waffolympics', 'swag', 'container_b1', 0, 0, true, 'Determine if needed.'),
  ('24-Inch Spinner Prize Wheel', 'swag', 'container_b1', 1, 0, false, 'Vendor: Amazon. Purchased 8/4/24.'),
  ('Clown Gloves', 'swag', 'container_b1', 1, 0, false, 'Purchased 2024.'),
  ('Self-Inking Stamps for ID Check at Bar', 'swag', 'chilly', 4, 0, false, 'Vendor: Amazon. 4 purchased 8/4/24.');

-- =============================================================================
-- SURVEY / PLACEMENT
-- =============================================================================

INSERT INTO inventory_items (name, category, location, quantity_on_hand, quantity_needed, need_to_purchase, notes) VALUES
  ('Survey Flags (300ct)', 'tools', 'container_b1', 300, 0, false, 'Vendor: Amazon. Purchased 6/12/24.'),
  ('Survey Measuring Wheel', 'tools', 'container_b1', 1, 0, false, 'Vendor: Amazon. Purchased 6/12/24.');

-- =============================================================================
-- LOCKS / SECURITY
-- =============================================================================

INSERT INTO inventory_items (name, category, location, quantity_on_hand, quantity_needed, need_to_purchase, notes) VALUES
  ('Porto/Shower Combo Locks', 'infrastructure', 'container_b1', 16, 0, false, 'Vendor: Amazon. 16 purchased 8/4/24.'),
  ('Locks for Portos/Showers (original)', 'infrastructure', 'container_b1', 1, 0, false, 'Vendor: Amazon. Purchased 8/4/2023.'),
  ('Paracord for Locks', 'infrastructure', 'container_b1', 1, 0, false, 'Vendor: Amazon. Purchased 8/18/24.'),
  ('Rubber Bands for Locks', 'infrastructure', 'container_b1', 1, 0, false, 'Vendor: Amazon. Purchased 8/18/24.');

-- =============================================================================
-- OFFICE / ADMIN / MISC
-- =============================================================================

INSERT INTO inventory_items (name, category, location, quantity_on_hand, quantity_needed, need_to_purchase, notes) VALUES
  ('Pens for Black Whiteboard', 'other', 'chilly', 0, 0, true, 'Need to buy.'),
  ('Label Maker', 'other', 'chilly', 0, 0, true, 'Need to purchase.'),
  ('White Gaffer Tape', 'other', 'container_b1', 4, 0, false, 'Vendor: Amazon. 4 rolls purchased 5/27/24.'),
  ('Dry Erase Board Cleaner Spray', 'other', 'chilly', 0, 0, true, 'Need to purchase.'),
  ('Two Wall Clocks', 'other', 'chilly', 2, 0, false, 'Vendor: Amazon. For shifts/meetup timing. Purchased 8/7/24.'),
  ('USB-A to USB-B Printer Cable', 'other', 'chilly', 1, 0, false, 'Vendor: Amazon. Purchased 4/28/24.'),
  ('USB-C Printer Cable', 'other', 'chilly', 1, 0, false, 'Vendor: Amazon. Purchased 4/28/24.'),
  ('Petty Cash (50s and 20s)', 'other', 'chilly', 1, 0, false, 'Purchased 2024. Replenish annually.'),
  ('Speaker and Microphone for Chariot', 'other', 'container_b1', 1, 0, false, 'Vendor: Amazon. Purchased 8/28/24 — $286.59.'),
  ('Battery for Chariot', 'other', 'container_b1', 0, 0, true, 'Need to source.');

-- =============================================================================
-- BUILD WEEK TASKS (referenced in list but tracked as inventory)
-- =============================================================================

INSERT INTO inventory_items (name, category, location, quantity_on_hand, quantity_needed, need_to_purchase, notes) VALUES
  ('Easels for Heavy Blackboards', 'infrastructure', 'container_b1', 0, 0, true, 'Need to build during build week.');
