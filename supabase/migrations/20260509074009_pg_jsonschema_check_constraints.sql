-- PLA-340: Add pg_jsonschema CHECK constraints to key jsonb columns.
-- Uses NOT VALID pattern to avoid locking rows on existing tables, then validates.
--
-- API: jsonschema_validation_errors(schema json, instance json) → text[]
-- Returns empty array when valid; non-empty means constraint violation.

CREATE EXTENSION IF NOT EXISTS pg_jsonschema;

-- org_configs.feature_flags — Record<string, boolean>
-- All feature flag values must be booleans; arbitrary string keys are allowed.
ALTER TABLE org_configs
  ADD CONSTRAINT org_configs_feature_flags_schema
  CHECK (
    jsonschema_validation_errors(
      '{"type":"object","additionalProperties":{"type":"boolean"}}'::json,
      feature_flags::json
    ) = '{}'
  ) NOT VALID;

ALTER TABLE org_configs VALIDATE CONSTRAINT org_configs_feature_flags_schema;

-- org_integrations.credentials — currently an object (e.g. {apiKey}) or {} when
-- deactivated; encryption is a future TODO. No schema constraint applied here.

-- org_integrations.metadata — provider-specific object; must not be a scalar.
ALTER TABLE org_integrations
  ADD CONSTRAINT org_integrations_metadata_schema
  CHECK (
    jsonschema_validation_errors(
      '{"type":"object"}'::json,
      metadata::json
    ) = '{}'
  ) NOT VALID;

ALTER TABLE org_integrations VALIDATE CONSTRAINT org_integrations_metadata_schema;
