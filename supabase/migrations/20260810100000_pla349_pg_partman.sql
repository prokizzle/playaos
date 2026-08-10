-- PLA-349: enable pg_partman for future time/org partitioning.
-- Do not attach parents until a table exceeds ~500k rows (see runbook).

SET lock_timeout = '2s';
SET statement_timeout = '20s';

CREATE SCHEMA IF NOT EXISTS partman;
CREATE EXTENSION IF NOT EXISTS pg_partman WITH SCHEMA partman;

COMMENT ON EXTENSION pg_partman IS
  'PLA-349: automated partition management — activate per-table when n_live_tup warrants it.';
