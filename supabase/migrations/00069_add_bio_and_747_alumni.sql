-- Add bio field for member profiles
ALTER TABLE profiles ADD COLUMN bio TEXT;

-- Add 747 alumni flag for members who were part of Camp 747
ALTER TABLE profiles ADD COLUMN is_747_alumni BOOLEAN DEFAULT false;

COMMENT ON COLUMN profiles.bio IS 'Short bio/about text displayed on member profile';
COMMENT ON COLUMN profiles.is_747_alumni IS 'Whether member was part of the 747 Camp';
