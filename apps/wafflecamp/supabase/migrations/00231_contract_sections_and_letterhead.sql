-- Contract sections: named, ordered content blocks within a contract document
CREATE TABLE contract_sections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id UUID REFERENCES documents(id) ON DELETE CASCADE NOT NULL,
  title TEXT NOT NULL,
  body_html TEXT NOT NULL DEFAULT '',
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_contract_sections_document ON contract_sections(document_id);
CREATE INDEX idx_contract_sections_sort ON contract_sections(document_id, sort_order);

CREATE TRIGGER contract_sections_updated_at
  BEFORE UPDATE ON contract_sections
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at();

-- RLS: admin-only CRUD
ALTER TABLE contract_sections ENABLE ROW LEVEL SECURITY;

CREATE POLICY "contract_sections_admin_all" ON contract_sections
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
        AND profiles.role IN ('admin', 'super_admin')
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
        AND profiles.role IN ('admin', 'super_admin')
    )
  );

-- Letterhead config on existing app_config singleton
ALTER TABLE app_config ADD COLUMN IF NOT EXISTS camp_name TEXT NOT NULL DEFAULT 'Waffles & House';
ALTER TABLE app_config ADD COLUMN IF NOT EXISTS legal_entity TEXT NOT NULL DEFAULT 'Waffles & House LLC';
ALTER TABLE app_config ADD COLUMN IF NOT EXISTS logo_path TEXT;
ALTER TABLE app_config ADD COLUMN IF NOT EXISTS address_lines TEXT[] DEFAULT '{}';
ALTER TABLE app_config ADD COLUMN IF NOT EXISTS contract_footer_text TEXT;

-- Migrate existing html_content into contract_sections.
-- Each document with html_content gets one section titled "Contract Terms".
-- Full-page HTML (<!DOCTYPE...) has its body extracted; fragments are used as-is.
INSERT INTO contract_sections (document_id, title, body_html, sort_order)
SELECT
  d.id,
  'Contract Terms',
  CASE
    WHEN d.html_content ~* '^\s*<!DOCTYPE' OR d.html_content ~* '^\s*<html'
    THEN COALESCE(
      substring(d.html_content FROM '(?s)<body[^>]*>(.*)</body>'),
      d.html_content
    )
    ELSE d.html_content
  END,
  0
FROM documents d
WHERE d.html_content IS NOT NULL
  AND trim(d.html_content) <> '';
