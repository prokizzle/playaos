-- Drop listings tables (Camp List relic from wafflecamp, unused in this app)

-- Drop child tables first (FK dependencies)
DROP TABLE IF EXISTS listing_images CASCADE;
DROP TABLE IF EXISTS listing_replies CASCADE;
DROP TABLE IF EXISTS listing_flags CASCADE;

-- Drop parent table
DROP TABLE IF EXISTS listings CASCADE;
