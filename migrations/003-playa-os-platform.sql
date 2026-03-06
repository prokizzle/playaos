-- Extend organizations table
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS preset text;
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS custom_domain text;
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS features jsonb DEFAULT '{}';
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS plan text DEFAULT 'free';
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS plan_expires_at timestamptz;
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS owner_clerk_user_id text;

CREATE UNIQUE INDEX IF NOT EXISTS organizations_custom_domain_key ON organizations(custom_domain) WHERE custom_domain IS NOT NULL;

-- Within-org role abilities (CASL Layer 2)
CREATE TABLE IF NOT EXISTS org_abilities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  role text NOT NULL,
  action text NOT NULL,
  subject text NOT NULL,
  conditions jsonb,
  inverted boolean DEFAULT false,
  created_at timestamptz DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_org_abilities_org_role ON org_abilities(org_id, role);

-- Structured + rich content per org
CREATE TABLE IF NOT EXISTS org_content (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  key text NOT NULL,
  value_text text,
  value_rich jsonb,
  updated_by uuid REFERENCES profiles(id) ON DELETE SET NULL,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  UNIQUE (org_id, key)
);

-- Email templates per org (falls back to platform default)
CREATE TABLE IF NOT EXISTS email_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  template_key text NOT NULL,
  subject text NOT NULL,
  body_rich jsonb NOT NULL,
  is_active boolean DEFAULT true,
  updated_by uuid REFERENCES profiles(id) ON DELETE SET NULL,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  UNIQUE (org_id, template_key)
);
