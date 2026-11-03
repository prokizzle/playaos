-- ADR-129 / playa-0i3qp.11.6: validate same-org event FKs separately from constraint creation.
SET lock_timeout = '2s';
SET statement_timeout = '10min';

ALTER TABLE public.add_ons
  VALIDATE CONSTRAINT add_ons_event_same_org_fkey;
ALTER TABLE public.commitments
  VALIDATE CONSTRAINT commitments_event_same_org_fkey;
