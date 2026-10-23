-- Add subcategory column to listings table
ALTER TABLE listings ADD COLUMN subcategory TEXT;

-- Create index for subcategory filtering
CREATE INDEX idx_listings_subcategory ON listings(subcategory) WHERE subcategory IS NOT NULL;

-- Create composite index for category + subcategory filtering
CREATE INDEX idx_listings_category_subcategory ON listings(category, subcategory);
