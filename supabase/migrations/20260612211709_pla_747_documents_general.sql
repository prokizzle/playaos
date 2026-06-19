-- PLA-747: Documents API — add a published-at timestamp so documents can be
-- published to members independently of the legacy is_active flag, and widen
-- the document_type CHECK to cover the general document types exposed by the
-- v1 REST API (policy / guide / announcement) alongside the existing portal
-- types. Both additions are non-destructive: published_at is nullable, and the
-- CHECK only gains values.

alter table public.documents
  add column if not exists published_at timestamptz;

-- Backfill: member visibility now gates on published_at, but pre-existing
-- documents were surfaced via the legacy is_active flag. Treat already-active
-- documents as published so they stay member-visible after this migration
-- (otherwise every live document would silently disappear from members).
update public.documents
  set published_at = created_at
  where published_at is null
    and is_active = true;

alter table public.documents
  drop constraint if exists documents_document_type_check;

-- Add the widened CHECK as NOT VALID first so the ADD CONSTRAINT does not take
-- an ACCESS EXCLUSIVE lock for a full-table scan; VALIDATE in a separate
-- statement (only a SHARE UPDATE EXCLUSIVE lock, no table rewrite).
alter table public.documents
  add constraint documents_document_type_check
  check (
    document_type = any (
      array[
        'required'::text,
        'resource'::text,
        'waiver'::text,
        'culture_contract'::text,
        'policy'::text,
        'guide'::text,
        'announcement'::text
      ]
    )
  ) not valid;

alter table public.documents
  validate constraint documents_document_type_check;
