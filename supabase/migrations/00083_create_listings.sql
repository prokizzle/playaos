-- 00083_create_listings.sql
-- CampList: Community classifieds for Wafflecamp

CREATE TABLE listings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users NOT NULL,
  category text NOT NULL CHECK (category IN (
    'for_sale', 'free', 'wanted', 'services', 'gigs',
    'housing', 'lost_found', 'rides', 'community', 'missed_connections'
  )),
  title text NOT NULL CHECK (char_length(title) <= 100),
  body text NOT NULL CHECK (char_length(body) <= 5000),
  price integer,
  location text,
  reply_email text NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'removed')),
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  search_vector tsvector GENERATED ALWAYS AS (
    setweight(to_tsvector('english', coalesce(title, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(body, '')), 'B')
  ) STORED
);

CREATE INDEX listings_category_idx ON listings(category);
CREATE INDEX listings_created_at_idx ON listings(created_at DESC);
CREATE INDEX listings_user_id_idx ON listings(user_id);
CREATE INDEX listings_status_idx ON listings(status);
CREATE INDEX listings_search_idx ON listings USING GIN(search_vector);

CREATE OR REPLACE FUNCTION update_listings_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER listings_updated_at
  BEFORE UPDATE ON listings
  FOR EACH ROW
  EXECUTE FUNCTION update_listings_updated_at();

CREATE TABLE listing_images (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id uuid REFERENCES listings ON DELETE CASCADE NOT NULL,
  storage_path text NOT NULL,
  position integer NOT NULL CHECK (position BETWEEN 1 AND 6),
  created_at timestamptz DEFAULT now()
);

CREATE INDEX listing_images_listing_id_idx ON listing_images(listing_id);

CREATE TABLE listing_replies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id uuid REFERENCES listings NOT NULL,
  from_user_id uuid REFERENCES auth.users NOT NULL,
  sent_at timestamptz DEFAULT now()
);

CREATE TABLE listing_flags (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id uuid REFERENCES listings NOT NULL,
  user_id uuid REFERENCES auth.users NOT NULL,
  reason text NOT NULL CHECK (reason IN ('spam', 'prohibited', 'other')),
  created_at timestamptz DEFAULT now(),
  UNIQUE(listing_id, user_id)
);

-- RLS Policies
ALTER TABLE listings ENABLE ROW LEVEL SECURITY;
ALTER TABLE listing_images ENABLE ROW LEVEL SECURITY;
ALTER TABLE listing_replies ENABLE ROW LEVEL SECURITY;
ALTER TABLE listing_flags ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can read active listings"
  ON listings FOR SELECT
  USING (status = 'active' OR auth.uid() = user_id OR
         (auth.jwt() ->> 'user_role')::text IN ('admin', 'super_admin'));

CREATE POLICY "Users can insert own listings"
  ON listings FOR INSERT
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update own listings"
  ON listings FOR UPDATE
  USING (auth.uid() = user_id OR (auth.jwt() ->> 'user_role')::text IN ('admin', 'super_admin'));

CREATE POLICY "Users can delete own listings"
  ON listings FOR DELETE
  USING (auth.uid() = user_id);

CREATE POLICY "Anyone can read listing images"
  ON listing_images FOR SELECT
  USING (EXISTS (
    SELECT 1 FROM listings WHERE listings.id = listing_images.listing_id
    AND (listings.status = 'active' OR auth.uid() = listings.user_id)
  ));

CREATE POLICY "Users can insert images for own listings"
  ON listing_images FOR INSERT
  WITH CHECK (EXISTS (
    SELECT 1 FROM listings WHERE listings.id = listing_images.listing_id
    AND auth.uid() = listings.user_id
  ));

CREATE POLICY "Users can delete images for own listings"
  ON listing_images FOR DELETE
  USING (EXISTS (
    SELECT 1 FROM listings WHERE listings.id = listing_images.listing_id
    AND auth.uid() = listings.user_id
  ));

CREATE POLICY "Users can read own replies"
  ON listing_replies FOR SELECT
  USING (auth.uid() = from_user_id);

CREATE POLICY "Users can read own flags"
  ON listing_flags FOR SELECT
  USING (auth.uid() = user_id OR (auth.jwt() ->> 'user_role')::text IN ('admin', 'super_admin'));

CREATE POLICY "Users can insert flags"
  ON listing_flags FOR INSERT
  WITH CHECK (auth.uid() = user_id);

-- Storage bucket for listing images
INSERT INTO storage.buckets (id, name, public)
VALUES ('listing-images', 'listing-images', true)
ON CONFLICT (id) DO NOTHING;

CREATE POLICY "Users can upload listing images"
  ON storage.objects FOR INSERT
  WITH CHECK (
    bucket_id = 'listing-images' AND
    auth.uid()::text = (storage.foldername(name))[1]
  );

CREATE POLICY "Anyone can read listing images storage"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'listing-images');

CREATE POLICY "Users can delete own listing images"
  ON storage.objects FOR DELETE
  USING (
    bucket_id = 'listing-images' AND
    auth.uid()::text = (storage.foldername(name))[1]
  );
