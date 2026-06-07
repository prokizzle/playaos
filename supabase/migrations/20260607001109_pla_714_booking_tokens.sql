-- PLA-714: Token-based interview booking links — one per application.
CREATE TABLE interview_booking_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  token text NOT NULL UNIQUE,
  booking_link_id uuid NOT NULL REFERENCES booking_links(id) ON DELETE CASCADE,
  expires_at timestamptz,
  created_at timestamptz DEFAULT now(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX idx_booking_tokens_application ON interview_booking_tokens(application_id);
CREATE INDEX idx_booking_tokens_token ON interview_booking_tokens(token);
CREATE INDEX idx_booking_tokens_org ON interview_booking_tokens(org_id);
