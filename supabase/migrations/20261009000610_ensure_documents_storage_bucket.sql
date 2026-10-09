-- The document parity migration raised an existing bucket's limit but did not
-- provision it on installations where no document had been uploaded yet.
-- Access stays server-owned: camp authorization precedes signed upload/download
-- URLs, and no browser-wide storage policy is added.
INSERT INTO storage.buckets AS bucket (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'documents',
  'documents',
  false,
  104857600,
  ARRAY[
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'video/mp4',
    'video/webm',
    'video/ogg',
    'video/quicktime'
  ]
)
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = CASE WHEN bucket.file_size_limit IS NULL THEN NULL
    ELSE GREATEST(bucket.file_size_limit, EXCLUDED.file_size_limit) END,
  allowed_mime_types = CASE WHEN bucket.allowed_mime_types IS NULL THEN NULL
    ELSE ARRAY(SELECT DISTINCT mime FROM unnest(bucket.allowed_mime_types || EXCLUDED.allowed_mime_types) AS mime ORDER BY mime) END;
