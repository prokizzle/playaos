## 2026-12-25 — Axiom ingest through the org's edge deployment (ADR-137)

- New optional server env `AXIOM_EDGE` (e.g. `us-east-1.aws.edge.axiom.co`), passed to the Axiom
  client in `packages/portal-infra` and the wafflecamp copy. Orgs on an edge deployment reject ingest
  to `api.axiom.co`; without it every log batch failed with HTTP 400.
