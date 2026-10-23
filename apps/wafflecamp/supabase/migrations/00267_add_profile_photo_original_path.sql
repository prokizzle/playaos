-- Track the full-resolution original alongside the cropped avatar.
-- profile_photo_path remains the cropped 280x280 used in directory/profile UI;
-- profile_photo_original_path points at the untouched upload, used for the
-- admin photo export so printed directories can use higher-resolution images.

ALTER TABLE profiles
  ADD COLUMN IF NOT EXISTS profile_photo_original_path text;

COMMENT ON COLUMN profiles.profile_photo_original_path IS
  'Public URL or bucket path of the original uploaded photo (pre-crop). Falls back to profile_photo_path for legacy rows.';
