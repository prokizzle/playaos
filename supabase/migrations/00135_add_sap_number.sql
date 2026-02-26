-- Add SAP number tracking to assignments
-- SAP number is the unique pass identifier issued by the org

ALTER TABLE sap_assignments
ADD COLUMN IF NOT EXISTS sap_number TEXT;

-- SAP numbers must be unique (NULLs are allowed — multiple assignments can lack a number)
CREATE UNIQUE INDEX IF NOT EXISTS idx_sap_assignments_sap_number
  ON sap_assignments (sap_number)
  WHERE sap_number IS NOT NULL;
