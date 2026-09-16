-- PLA-1205: consent-audit trail for DustJunkie bike-rental requests (ADR-091,
-- amends ADR-088 §7). Records only that a request was made and what was
-- consented to -- never the full request, and never phone or billing address
-- (those keep passing straight through to DustJunkie unstored).

set lock_timeout = '2s';
set statement_timeout = '30s';

CREATE TABLE "public"."bike_rental_consents" (
    "id" uuid DEFAULT gen_random_uuid() NOT NULL,
    "org_id" uuid NOT NULL,
    "profile_id" uuid NOT NULL,
    "dustjunkie_request_id" text,
    "waiver_version" text NOT NULL,
    "waiver_text_hash" text NOT NULL,
    "agreement_checkboxes" jsonb NOT NULL,
    "bike_model" text NOT NULL,
    "bike_type" text NOT NULL,
    "created_at" timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT "bike_rental_consents_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "public"."bike_rental_consents" OWNER TO "postgres";

COMMENT ON TABLE "public"."bike_rental_consents" IS
  'Consent-audit trail only, not the full request. DustJunkie remains the system of record (ADR-088). No phone or billing address (ADR-091).';

COMMENT ON COLUMN "public"."bike_rental_consents"."dustjunkie_request_id" IS
  'DustJunkie''s id for the request. Null only if the vendor call failed before returning one.';

ALTER TABLE ONLY "public"."bike_rental_consents"
    ADD CONSTRAINT "bike_rental_consents_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");

ALTER TABLE ONLY "public"."bike_rental_consents"
    ADD CONSTRAINT "bike_rental_consents_profile_id_fkey" FOREIGN KEY ("profile_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;

-- Supports the short-window (5 min) duplicate-submit lookup in
-- submitMemberBikeRentalRequest. Plain, not unique: a legitimate re-submit
-- after the window must succeed.
CREATE INDEX "idx_bike_rental_consents_org_profile_created" ON "public"."bike_rental_consents" USING "btree" ("org_id", "profile_id", "created_at");

ALTER TABLE "public"."bike_rental_consents" ENABLE ROW LEVEL SECURITY;

-- Read-only policy: a member sees their own consent rows, an admin sees the
-- whole camp's. There is no write policy -- this table is only ever written
-- via dbAdmin, after a successful vendor call (ADR-091).
--
-- `org_id = current_org_id()` plus a plain `profiles` subquery is a deny-all in
-- practice: ordinary Supabase session JWTs carry no `org_id` claim (that claim
-- is only enriched for OAuth/MCP tokens), and RLS applies INSIDE a policy's own
-- subqueries too, so a plain `profiles` lookup is filtered by `profiles_select`
-- -- itself claim-keyed -- before it can return anything (see PLA-977/978,
-- ADR-061). Use the SECURITY DEFINER helpers instead: they derive solely from
-- the caller's own `sub` claim and are unaffected by RLS on `profiles`.
CREATE POLICY "bike_rental_consents_select_own_or_admin" ON "public"."bike_rental_consents" AS PERMISSIVE FOR SELECT TO "authenticated"
  USING (
    public.current_is_org_admin(org_id)
    OR profile_id = ANY (public.current_profile_ids_in_org(org_id))
  );

-- Browser roles are SELECT-only; dbAdmin writes via service_role (Copilot #1974).
-- Default privileges grant ALL on new public tables to anon/authenticated, so
-- revoke first, then grant SELECT only.
REVOKE ALL ON TABLE "public"."bike_rental_consents" FROM "anon";
REVOKE ALL ON TABLE "public"."bike_rental_consents" FROM "authenticated";
GRANT SELECT ON TABLE "public"."bike_rental_consents" TO "anon";
GRANT SELECT ON TABLE "public"."bike_rental_consents" TO "authenticated";
GRANT ALL ON TABLE "public"."bike_rental_consents" TO "service_role";
