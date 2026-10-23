-- View that renders contract_sections into html_content when the document
-- has no inline html_content. This lets PostgREST clients (mobile app, API)
-- query a single view instead of joining contract_sections manually.
--
-- Drop-then-create instead of CREATE OR REPLACE: an earlier definition of
-- this view may have been applied directly (e.g. via Studio) without the
-- documenso_template_id column, and CREATE OR REPLACE rejects column-order
-- changes (SQLSTATE 42P16). DROP IF EXISTS is safe because no other view,
-- function, or policy depends on this view (verified via pg_depend).
DROP VIEW IF EXISTS document_with_content;

CREATE VIEW document_with_content WITH (security_invoker = true) AS
SELECT
  d.id,
  d.name,
  d.description,
  d.document_type,
  d.file_path,
  d.external_url,
  d.deadline,
  d.year,
  d.is_active,
  d.requires_esignature,
  d.documenso_template_id,
  COALESCE(
    NULLIF(TRIM(d.html_content), ''),
    (
      SELECT string_agg(
        '<div style="margin-bottom:24px;">' ||
        '<h2 style="font-size:18px;font-weight:700;color:#1a1a1a;margin:0 0 12px 0;padding-bottom:8px;border-bottom:1px solid #e5e5e5;">' ||
        cs.title || '</h2>' ||
        '<div style="font-size:14px;line-height:1.7;color:#333;">' ||
        cs.body_html || '</div></div>',
        '' ORDER BY cs.sort_order
      )
      FROM contract_sections cs
      WHERE cs.document_id = d.id
    )
  ) AS html_content,
  d.created_at,
  d.updated_at
FROM documents d;

-- Grant read access to authenticated users (matches documents table RLS pattern)
GRANT SELECT ON document_with_content TO authenticated;
