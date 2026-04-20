


SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;


CREATE EXTENSION IF NOT EXISTS "pg_cron" WITH SCHEMA "pg_catalog";






COMMENT ON SCHEMA "public" IS 'standard public schema';



CREATE EXTENSION IF NOT EXISTS "pg_net" WITH SCHEMA "public";






CREATE EXTENSION IF NOT EXISTS "pg_graphql" WITH SCHEMA "graphql";






CREATE EXTENSION IF NOT EXISTS "pg_stat_statements" WITH SCHEMA "extensions";






CREATE EXTENSION IF NOT EXISTS "pgcrypto" WITH SCHEMA "extensions";






CREATE EXTENSION IF NOT EXISTS "pgmq";






CREATE EXTENSION IF NOT EXISTS "supabase_vault" WITH SCHEMA "vault";






CREATE EXTENSION IF NOT EXISTS "uuid-ossp" WITH SCHEMA "extensions";






CREATE EXTENSION IF NOT EXISTS "wrappers" WITH SCHEMA "extensions";






CREATE TYPE "public"."app_role" AS ENUM (
    'applicant',
    'member',
    'admin',
    'super_admin'
);


ALTER TYPE "public"."app_role" OWNER TO "postgres";


CREATE TYPE "public"."bike_ownership" AS ENUM (
    'camp_owned',
    'member_stored'
);


ALTER TYPE "public"."bike_ownership" OWNER TO "postgres";


CREATE TYPE "public"."budget_category" AS ENUM (
    'infrastructure',
    'kitchen',
    'entertainment',
    'sanitation',
    'power',
    'water',
    'supplies',
    'transportation',
    'contingency',
    'other'
);


ALTER TYPE "public"."budget_category" OWNER TO "postgres";


CREATE TYPE "public"."dues_type" AS ENUM (
    'base_dues',
    'rv_30amp',
    'rv_50amp',
    'donation',
    'other',
    'standard_dues',
    'supporter_dues',
    'patron_dues',
    'tier_dues'
);


ALTER TYPE "public"."dues_type" OWNER TO "postgres";


CREATE TYPE "public"."inventory_category" AS ENUM (
    'infrastructure',
    'kitchen',
    'power',
    'water',
    'swag',
    'tools',
    'safety',
    'decor',
    'other'
);


ALTER TYPE "public"."inventory_category" OWNER TO "postgres";


CREATE TYPE "public"."inventory_condition" AS ENUM (
    'functional',
    'needs_repair',
    'inaccurate',
    'broken'
);


ALTER TYPE "public"."inventory_condition" OWNER TO "postgres";


CREATE TYPE "public"."inventory_location" AS ENUM (
    'container_b1',
    'container_b2',
    'container_b3',
    'chilly',
    'storage_unit',
    'personal',
    'onsite',
    'offsite',
    'unknown'
);


ALTER TYPE "public"."inventory_location" OWNER TO "postgres";


CREATE TYPE "public"."inventory_usage_category" AS ENUM (
    'general',
    'external_gifts',
    'medical',
    'restricted',
    'consumable'
);


ALTER TYPE "public"."inventory_usage_category" OWNER TO "postgres";


CREATE TYPE "public"."payment_status" AS ENUM (
    'pending',
    'paid',
    'overdue',
    'cancelled'
);


ALTER TYPE "public"."payment_status" OWNER TO "postgres";


CREATE TYPE "public"."scholarship_status" AS ENUM (
    'assigned',
    'used',
    'expired'
);


ALTER TYPE "public"."scholarship_status" OWNER TO "postgres";


CREATE TYPE "public"."task_phase" AS ENUM (
    'pre_event',
    'build_week',
    'burn_week',
    'strike'
);


ALTER TYPE "public"."task_phase" OWNER TO "postgres";


CREATE TYPE "public"."task_priority" AS ENUM (
    'low',
    'medium',
    'high',
    'urgent'
);


ALTER TYPE "public"."task_priority" OWNER TO "postgres";


CREATE TYPE "public"."task_status" AS ENUM (
    'not_started',
    'in_progress',
    'completed',
    'blocked',
    'cancelled'
);


ALTER TYPE "public"."task_status" OWNER TO "postgres";


CREATE TYPE "public"."task_team" AS ENUM (
    'infrastructure',
    'kitchen',
    'power',
    'water',
    'entertainment',
    'logistics',
    'placement',
    'general',
    'lounge'
);


ALTER TYPE "public"."task_team" OWNER TO "postgres";


CREATE TYPE "public"."ticket_status" AS ENUM (
    'have_ticket',
    'need_ticket',
    'step_enrolled',
    'low_income_approved'
);


ALTER TYPE "public"."ticket_status" OWNER TO "postgres";


CREATE TYPE "public"."transport_mode" AS ENUM (
    'personal_vehicle',
    'rv',
    'burner_bus',
    'rideshare',
    'other',
    'burner_air',
    'private_plane'
);


ALTER TYPE "public"."transport_mode" OWNER TO "postgres";


CREATE TYPE "public"."vendor_service_type" AS ENUM (
    'power',
    'water',
    'sanitation',
    'waste',
    'rental',
    'food',
    'supplies',
    'entertainment',
    'other'
);


ALTER TYPE "public"."vendor_service_type" OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."cron_application_audit"() RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  desync_count integer;
BEGIN
  SELECT count(*) INTO desync_count
  FROM applications a
  WHERE a.status = 'interview_scheduled'
    AND NOT EXISTS (
      SELECT 1 FROM interview_bookings ib
      WHERE ib.application_id = a.id
        AND ib.status = 'confirmed'
        AND ib.ends_at > now()
    );

  IF desync_count > 0 THEN
    RAISE WARNING 'cron:application-audit: % desync''d applications (interview_scheduled with no future booking)', desync_count;
  END IF;

  RAISE LOG 'cron:application-audit: completed (% desync''d)', desync_count;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'cron:application-audit FAILED: % (SQLSTATE: %)', SQLERRM, SQLSTATE;
  RAISE;
END;
$$;


ALTER FUNCTION "public"."cron_application_audit"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."cron_draft_cleanup"() RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  deleted_count integer;
  deleted_ids uuid[];
  deleted_user_ids uuid[];
BEGIN
  WITH deleted AS (
    DELETE FROM applications
    WHERE status = 'draft'
      AND updated_at < now() - interval '30 days'
    RETURNING id, user_id
  )
  SELECT count(*), array_agg(id), array_agg(user_id)
  INTO deleted_count, deleted_ids, deleted_user_ids
  FROM deleted;

  RAISE LOG 'cron:draft-cleanup: completed (% stale drafts deleted)', deleted_count;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'cron:draft-cleanup FAILED: % (SQLSTATE: %)', SQLERRM, SQLSTATE;
  RAISE;
END;
$$;


ALTER FUNCTION "public"."cron_draft_cleanup"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."cron_stale_bookings"() RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  expired_count integer;
  reverted_count integer;
BEGIN
  -- Expire confirmed bookings past their end time
  WITH expired AS (
    UPDATE interview_bookings
    SET status = 'expired'
    WHERE status = 'confirmed' AND ends_at < now()
    RETURNING application_id
  ),
  -- Revert applications from interview_scheduled to invite_sent
  reverted AS (
    UPDATE applications
    SET status = 'invite_sent'
    WHERE id IN (SELECT application_id FROM expired)
      AND status = 'interview_scheduled'
    RETURNING id
  )
  SELECT
    (SELECT count(*) FROM expired),
    (SELECT count(*) FROM reverted)
  INTO expired_count, reverted_count;

  RAISE LOG 'cron:stale-bookings: completed (% expired, % reverted)', expired_count, reverted_count;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'cron:stale-bookings FAILED: % (SQLSTATE: %)', SQLERRM, SQLSTATE;
  RAISE;
END;
$$;


ALTER FUNCTION "public"."cron_stale_bookings"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."cron_webhook_alerts"() RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  failure_count integer;
BEGIN
  SELECT count(*) INTO failure_count
  FROM webhook_logs
  WHERE processing_status = 'failed'
    AND created_at >= now() - interval '6 hours';

  IF failure_count > 0 THEN
    RAISE WARNING 'cron:webhook-alerts: % webhook failures in last 6h', failure_count;
  END IF;

  RAISE LOG 'cron:webhook-alerts: completed (% failures in last 6h)', failure_count;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'cron:webhook-alerts FAILED: % (SQLSTATE: %)', SQLERRM, SQLSTATE;
  RAISE;
END;
$$;


ALTER FUNCTION "public"."cron_webhook_alerts"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."get_auth_metadata"("user_ids" "uuid"[]) RETURNS TABLE("user_id" "uuid", "provider" "text", "last_sign_in_at" timestamp with time zone)
    LANGUAGE "sql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  SELECT
    u.id                                          AS user_id,
    COALESCE(i.provider, 'unknown')               AS provider,
    u.last_sign_in_at
  FROM auth.users u
  LEFT JOIN LATERAL (
    SELECT provider
    FROM auth.identities
    WHERE user_id = u.id
    ORDER BY created_at
    LIMIT 1
  ) i ON true
  WHERE u.id = ANY(user_ids);
$$;


ALTER FUNCTION "public"."get_auth_metadata"("user_ids" "uuid"[]) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."pgmq_delete"("queue_name" "text", "msg_id" bigint) RETURNS boolean
    LANGUAGE "sql" SECURITY DEFINER
    SET "search_path" TO 'pgmq', 'public'
    AS $$
  SELECT pgmq.delete(queue_name, msg_id);
$$;


ALTER FUNCTION "public"."pgmq_delete"("queue_name" "text", "msg_id" bigint) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."pgmq_metrics"("queue_name" "text") RETURNS TABLE("queue_name" "text", "queue_length" bigint, "newest_msg_age_sec" integer, "oldest_msg_age_sec" integer, "total_messages" bigint, "scrape_time" timestamp with time zone, "queue_visible_length" bigint)
    LANGUAGE "sql" SECURITY DEFINER
    SET "search_path" TO 'pgmq', 'public'
    AS $$
  SELECT * FROM pgmq.metrics(queue_name);
$$;


ALTER FUNCTION "public"."pgmq_metrics"("queue_name" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."pgmq_metrics_all"() RETURNS TABLE("queue_name" "text", "queue_length" bigint, "newest_msg_age_sec" integer, "oldest_msg_age_sec" integer, "total_messages" bigint, "scrape_time" timestamp with time zone, "queue_visible_length" bigint)
    LANGUAGE "sql" SECURITY DEFINER
    SET "search_path" TO 'pgmq', 'public'
    AS $$
  SELECT * FROM pgmq.metrics_all();
$$;


ALTER FUNCTION "public"."pgmq_metrics_all"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."pgmq_read"("queue_name" "text", "vt" integer, "qty" integer) RETURNS SETOF "pgmq"."message_record"
    LANGUAGE "sql" SECURITY DEFINER
    SET "search_path" TO 'pgmq', 'public'
    AS $$
  SELECT * FROM pgmq.read(queue_name, vt, qty);
$$;


ALTER FUNCTION "public"."pgmq_read"("queue_name" "text", "vt" integer, "qty" integer) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."pgmq_send"("queue_name" "text", "message" "jsonb") RETURNS SETOF bigint
    LANGUAGE "sql" SECURITY DEFINER
    SET "search_path" TO 'pgmq', 'public'
    AS $$
  SELECT pgmq.send(queue_name, message);
$$;


ALTER FUNCTION "public"."pgmq_send"("queue_name" "text", "message" "jsonb") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."process_analytics_queue"() RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'pgmq', 'public'
    AS $$
DECLARE
  msg RECORD;
BEGIN
  FOR msg IN SELECT * FROM pgmq.read('playaos_analytics_queue', 30, 10)
  LOOP
    BEGIN
      -- Analytics processing is best-effort. Delete on read.
      -- Full pg_net.http_post integration will be wired when
      -- PostHog/Segment endpoints are configured.
      PERFORM pgmq.delete('playaos_analytics_queue', msg.msg_id);
    EXCEPTION WHEN OTHERS THEN
      DECLARE
        payload jsonb := msg.message;
        retry_count integer := COALESCE(msg.read_ct, 0);
      BEGIN
        IF retry_count >= 3 THEN
          BEGIN
            PERFORM pgmq.send('playaos_analytics_dlq',
              payload || jsonb_build_object('retryCount', retry_count, 'error', SQLERRM));
            PERFORM pgmq.delete('playaos_analytics_queue', msg.msg_id);
          EXCEPTION WHEN OTHERS THEN
            RAISE WARNING 'process_analytics_queue: DLQ send failed for msg_id %, error: %', msg.msg_id, SQLERRM;
          END;
        END IF;
      END;
    END;
  END LOOP;
END;
$$;


ALTER FUNCTION "public"."process_analytics_queue"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."transfer_auth_identities"("source_user_id" "uuid", "target_user_id" "uuid") RETURNS pg_catalog.int4
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
DECLARE
  transferred_count pg_catalog.int4;
BEGIN
  IF source_user_id = target_user_id THEN
    RETURN 0;
  END IF;
  -- Skip identities where the target already has the same provider (avoids unique constraint violation)
  UPDATE auth.identities
  SET user_id = target_user_id
  WHERE user_id = source_user_id
    AND NOT EXISTS (
      SELECT 1 FROM auth.identities e
      WHERE e.user_id = target_user_id AND e.provider = auth.identities.provider
    );
  GET DIAGNOSTICS transferred_count = ROW_COUNT;
  RETURN transferred_count;
END;
$$;


ALTER FUNCTION "public"."transfer_auth_identities"("source_user_id" "uuid", "target_user_id" "uuid") OWNER TO "postgres";

SET default_tablespace = '';

SET default_table_access_method = "heap";


CREATE TABLE IF NOT EXISTS "public"."account_merge_logs" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "primary_profile_id" "uuid" NOT NULL,
    "merged_profile_email" "text" NOT NULL,
    "merged_auth_provider" "text",
    "merged_by" "uuid",
    "merged_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "details" "jsonb"
);


ALTER TABLE "public"."account_merge_logs" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."admin_google_tokens" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "user_id" "uuid" NOT NULL,
    "access_token" "text" NOT NULL,
    "refresh_token" "text" NOT NULL,
    "token_expires_at" timestamp with time zone NOT NULL,
    "granted_scopes" "text"[] DEFAULT '{""}'::"text"[] NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "org_id" "uuid" NOT NULL
);


ALTER TABLE "public"."admin_google_tokens" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."admin_team_members" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "team_id" "uuid" NOT NULL,
    "user_id" "uuid" NOT NULL,
    "role" "text" DEFAULT 'member'::"text",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "org_id" "uuid" NOT NULL,
    CONSTRAINT "admin_team_members_role_check" CHECK (("role" = ANY (ARRAY['lead'::"text", 'member'::"text"])))
);


ALTER TABLE "public"."admin_team_members" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."admin_teams" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "name" "text" NOT NULL,
    "year" integer NOT NULL,
    "description" "text",
    "responsibilities" "text",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "org_id" "uuid" NOT NULL
);


ALTER TABLE "public"."admin_teams" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."application_audit_logs" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "application_id" "uuid" NOT NULL,
    "actor_user_id" "uuid",
    "action" "text" NOT NULL,
    "details" "jsonb" DEFAULT '{}'::"jsonb",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "org_id" "uuid" NOT NULL,
    CONSTRAINT "application_audit_logs_action_check" CHECK (("action" = ANY (ARRAY['status_changed'::"text", 'note_added'::"text", 'message_sent'::"text", 'message_received'::"text", 'approved'::"text", 'rejected'::"text", 'interview_invite_sent'::"text"])))
);


ALTER TABLE "public"."application_audit_logs" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."application_messages" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "application_id" "uuid" NOT NULL,
    "direction" "text" NOT NULL,
    "from_email" "text" NOT NULL,
    "to_email" "text" NOT NULL,
    "subject" "text" NOT NULL,
    "body" "text" NOT NULL,
    "resend_id" "text",
    "sender_user_id" "uuid",
    "sent_at" timestamp with time zone DEFAULT "now"(),
    "created_at" timestamp with time zone DEFAULT "now"(),
    "org_id" "uuid" NOT NULL,
    CONSTRAINT "application_messages_direction_check" CHECK (("direction" = ANY (ARRAY['inbound'::"text", 'outbound'::"text"])))
);


ALTER TABLE "public"."application_messages" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."applications" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "year" integer NOT NULL,
    "why_join" "text",
    "burning_man_experience" "text",
    "status" "text" DEFAULT 'pending'::"text",
    "submitted_at" timestamp with time zone DEFAULT "now"(),
    "reviewed_at" timestamp with time zone,
    "interview_scheduled_at" timestamp with time zone,
    "interviewer_notes" "jsonb" DEFAULT '[]'::"jsonb",
    "decision" "text",
    "decision_made_at" timestamp with time zone,
    "rejection_reason" "text",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    "how_heard" "text",
    "burning_man_before" boolean,
    "shelter_type" "text",
    "shelter_mates" "text",
    "ticket_status" "text",
    "build_availability" "text",
    "post_burn_availability" "text",
    "agrees_to_principles" boolean DEFAULT false,
    "draft_step" integer,
    "build_available" boolean,
    "strike_available" boolean,
    "build_skills" "text",
    "build_arrival" "text",
    "strike_departure" "text",
    "strike_help" "text",
    "user_id" "uuid" NOT NULL,
    "referred_by_user_id" "uuid",
    "reviewed_by_user_id" "uuid",
    "decision_made_by_user_id" "uuid",
    "assigned_interviewer_id" "uuid",
    "interviewed_at" timestamp with time zone,
    "interview_red_flags" "jsonb" DEFAULT '[]'::"jsonb",
    "socials" "text",
    "acknowledged_expectations" boolean DEFAULT false,
    "custom_fields" "jsonb" DEFAULT '{}'::"jsonb",
    "org_id" "uuid" NOT NULL,
    CONSTRAINT "applications_decision_check" CHECK (("decision" = ANY (ARRAY['approved'::"text", 'rejected'::"text", 'waitlisted'::"text"]))),
    CONSTRAINT "applications_status_check" CHECK (("status" = ANY (ARRAY['draft'::"text", 'pending'::"text", 'invite_sent'::"text", 'interview_scheduled'::"text", 'interviewed'::"text", 'approved'::"text", 'rejected'::"text", 'waitlisted'::"text"])))
);


ALTER TABLE "public"."applications" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."availability_overrides" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "interviewer_id" "uuid" NOT NULL,
    "override_date" "date" NOT NULL,
    "override_type" "text" NOT NULL,
    "start_time" time without time zone,
    "end_time" time without time zone,
    "reason" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    CONSTRAINT "availability_overrides_override_type_check" CHECK (("override_type" = ANY (ARRAY['block'::"text", 'available'::"text"]))),
    CONSTRAINT "override_time_order" CHECK ((("override_type" = 'block'::"text") OR (("start_time" IS NOT NULL) AND ("end_time" IS NOT NULL) AND ("start_time" < "end_time"))))
);


ALTER TABLE "public"."availability_overrides" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."bike_inventory" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "bike_id" "text" NOT NULL,
    "type_id" "uuid" NOT NULL,
    "status" "text" DEFAULT 'available'::"text" NOT NULL,
    "current_renter_id" "uuid",
    "notes" "text",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    "ownership_type" "public"."bike_ownership" DEFAULT 'camp_owned'::"public"."bike_ownership",
    "owner_id" "uuid",
    "org_id" "uuid" NOT NULL,
    CONSTRAINT "bike_inventory_status_check" CHECK (("status" = ANY (ARRAY['available'::"text", 'rented'::"text", 'maintenance'::"text", 'retired'::"text"])))
);


ALTER TABLE "public"."bike_inventory" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."bike_types" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "name" "text" NOT NULL,
    "description" "text",
    "daily_rate" numeric(10,2) DEFAULT '0'::numeric NOT NULL,
    "deposit_amount" numeric(10,2) DEFAULT 50.00 NOT NULL,
    "is_active" boolean DEFAULT true,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "org_id" "uuid" NOT NULL
);


ALTER TABLE "public"."bike_types" OWNER TO "postgres";


CREATE OR REPLACE VIEW "public"."bike_fleet_availability" AS
 SELECT "bt"."id" AS "type_id",
    "bt"."name" AS "type_name",
    "bt"."daily_rate",
    "bt"."deposit_amount",
    "count"("bi"."id") FILTER (WHERE (("bi"."status" = 'available'::"text") AND ("bi"."ownership_type" = 'camp_owned'::"public"."bike_ownership"))) AS "available_count",
    "count"("bi"."id") FILTER (WHERE ("bi"."ownership_type" = 'camp_owned'::"public"."bike_ownership")) AS "fleet_count",
    "count"("bi"."id") FILTER (WHERE ("bi"."ownership_type" = 'member_stored'::"public"."bike_ownership")) AS "member_stored_count"
   FROM ("public"."bike_types" "bt"
     LEFT JOIN "public"."bike_inventory" "bi" ON (("bi"."type_id" = "bt"."id")))
  WHERE ("bt"."is_active" = true)
  GROUP BY "bt"."id", "bt"."name", "bt"."daily_rate", "bt"."deposit_amount";


ALTER VIEW "public"."bike_fleet_availability" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."bike_rentals" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "member_id" "uuid" NOT NULL,
    "bike_id" "uuid",
    "type_id" "uuid" NOT NULL,
    "year" integer DEFAULT EXTRACT(year FROM "now"()) NOT NULL,
    "status" "text" DEFAULT 'pending_waiver'::"text" NOT NULL,
    "waiver_signed_at" timestamp with time zone,
    "waiver_document_id" "uuid",
    "payment_transaction_id" "text",
    "deposit_paid" boolean DEFAULT false,
    "deposit_amount" numeric(10,2),
    "checked_out_at" timestamp with time zone,
    "checked_out_by" "uuid",
    "returned_at" timestamp with time zone,
    "returned_to" "uuid",
    "deposit_status" "text",
    "damage_notes" "text",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    "org_id" "uuid" NOT NULL,
    CONSTRAINT "bike_rentals_deposit_status_check" CHECK (("deposit_status" = ANY (ARRAY['pending'::"text", 'refunded'::"text", 'forfeited'::"text"]))),
    CONSTRAINT "bike_rentals_status_check" CHECK (("status" = ANY (ARRAY['pending_waiver'::"text", 'pending_payment'::"text", 'reserved'::"text", 'checked_out'::"text", 'returned'::"text", 'cancelled'::"text"])))
);


ALTER TABLE "public"."bike_rentals" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."booking_links" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "slug" "text" NOT NULL,
    "title" "text" DEFAULT 'Interview'::"text" NOT NULL,
    "description" "text",
    "duration_minutes" integer DEFAULT 45 NOT NULL,
    "buffer_before_minutes" integer DEFAULT 0 NOT NULL,
    "buffer_after_minutes" integer DEFAULT 15 NOT NULL,
    "min_notice_hours" integer DEFAULT 24 NOT NULL,
    "max_days_ahead" integer DEFAULT 30 NOT NULL,
    "is_active" boolean DEFAULT true NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "org_id" "uuid" NOT NULL
);


ALTER TABLE "public"."booking_links" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."budget_items" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "category" "public"."budget_category" DEFAULT 'other'::"public"."budget_category" NOT NULL,
    "description" "text" NOT NULL,
    "estimated_amount" numeric(10,2) DEFAULT '0'::numeric NOT NULL,
    "actual_amount" numeric(10,2),
    "vendor_id" "uuid",
    "notes" "text",
    "year" integer DEFAULT EXTRACT(year FROM CURRENT_DATE) NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    "org_id" "uuid" NOT NULL
);


ALTER TABLE "public"."budget_items" OWNER TO "postgres";


CREATE OR REPLACE VIEW "public"."budget_summary" AS
 SELECT "year",
    "category",
    "org_id",
    "sum"("estimated_amount") AS "total_estimated",
    "sum"(COALESCE("actual_amount", (0)::numeric)) AS "total_actual",
    ("sum"("estimated_amount") - "sum"(COALESCE("actual_amount", (0)::numeric))) AS "variance"
   FROM "public"."budget_items"
  GROUP BY "year", "category", "org_id"
  ORDER BY "year" DESC, "category";


ALTER VIEW "public"."budget_summary" OWNER TO "postgres";


CREATE OR REPLACE VIEW "public"."budget_totals" AS
 SELECT "year",
    "org_id",
    "sum"("estimated_amount") AS "total_budget",
    "sum"(COALESCE("actual_amount", (0)::numeric)) AS "total_spent",
    ("sum"("estimated_amount") - "sum"(COALESCE("actual_amount", (0)::numeric))) AS "remaining"
   FROM "public"."budget_items"
  GROUP BY "year", "org_id"
  ORDER BY "year" DESC;


ALTER VIEW "public"."budget_totals" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."member_camp_years" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "user_id" "uuid" NOT NULL,
    "year" integer NOT NULL,
    "is_build_week" boolean,
    "is_strike" boolean,
    "arrival_date" "date",
    "arrival_time" "text",
    "build_arrival_date" "date",
    "transport_mode" "public"."transport_mode",
    "burner_bus_arrival_date" "date",
    "burner_bus_arrival_time" time without time zone,
    "burner_air_arrival_date" "date",
    "burner_air_arrival_time" time without time zone,
    "private_plane_arrival_date" "date",
    "private_plane_arrival_time" time without time zone,
    "departure_date" "date",
    "departure_time" "text",
    "departure_transport_mode" "public"."transport_mode",
    "burner_bus_departure_date" "date",
    "burner_bus_departure_time" time without time zone,
    "burner_air_departure_date" "date",
    "burner_air_departure_time" time without time zone,
    "private_plane_departure_date" "date",
    "private_plane_departure_time" time without time zone,
    "ticket_status" "public"."ticket_status",
    "ticket_confirmation_number" "text",
    "ticket_notes" "text",
    "has_will_call_ticket" boolean,
    "wants_bike_rental" boolean,
    "bike_type_preference" "text",
    "cook_or_clean_preference" "text",
    "container_service" "text",
    "container_item_count" integer,
    "container_shipping_notes" "text",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    "attendance_response" "text",
    "org_id" "uuid" NOT NULL,
    "shelter_wizard_done" boolean DEFAULT false NOT NULL,
    CONSTRAINT "member_camp_years_attendance_response_check" CHECK (("attendance_response" = ANY (ARRAY['attending'::"text", 'not_attending'::"text", 'undecided'::"text"])))
);


ALTER TABLE "public"."member_camp_years" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."profiles" (
    "id" "uuid" NOT NULL,
    "email" "text" NOT NULL,
    "phone" "text",
    "emergency_contact" "text",
    "birthday" "date",
    "profile_photo_path" "text",
    "role" "text" DEFAULT 'applicant'::"text",
    "status" "text" DEFAULT 'registered'::"text",
    "year_joined" integer,
    "referral_code" character varying(12) NOT NULL,
    "dietary_restrictions" "text"[],
    "has_epipen" boolean DEFAULT false,
    "tshirt_size" "text",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    "shift_capabilities" "text"[] DEFAULT '{""}'::"text"[],
    "admin_roles" "text"[] DEFAULT '{""}'::"text"[],
    "onesignal_subscription_id" "text",
    "emergency_contact_name" "text",
    "emergency_contact_relationship" "text",
    "emergency_contact_phone" "text",
    "admin_title" "text",
    "bio" "text",
    "is_747_alumni" boolean DEFAULT false,
    "is_developer" boolean DEFAULT false,
    "referred_by_user_id" "uuid",
    "playa_name" "text",
    "home_city" "text",
    "social_media" "jsonb",
    "show_socials_in_directory" boolean DEFAULT false,
    "email_marketing_opt_in" boolean DEFAULT false,
    "sms_opt_in" boolean DEFAULT false,
    "whatsapp_opt_in" boolean DEFAULT false,
    "marketing_opt_in_at" timestamp with time zone,
    "marketing_opt_out_at" timestamp with time zone,
    "admin_notification_prefs" "jsonb" DEFAULT '{}'::"jsonb",
    "whatsapp_joined_at" timestamp with time zone,
    "meownual_acknowledged_at" timestamp with time zone,
    "bike_rental_interest" boolean,
    "selected_dues_tier" "text",
    "other_allergies" "text",
    "team_interests" "text"[] DEFAULT '{""}'::"text"[],
    "first_name" "text" DEFAULT ''::"text" NOT NULL,
    "last_name" "text" DEFAULT ''::"text" NOT NULL,
    "name" "text" GENERATED ALWAYS AS (
CASE
    WHEN ("last_name" = ''::"text") THEN "first_name"
    ELSE (("first_name" || ' '::"text") || "last_name")
END) STORED,
    "invited_at" timestamp with time zone,
    "directory_name_display" "text" DEFAULT 'name'::"text" NOT NULL,
    "push_notification_prefs" "jsonb" DEFAULT '{"event_updates": true, "shift_reminders": true, "document_requests": true, "payment_reminders": true, "camp_announcements": true}'::"jsonb",
    "burning_man_before" boolean,
    "custom_fields" "jsonb" DEFAULT '{}'::"jsonb",
    "org_id" "uuid" NOT NULL,
    "clerk_user_id" "text",
    "onboarding_password_done" boolean DEFAULT false NOT NULL,
    CONSTRAINT "profiles_directory_name_display_check" CHECK (("directory_name_display" = ANY (ARRAY['name'::"text", 'playa_name'::"text", 'both'::"text"]))),
    CONSTRAINT "profiles_role_check" CHECK (("role" = ANY (ARRAY['applicant'::"text", 'member'::"text", 'admin'::"text", 'super_admin'::"text"]))),
    CONSTRAINT "profiles_selected_dues_tier_check" CHECK (("selected_dues_tier" = ANY (ARRAY['base'::"text", 'standard'::"text", 'supporter'::"text", 'patron'::"text"]))),
    CONSTRAINT "profiles_status_check" CHECK (("status" = ANY (ARRAY['registered'::"text", 'pending'::"text", 'invite_sent'::"text", 'interview_scheduled'::"text", 'interviewed'::"text", 'approved'::"text", 'waitlisted'::"text", 'active'::"text", 'rejected'::"text", 'inactive'::"text"])))
);


ALTER TABLE "public"."profiles" OWNER TO "postgres";


CREATE OR REPLACE VIEW "public"."build_week_headcount" AS
 SELECT "count"(DISTINCT "p"."id") AS "sap_count",
    "count"(DISTINCT
        CASE
            WHEN ("cy"."is_build_week" = true) THEN "p"."id"
            ELSE NULL::"uuid"
        END) AS "confirmed_build_week",
    "count"(DISTINCT
        CASE
            WHEN ("cy"."build_arrival_date" IS NOT NULL) THEN "p"."id"
            ELSE NULL::"uuid"
        END) AS "has_build_arrival"
   FROM ("public"."profiles" "p"
     JOIN "public"."member_camp_years" "cy" ON ((("cy"."user_id" = "p"."id") AND (("cy"."year")::numeric = EXTRACT(year FROM CURRENT_DATE)))))
  WHERE (("p"."role" = ANY (ARRAY['member'::"text", 'admin'::"text"])) AND (("cy"."is_build_week" = true) OR ("cy"."arrival_date" < '2025-08-25'::"date")));


ALTER VIEW "public"."build_week_headcount" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."tasks" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "title" "text" NOT NULL,
    "description" "text",
    "phase" "public"."task_phase" DEFAULT 'build_week'::"public"."task_phase" NOT NULL,
    "priority" "public"."task_priority" DEFAULT 'medium'::"public"."task_priority" NOT NULL,
    "status" "public"."task_status" DEFAULT 'not_started'::"public"."task_status" NOT NULL,
    "team" "public"."task_team" DEFAULT 'general'::"public"."task_team" NOT NULL,
    "estimated_duration_hours" numeric(4,1),
    "due_date" "date",
    "assignee_id" "uuid",
    "completed_at" timestamp with time zone,
    "completed_by" "uuid",
    "dependencies" "uuid"[],
    "notes" "text",
    "year" integer DEFAULT EXTRACT(year FROM CURRENT_DATE) NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    "min_people_required" integer DEFAULT 1,
    "is_safety_critical" boolean DEFAULT false,
    "needs_followup" boolean DEFAULT false NOT NULL,
    "resolution" "text",
    "sort_order" integer DEFAULT 0,
    "parent_task_id" "uuid",
    "org_id" "uuid" NOT NULL,
    CONSTRAINT "tasks_no_self_parent" CHECK ((("parent_task_id" IS NULL) OR ("parent_task_id" <> "id")))
);


ALTER TABLE "public"."tasks" OWNER TO "postgres";


CREATE OR REPLACE VIEW "public"."build_week_tasks_by_day" AS
 SELECT "t"."due_date",
    "to_char"(("t"."due_date")::timestamp with time zone, 'Day'::"text") AS "day_name",
    (("t"."due_date" - ( SELECT "min"("tasks"."due_date") AS "min"
           FROM "public"."tasks"
          WHERE (("tasks"."phase" = 'build_week'::"public"."task_phase") AND ("tasks"."year" = "t"."year") AND ("tasks"."org_id" = "t"."org_id")))) + 1) AS "build_day_number",
    "t"."id",
    "t"."title",
    "t"."description",
    "t"."team",
    "t"."priority",
    "t"."status",
    "t"."sort_order",
    "t"."assignee_id",
    "t"."min_people_required",
    "t"."is_safety_critical",
    "t"."needs_followup",
    "t"."notes",
    "t"."org_id",
    "p"."name" AS "assignee_name"
   FROM ("public"."tasks" "t"
     LEFT JOIN "public"."profiles" "p" ON (("p"."id" = "t"."assignee_id")))
  WHERE (("t"."phase" = ANY (ARRAY['pre_event'::"public"."task_phase", 'build_week'::"public"."task_phase"])) AND (("t"."year")::numeric = EXTRACT(year FROM CURRENT_DATE)))
  ORDER BY "t"."due_date", "t"."sort_order", "t"."priority" DESC;


ALTER VIEW "public"."build_week_tasks_by_day" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."camp_settings" (
    "key" "text" NOT NULL,
    "value" "text" NOT NULL,
    "description" "text",
    "updated_at" timestamp with time zone DEFAULT "now"(),
    "updated_by" "uuid",
    "org_id" "uuid" NOT NULL
);


ALTER TABLE "public"."camp_settings" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."camp_years" (
    "year" integer NOT NULL,
    "status" "text" DEFAULT 'planning'::"text" NOT NULL,
    "started_at" timestamp with time zone,
    "finalized_at" timestamp with time zone,
    "rolled_from_year" integer,
    "lessons_learned" "text",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "org_id" "uuid" NOT NULL,
    CONSTRAINT "camp_years_status_check" CHECK (("status" = ANY (ARRAY['planning'::"text", 'active'::"text", 'finalized'::"text"])))
);


ALTER TABLE "public"."camp_years" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."checkin_log" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "user_id" "uuid" NOT NULL,
    "checked_in_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "checked_out_at" timestamp with time zone,
    "type" "text",
    "notes" "text",
    "org_id" "uuid" NOT NULL,
    CONSTRAINT "checkin_log_type_check" CHECK (("type" = ANY (ARRAY['placement'::"text", 'donation'::"text", 'lnt'::"text", 'general'::"text"])))
);


ALTER TABLE "public"."checkin_log" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."checklist_categories" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "name" "text" NOT NULL,
    "sort_order" integer DEFAULT 0,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "org_id" "uuid" NOT NULL
);


ALTER TABLE "public"."checklist_categories" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."checklist_items" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "category_id" "uuid" NOT NULL,
    "name" "text" NOT NULL,
    "notes" "text",
    "priority" "text" DEFAULT 'nice'::"text",
    "first_timer_only" boolean DEFAULT false,
    "sort_order" integer DEFAULT 0,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "org_id" "uuid" NOT NULL,
    CONSTRAINT "checklist_items_priority_check" CHECK (("priority" = ANY (ARRAY['must'::"text", 'nice'::"text", 'optional'::"text", 'na'::"text"])))
);


ALTER TABLE "public"."checklist_items" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."inventory_items" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "name" "text" NOT NULL,
    "description" "text",
    "category" "public"."inventory_category" DEFAULT 'other'::"public"."inventory_category" NOT NULL,
    "quantity_on_hand" integer DEFAULT 0 NOT NULL,
    "quantity_needed" integer DEFAULT 0,
    "location" "public"."inventory_location" DEFAULT 'unknown'::"public"."inventory_location" NOT NULL,
    "unit_cost" numeric(10,2),
    "purchase_url" "text",
    "notes" "text",
    "year" integer DEFAULT EXTRACT(year FROM CURRENT_DATE),
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    "condition_status" "public"."inventory_condition" DEFAULT 'functional'::"public"."inventory_condition",
    "packing_priority" integer DEFAULT 50,
    "load_last" boolean DEFAULT false,
    "usage_category" "public"."inventory_usage_category" DEFAULT 'general'::"public"."inventory_usage_category",
    "audited_by" "uuid",
    "org_id" "uuid" NOT NULL
);


ALTER TABLE "public"."inventory_items" OWNER TO "postgres";


CREATE OR REPLACE VIEW "public"."container_manifest" AS
 SELECT "id",
    "name",
    "location",
    "quantity_on_hand",
    "condition_status",
    "packing_priority",
    "load_last",
    "usage_category",
        CASE
            WHEN ("load_last" = true) THEN 'LOAD LAST - Keep Accessible'::"text"
            WHEN ("packing_priority" < 25) THEN 'Load First'::"text"
            WHEN ("packing_priority" < 75) THEN 'Normal'::"text"
            ELSE 'Load Near End'::"text"
        END AS "load_instruction"
   FROM "public"."inventory_items"
  WHERE ((("year")::numeric = EXTRACT(year FROM CURRENT_DATE)) AND ("location" <> 'unknown'::"public"."inventory_location"))
  ORDER BY "location", "packing_priority", "name";


ALTER VIEW "public"."container_manifest" OWNER TO "postgres";


CREATE OR REPLACE VIEW "public"."daily_headcount" AS
 SELECT "d"."date_value",
    "count"(DISTINCT "p"."id") AS "total_present",
    "count"(DISTINCT
        CASE
            WHEN ('vegan'::"text" = ANY ("p"."dietary_restrictions")) THEN "p"."id"
            ELSE NULL::"uuid"
        END) AS "vegans",
    "count"(DISTINCT
        CASE
            WHEN ('vegetarian'::"text" = ANY ("p"."dietary_restrictions")) THEN "p"."id"
            ELSE NULL::"uuid"
        END) AS "vegetarians",
    "count"(DISTINCT
        CASE
            WHEN ('gluten-free'::"text" = ANY ("p"."dietary_restrictions")) THEN "p"."id"
            ELSE NULL::"uuid"
        END) AS "gluten_free",
    "count"(DISTINCT
        CASE
            WHEN ('dairy-free'::"text" = ANY ("p"."dietary_restrictions")) THEN "p"."id"
            ELSE NULL::"uuid"
        END) AS "dairy_free",
    "count"(DISTINCT
        CASE
            WHEN ('nut-allergy'::"text" = ANY ("p"."dietary_restrictions")) THEN "p"."id"
            ELSE NULL::"uuid"
        END) AS "nut_allergies"
   FROM ((( SELECT ("generate_series"(('2025-08-20'::"date")::timestamp with time zone, ('2025-09-08'::"date")::timestamp with time zone, '1 day'::interval))::"date" AS "date_value") "d"
     CROSS JOIN "public"."profiles" "p")
     JOIN "public"."member_camp_years" "cy" ON ((("cy"."user_id" = "p"."id") AND (("cy"."year")::numeric = EXTRACT(year FROM CURRENT_DATE)))))
  WHERE (("p"."role" = ANY (ARRAY['member'::"text", 'admin'::"text"])) AND (("cy"."arrival_date" IS NULL) OR ("cy"."arrival_date" <= "d"."date_value")) AND (("cy"."departure_date" IS NULL) OR ("cy"."departure_date" >= "d"."date_value")))
  GROUP BY "d"."date_value"
  ORDER BY "d"."date_value";


ALTER VIEW "public"."daily_headcount" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."device_tokens" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "user_id" "uuid" NOT NULL,
    "token" "text" NOT NULL,
    "platform" "text" DEFAULT 'ios'::"text" NOT NULL,
    "environment" "text" DEFAULT 'production'::"text" NOT NULL,
    "is_active" boolean DEFAULT true NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "org_id" "uuid" NOT NULL
);


ALTER TABLE "public"."device_tokens" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."discount_codes" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "code" "text" NOT NULL,
    "description" "text",
    "discount_type" "text" NOT NULL,
    "discount_value" numeric(10,2) NOT NULL,
    "applies_to" "text"[],
    "max_uses" integer,
    "current_uses" integer DEFAULT 0,
    "valid_from" timestamp with time zone,
    "valid_until" timestamp with time zone,
    "year" integer NOT NULL,
    "is_active" boolean DEFAULT true,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    "org_id" "uuid" NOT NULL,
    CONSTRAINT "discount_codes_discount_type_check" CHECK (("discount_type" = ANY (ARRAY['fixed'::"text", 'percent'::"text", 'set_price'::"text"])))
);


ALTER TABLE "public"."discount_codes" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."discounts_applied" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "user_id" "uuid" NOT NULL,
    "year" integer NOT NULL,
    "discount_code_id" "uuid" NOT NULL,
    "applied_at" timestamp with time zone DEFAULT "now"(),
    "applied_by" "uuid",
    "org_id" "uuid" NOT NULL
);


ALTER TABLE "public"."discounts_applied" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."dismissed_duplicates" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "profile_id_a" "uuid" NOT NULL,
    "profile_id_b" "uuid" NOT NULL,
    "dismissed_by" "uuid",
    "dismissed_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."dismissed_duplicates" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."document_reminders" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "document_id" "uuid" NOT NULL,
    "reminder_type" "text" NOT NULL,
    "sent_at" timestamp with time zone DEFAULT "now"(),
    "opened_at" timestamp with time zone,
    "user_id" "uuid" NOT NULL,
    "org_id" "uuid" NOT NULL,
    CONSTRAINT "document_reminders_reminder_type_check" CHECK (("reminder_type" = ANY (ARRAY['initial'::"text", '7day'::"text", '3day'::"text", '1day'::"text", 'overdue'::"text"])))
);


ALTER TABLE "public"."document_reminders" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."document_signatures" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "document_id" "uuid" NOT NULL,
    "signed_at" timestamp with time zone DEFAULT "now"(),
    "ip_address" "text",
    "user_id" "uuid" NOT NULL,
    "signed_pdf_path" "text",
    "documenso_document_id" "text",
    "org_id" "uuid" NOT NULL,
    "signature_image_path" "text",
    "signature_type" "text" DEFAULT 'checkbox'::"text" NOT NULL,
    "signer_name" "text",
    CONSTRAINT "document_signatures_signature_type_check" CHECK (("signature_type" = ANY (ARRAY['checkbox'::"text", 'drawn'::"text", 'typed'::"text"])))
);


ALTER TABLE "public"."document_signatures" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."documents" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "name" "text" NOT NULL,
    "description" "text",
    "file_path" "text",
    "document_type" "text" NOT NULL,
    "deadline" "date",
    "year" integer NOT NULL,
    "is_active" boolean DEFAULT true,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    "documenso_template_id" "text",
    "requires_esignature" boolean DEFAULT false,
    "org_id" "uuid" NOT NULL,
    "content" "jsonb",
    "source" "text" DEFAULT 'uploaded'::"text" NOT NULL,
    "version" integer DEFAULT 1 NOT NULL,
    CONSTRAINT "documents_document_type_check" CHECK (("document_type" = ANY (ARRAY['required'::"text", 'resource'::"text", 'waiver'::"text", 'culture_contract'::"text"]))),
    CONSTRAINT "documents_source_check" CHECK (("source" = ANY (ARRAY['uploaded'::"text", 'generated'::"text"])))
);


ALTER TABLE "public"."documents" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."dues_payments" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "payment_id" "uuid" NOT NULL,
    "user_id" "uuid",
    "description" "text" NOT NULL,
    "item_type" "text",
    "price" numeric(10,2) NOT NULL,
    "discount" numeric(10,2) DEFAULT '0'::numeric,
    "total" numeric(10,2) NOT NULL,
    "quantity" integer DEFAULT 1,
    "category" "text",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "givebutter_ticket_id" "text",
    "dues_type" "public"."dues_type",
    "fee_tier_id" "uuid",
    "year" integer DEFAULT EXTRACT(year FROM CURRENT_DATE),
    "paid_by_user_id" "uuid",
    "refunded" boolean DEFAULT false,
    "org_id" "uuid" NOT NULL,
    CONSTRAINT "payment_line_items_category_check" CHECK (("category" = ANY (ARRAY['base_dues'::"text", 'rv_dues'::"text", 'donation'::"text", 'other'::"text"])))
);


ALTER TABLE "public"."dues_payments" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."fee_tiers" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "name" "text" NOT NULL,
    "display_name" "text" NOT NULL,
    "amount" numeric(10,2) NOT NULL,
    "year" integer NOT NULL,
    "is_active" boolean DEFAULT true,
    "guideline" "text",
    "description" "text",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    "org_id" "uuid" NOT NULL
);


ALTER TABLE "public"."fee_tiers" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."payments" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "givebutter_transaction_id" "text",
    "amount" numeric(10,2) NOT NULL,
    "payment_method" "text",
    "payment_status" "text" DEFAULT 'pending'::"text",
    "payment_date" timestamp with time zone,
    "raw_webhook_data" "jsonb",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "user_id" "uuid",
    "refunded_at" timestamp with time zone,
    "org_id" "uuid" NOT NULL,
    CONSTRAINT "payments_payment_status_check" CHECK (("payment_status" = ANY (ARRAY['pending'::"text", 'succeeded'::"text", 'failed'::"text", 'refunded'::"text"])))
);


ALTER TABLE "public"."payments" OWNER TO "postgres";


CREATE OR REPLACE VIEW "public"."dues_summary" AS
 SELECT "ft"."year",
        CASE "ft"."name"
            WHEN 'base'::"text" THEN 'base_dues'::"text"
            WHEN 'standard'::"text" THEN 'standard_dues'::"text"
            WHEN 'supporter'::"text" THEN 'supporter_dues'::"text"
            WHEN 'patron'::"text" THEN 'patron_dues'::"text"
            ELSE "ft"."name"
        END AS "dues_type",
    "ft"."display_name",
    "ft"."amount" AS "tier_price",
    "ft"."org_id",
    "count"(DISTINCT "dp"."user_id") AS "member_count",
    COALESCE("sum"("dp"."total"), (0)::numeric) AS "total_collected",
    "count"("dp"."id") AS "payment_count"
   FROM (("public"."fee_tiers" "ft"
     LEFT JOIN "public"."dues_payments" "dp" ON (((("dp"."dues_type")::"text" =
        CASE "ft"."name"
            WHEN 'base'::"text" THEN 'base_dues'::"text"
            WHEN 'standard'::"text" THEN 'standard_dues'::"text"
            WHEN 'supporter'::"text" THEN 'supporter_dues'::"text"
            WHEN 'patron'::"text" THEN 'patron_dues'::"text"
            ELSE "ft"."name"
        END) AND ("dp"."year" = "ft"."year"))))
     LEFT JOIN "public"."payments" "pay" ON ((("pay"."id" = "dp"."payment_id") AND ("pay"."payment_status" = 'succeeded'::"text"))))
  WHERE ("ft"."is_active" = true)
  GROUP BY "ft"."year", "ft"."name", "ft"."display_name", "ft"."amount", "ft"."org_id"
UNION ALL
 SELECT "dp"."year",
    ("dp"."dues_type")::"text" AS "dues_type",
    'Donations'::"text" AS "display_name",
    NULL::numeric AS "tier_price",
    "dp"."org_id",
    "count"(DISTINCT "dp"."user_id") AS "member_count",
    COALESCE("sum"("dp"."total"), (0)::numeric) AS "total_collected",
    "count"("dp"."id") AS "payment_count"
   FROM ("public"."dues_payments" "dp"
     JOIN "public"."payments" "pay" ON ((("pay"."id" = "dp"."payment_id") AND ("pay"."payment_status" = 'succeeded'::"text"))))
  WHERE ("dp"."dues_type" = 'donation'::"public"."dues_type")
  GROUP BY "dp"."year", "dp"."dues_type", "dp"."org_id"
UNION ALL
 SELECT "dp"."year",
    ("dp"."dues_type")::"text" AS "dues_type",
    'Other'::"text" AS "display_name",
    NULL::numeric AS "tier_price",
    "dp"."org_id",
    "count"(DISTINCT "dp"."user_id") AS "member_count",
    COALESCE("sum"("dp"."total"), (0)::numeric) AS "total_collected",
    "count"("dp"."id") AS "payment_count"
   FROM ("public"."dues_payments" "dp"
     JOIN "public"."payments" "pay" ON ((("pay"."id" = "dp"."payment_id") AND ("pay"."payment_status" = 'succeeded'::"text"))))
  WHERE ("dp"."dues_type" = 'other'::"public"."dues_type")
  GROUP BY "dp"."year", "dp"."dues_type", "dp"."org_id"
  ORDER BY 1 DESC, 2;


ALTER VIEW "public"."dues_summary" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."email_broadcast_recipients" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "broadcast_id" "uuid" NOT NULL,
    "user_id" "uuid" NOT NULL,
    "email" "text" NOT NULL,
    "sent_at" timestamp with time zone DEFAULT "now"(),
    "delivered_at" timestamp with time zone,
    "opened_at" timestamp with time zone,
    "clicked_at" timestamp with time zone,
    "bounced_at" timestamp with time zone,
    "error" "text",
    "org_id" "uuid" NOT NULL
);


ALTER TABLE "public"."email_broadcast_recipients" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."email_broadcasts" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "subject" "text" NOT NULL,
    "body" "text" NOT NULL,
    "filter_criteria" "jsonb",
    "sent_by" "uuid",
    "sent_at" timestamp with time zone,
    "recipient_count" integer,
    "year" integer NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "body_html" "text",
    "filters" "jsonb" DEFAULT '{}'::"jsonb",
    "org_id" "uuid" NOT NULL
);


ALTER TABLE "public"."email_broadcasts" OWNER TO "postgres";


CREATE OR REPLACE VIEW "public"."email_broadcast_stats" AS
 SELECT "eb"."id",
    "eb"."subject",
    "eb"."sent_at",
    "eb"."recipient_count",
    "count"("ebr"."id") AS "total_sent",
    "count"("ebr"."delivered_at") AS "delivered",
    "count"("ebr"."opened_at") AS "opened",
    "count"("ebr"."clicked_at") AS "clicked",
    "count"("ebr"."bounced_at") AS "bounced",
        CASE
            WHEN (COALESCE("eb"."recipient_count", 0) > 0) THEN "round"(((("count"("ebr"."opened_at"))::numeric / ("eb"."recipient_count")::numeric) * (100)::numeric), 1)
            ELSE (0)::numeric
        END AS "open_rate",
        CASE
            WHEN ("count"("ebr"."opened_at") > 0) THEN "round"(((("count"("ebr"."clicked_at"))::numeric / ("count"("ebr"."opened_at"))::numeric) * (100)::numeric), 1)
            ELSE (0)::numeric
        END AS "click_rate"
   FROM ("public"."email_broadcasts" "eb"
     LEFT JOIN "public"."email_broadcast_recipients" "ebr" ON (("ebr"."broadcast_id" = "eb"."id")))
  GROUP BY "eb"."id", "eb"."subject", "eb"."sent_at", "eb"."recipient_count"
  ORDER BY "eb"."sent_at" DESC NULLS LAST;


ALTER VIEW "public"."email_broadcast_stats" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."email_logs" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "email_type" "text" NOT NULL,
    "broadcast_id" "uuid",
    "subject" "text" NOT NULL,
    "sent_at" timestamp with time zone DEFAULT "now"(),
    "opened_at" timestamp with time zone,
    "clicked_at" timestamp with time zone,
    "user_id" "uuid",
    "org_id" "uuid" NOT NULL
);


ALTER TABLE "public"."email_logs" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."email_templates" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "template_key" "text" NOT NULL,
    "subject" "text" NOT NULL,
    "body_rich" "jsonb" NOT NULL,
    "is_active" boolean DEFAULT true,
    "updated_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"()
);


ALTER TABLE "public"."email_templates" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."fee_assignments" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "user_id" "uuid" NOT NULL,
    "year" integer NOT NULL,
    "fee_tier_id" "uuid" NOT NULL,
    "assigned_at" timestamp with time zone DEFAULT "now"(),
    "assigned_by" "uuid",
    "notes" "text",
    "fee_type" "text" DEFAULT 'base'::"text",
    "org_id" "uuid" NOT NULL,
    CONSTRAINT "fee_assignments_fee_type_check" CHECK (("fee_type" = ANY (ARRAY['base'::"text", 'addon'::"text"])))
);


ALTER TABLE "public"."fee_assignments" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."givebutter_widgets" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "category" "text" NOT NULL,
    "tier_key" "text" DEFAULT 'default'::"text" NOT NULL,
    "widget_id" "text" NOT NULL,
    "label" "text",
    "is_active" boolean DEFAULT true NOT NULL,
    "year" integer DEFAULT EXTRACT(year FROM CURRENT_DATE) NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    CONSTRAINT "givebutter_widgets_category_check" CHECK (("category" = ANY (ARRAY['dues'::"text", 'rv_addon'::"text", 'donation'::"text"]))),
    CONSTRAINT "givebutter_widgets_widget_id_check" CHECK (("widget_id" ~ '^[a-zA-Z0-9]+$'::"text"))
);


ALTER TABLE "public"."givebutter_widgets" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."important_dates" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "title" "text" NOT NULL,
    "description" "text",
    "date" "date" NOT NULL,
    "category" "text",
    "is_visible" boolean DEFAULT true,
    "year" integer NOT NULL,
    "notify_days_before" integer[],
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    "org_id" "uuid" NOT NULL,
    CONSTRAINT "important_dates_category_check" CHECK (("category" = ANY (ARRAY['dues'::"text", 'documents'::"text", 'tickets'::"text", 'event'::"text", 'other'::"text"])))
);


ALTER TABLE "public"."important_dates" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."interview_bookings" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "booking_link_id" "uuid" NOT NULL,
    "application_id" "uuid" NOT NULL,
    "interviewer_id" "uuid" NOT NULL,
    "candidate_name" "text" NOT NULL,
    "candidate_email" "text" NOT NULL,
    "starts_at" timestamp with time zone NOT NULL,
    "ends_at" timestamp with time zone NOT NULL,
    "candidate_timezone" "text" NOT NULL,
    "google_event_id" "text",
    "status" "text" DEFAULT 'confirmed'::"text" NOT NULL,
    "cancelled_at" timestamp with time zone,
    "cancelled_by" "text",
    "cancellation_reason" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    CONSTRAINT "booking_time_order" CHECK (("starts_at" < "ends_at")),
    CONSTRAINT "interview_bookings_status_check" CHECK (("status" = ANY (ARRAY['confirmed'::"text", 'cancelled'::"text", 'completed'::"text", 'no_show'::"text", 'expired'::"text"])))
);


ALTER TABLE "public"."interview_bookings" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."interviewer_availability" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "interviewer_id" "uuid" NOT NULL,
    "day_of_week" smallint NOT NULL,
    "start_time" time without time zone NOT NULL,
    "end_time" time without time zone NOT NULL,
    "timezone" "text" DEFAULT 'America/Los_Angeles'::"text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    CONSTRAINT "availability_time_order" CHECK (("start_time" < "end_time")),
    CONSTRAINT "interviewer_availability_day_of_week_check" CHECK ((("day_of_week" >= 0) AND ("day_of_week" <= 6)))
);


ALTER TABLE "public"."interviewer_availability" OWNER TO "postgres";


CREATE OR REPLACE VIEW "public"."interviewer_workload" AS
 SELECT "p"."id" AS "interviewer_id",
    "p"."name" AS "interviewer_name",
    "count"("a"."id") FILTER (WHERE ("a"."status" = ANY (ARRAY['invite_sent'::"text", 'interview_scheduled'::"text"]))) AS "pending_interviews",
    "count"("a"."id") FILTER (WHERE ("a"."status" = 'interviewed'::"text")) AS "completed_interviews",
    "count"("a"."id") AS "total_assigned",
    "max"("a"."reviewed_at") AS "last_assigned_at"
   FROM ("public"."profiles" "p"
     LEFT JOIN "public"."applications" "a" ON ((("a"."assigned_interviewer_id" = "p"."id") AND (("a"."year")::numeric = EXTRACT(year FROM CURRENT_DATE)))))
  WHERE ("p"."role" = 'admin'::"text")
  GROUP BY "p"."id", "p"."name"
  ORDER BY ("count"("a"."id") FILTER (WHERE ("a"."status" = ANY (ARRAY['invite_sent'::"text", 'interview_scheduled'::"text"])))), ("max"("a"."reviewed_at")) NULLS FIRST;


ALTER VIEW "public"."interviewer_workload" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."interviewers" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "user_id" "uuid" NOT NULL,
    "google_calendar_id" "text" DEFAULT 'primary'::"text",
    "is_active" boolean DEFAULT true NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "external_scheduling_url" "text",
    "scheduling_type" "text" DEFAULT 'google'::"text",
    "org_id" "uuid" NOT NULL,
    CONSTRAINT "interviewers_scheduling_type_check" CHECK (("scheduling_type" = ANY (ARRAY['google'::"text", 'external'::"text", 'manual'::"text"])))
);


ALTER TABLE "public"."interviewers" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."inventory_audit_logs" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "item_id" "uuid" NOT NULL,
    "quantity_on_hand" integer NOT NULL,
    "quantity_damaged" integer DEFAULT 0 NOT NULL,
    "quantity_missing" integer DEFAULT 0 NOT NULL,
    "notes" "text",
    "audited_by" "uuid",
    "audited_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "org_id" "uuid" NOT NULL
);


ALTER TABLE "public"."inventory_audit_logs" OWNER TO "postgres";


CREATE OR REPLACE VIEW "public"."inventory_by_category" AS
 SELECT "category",
    "count"(*) AS "item_count",
    "sum"("quantity_on_hand") AS "total_items",
    "sum"(
        CASE
            WHEN ("quantity_on_hand" < "quantity_needed") THEN 1
            ELSE 0
        END) AS "items_to_purchase"
   FROM "public"."inventory_items"
  GROUP BY "category"
  ORDER BY "category";


ALTER VIEW "public"."inventory_by_category" OWNER TO "postgres";


CREATE OR REPLACE VIEW "public"."inventory_by_location" AS
 SELECT "location",
    "count"(*) AS "item_count",
    "sum"("quantity_on_hand") AS "total_items",
    "sum"((("quantity_on_hand")::numeric * COALESCE("unit_cost", (0)::numeric))) AS "total_value"
   FROM "public"."inventory_items"
  GROUP BY "location"
  ORDER BY "location";


ALTER VIEW "public"."inventory_by_location" OWNER TO "postgres";


CREATE OR REPLACE VIEW "public"."inventory_shopping_list" AS
 SELECT "i"."id",
    "i"."org_id",
    "i"."name",
    "i"."category",
    "i"."quantity_on_hand",
    "i"."quantity_needed",
    GREATEST(0, ("i"."quantity_needed" - "i"."quantity_on_hand")) AS "quantity_to_buy",
    "i"."unit_cost",
    ((GREATEST(0, ("i"."quantity_needed" - "i"."quantity_on_hand")))::numeric * COALESCE("i"."unit_cost", (0)::numeric)) AS "estimated_cost",
    "i"."purchase_url",
    "i"."notes",
    "i"."location",
    "al"."audited_at" AS "last_audited_at",
    "al"."audited_by" AS "last_audited_by"
   FROM ("public"."inventory_items" "i"
     LEFT JOIN LATERAL ( SELECT "inventory_audit_logs"."audited_at",
            "inventory_audit_logs"."audited_by"
           FROM "public"."inventory_audit_logs"
          WHERE ("inventory_audit_logs"."item_id" = "i"."id")
          ORDER BY "inventory_audit_logs"."audited_at" DESC
         LIMIT 1) "al" ON (true))
  WHERE ("i"."quantity_on_hand" < "i"."quantity_needed")
  ORDER BY "i"."category", "i"."name";


ALTER VIEW "public"."inventory_shopping_list" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."inventory_transactions" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "item_id" "uuid" NOT NULL,
    "transaction_type" "text" NOT NULL,
    "quantity" integer NOT NULL,
    "previous_quantity" integer NOT NULL,
    "new_quantity" integer NOT NULL,
    "performed_by" "uuid",
    "notes" "text",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "org_id" "uuid" NOT NULL,
    CONSTRAINT "inventory_transactions_transaction_type_check" CHECK (("transaction_type" = ANY (ARRAY['check_out'::"text", 'check_in'::"text", 'adjustment'::"text", 'loss'::"text", 'purchase'::"text"])))
);


ALTER TABLE "public"."inventory_transactions" OWNER TO "postgres";


CREATE OR REPLACE VIEW "public"."kitchen_allergy_alerts" AS
 SELECT "cy"."arrival_date" AS "date",
    EXTRACT(year FROM "cy"."arrival_date") AS "year",
    "array_agg"(DISTINCT "restriction"."restriction") FILTER (WHERE ("restriction"."restriction" IS NOT NULL)) AS "dietary_restrictions",
    "count"(DISTINCT "p"."id") FILTER (WHERE ("p"."has_epipen" = true)) AS "epipen_count",
    "count"(DISTINCT "p"."id") AS "total_with_restrictions"
   FROM (("public"."profiles" "p"
     JOIN "public"."member_camp_years" "cy" ON ((("cy"."user_id" = "p"."id") AND (("cy"."year")::numeric = EXTRACT(year FROM CURRENT_DATE)))))
     CROSS JOIN LATERAL "unnest"("p"."dietary_restrictions") "restriction"("restriction"))
  WHERE (("cy"."arrival_date" IS NOT NULL) AND ("p"."dietary_restrictions" IS NOT NULL) AND ("array_length"("p"."dietary_restrictions", 1) > 0))
  GROUP BY "cy"."arrival_date", (EXTRACT(year FROM "cy"."arrival_date"));


ALTER VIEW "public"."kitchen_allergy_alerts" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."kitchen_daily_notes" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "year" integer DEFAULT EXTRACT(year FROM "now"()) NOT NULL,
    "date" "date" NOT NULL,
    "headcount_estimate" integer,
    "vegan_count" integer,
    "vegetarian_count" integer,
    "gluten_free_count" integer,
    "notes" "text",
    "created_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    "org_id" "uuid" NOT NULL
);


ALTER TABLE "public"."kitchen_daily_notes" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."menu_items" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "year" integer DEFAULT EXTRACT(year FROM "now"()) NOT NULL,
    "date" "date" NOT NULL,
    "meal_type" "text" NOT NULL,
    "name" "text" NOT NULL,
    "description" "text",
    "is_vegan" boolean DEFAULT false,
    "is_vegetarian" boolean DEFAULT false,
    "is_gluten_free" boolean DEFAULT false,
    "created_by" "uuid",
    "is_active" boolean DEFAULT true,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    "per_capita_quantity" numeric(8,3),
    "station_assignment" "text",
    "lead_assignment" "text",
    "prep_notes" "text",
    "org_id" "uuid" NOT NULL,
    CONSTRAINT "menu_items_meal_type_check" CHECK (("meal_type" = ANY (ARRAY['breakfast'::"text", 'lunch'::"text", 'dinner'::"text", 'snack'::"text"])))
);


ALTER TABLE "public"."menu_items" OWNER TO "postgres";


CREATE OR REPLACE VIEW "public"."kitchen_ingredient_needs" AS
 SELECT "m"."name" AS "menu_item",
    "m"."meal_type",
    "m"."date",
    "h"."total_present" AS "headcount",
    "m"."per_capita_quantity",
    "ceiling"((("h"."total_present")::numeric * COALESCE("m"."per_capita_quantity", (1)::numeric))) AS "quantity_needed",
    "m"."description"
   FROM ("public"."menu_items" "m"
     LEFT JOIN "public"."daily_headcount" "h" ON (("h"."date_value" = "m"."date")))
  WHERE (("m"."year")::numeric = EXTRACT(year FROM CURRENT_DATE))
  ORDER BY "m"."date", "m"."meal_type";


ALTER VIEW "public"."kitchen_ingredient_needs" OWNER TO "postgres";


CREATE OR REPLACE VIEW "public"."liability_alerts" AS
 SELECT "p"."id" AS "user_id",
    "p"."name",
    "p"."email",
    "p"."phone",
    "cy"."arrival_date",
    ("cy"."arrival_date" - CURRENT_DATE) AS "days_until_arrival",
        CASE
            WHEN ("cy"."arrival_date" = CURRENT_DATE) THEN 'arriving_today'::"text"
            WHEN ("cy"."arrival_date" = (CURRENT_DATE + 1)) THEN 'arriving_tomorrow'::"text"
            ELSE 'arriving_soon'::"text"
        END AS "urgency",
    COALESCE(( SELECT "array_agg"("d"."name" ORDER BY "d"."name") AS "array_agg"
           FROM "public"."documents" "d"
          WHERE (("d"."document_type" = 'required'::"text") AND ("d"."is_active" = true) AND (("d"."year")::numeric = EXTRACT(year FROM CURRENT_DATE)) AND (NOT (EXISTS ( SELECT 1
                   FROM "public"."document_signatures" "ds"
                  WHERE (("ds"."document_id" = "d"."id") AND ("ds"."user_id" = "p"."id"))))))), ARRAY[]::"text"[]) AS "unsigned_documents"
   FROM ("public"."profiles" "p"
     JOIN "public"."member_camp_years" "cy" ON ((("cy"."user_id" = "p"."id") AND (("cy"."year")::numeric = EXTRACT(year FROM CURRENT_DATE)))))
  WHERE (("p"."role" = ANY (ARRAY['member'::"text", 'admin'::"text"])) AND ("cy"."arrival_date" IS NOT NULL) AND ("cy"."arrival_date" <= (CURRENT_DATE + '2 days'::interval)) AND ("cy"."arrival_date" >= CURRENT_DATE) AND (EXISTS ( SELECT 1
           FROM "public"."documents" "d"
          WHERE (("d"."document_type" = 'required'::"text") AND ("d"."is_active" = true) AND (("d"."year")::numeric = EXTRACT(year FROM CURRENT_DATE)) AND (NOT (EXISTS ( SELECT 1
                   FROM "public"."document_signatures" "ds"
                  WHERE (("ds"."document_id" = "d"."id") AND ("ds"."user_id" = "p"."id")))))))))
  ORDER BY "cy"."arrival_date", "p"."name";


ALTER VIEW "public"."liability_alerts" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."meeting_date_options" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "meeting_id" "uuid" NOT NULL,
    "starts_at" timestamp with time zone NOT NULL,
    "ends_at" timestamp with time zone,
    "location" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "org_id" "uuid" NOT NULL
);


ALTER TABLE "public"."meeting_date_options" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."meeting_rsvps" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "meeting_id" "uuid" NOT NULL,
    "date_option_id" "uuid" NOT NULL,
    "user_id" "uuid" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "org_id" "uuid" NOT NULL
);


ALTER TABLE "public"."meeting_rsvps" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."meetings" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "year" integer DEFAULT EXTRACT(year FROM "now"()) NOT NULL,
    "title" "text" NOT NULL,
    "description" "text",
    "is_mandatory" boolean DEFAULT false NOT NULL,
    "target_group" "text" DEFAULT 'all_members'::"text" NOT NULL,
    "created_by" "uuid",
    "is_active" boolean DEFAULT true NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "org_id" "uuid" NOT NULL
);


ALTER TABLE "public"."meetings" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."member_checklist_progress" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "user_id" "uuid" NOT NULL,
    "item_id" "uuid" NOT NULL,
    "completed" boolean DEFAULT false,
    "year" integer NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"(),
    "created_at" timestamp with time zone DEFAULT "now"(),
    "org_id" "uuid" NOT NULL
);


ALTER TABLE "public"."member_checklist_progress" OWNER TO "postgres";


CREATE OR REPLACE VIEW "public"."member_current_year" AS
 SELECT "p"."id",
    "p"."email",
    "p"."phone",
    "p"."emergency_contact",
    "p"."birthday",
    "p"."profile_photo_path",
    "p"."role",
    "p"."status",
    "p"."year_joined",
    "p"."referral_code",
    "p"."dietary_restrictions",
    "p"."has_epipen",
    "p"."tshirt_size",
    "p"."created_at",
    "p"."updated_at",
    "p"."shift_capabilities",
    "p"."admin_roles",
    "p"."onesignal_subscription_id",
    "p"."emergency_contact_name",
    "p"."emergency_contact_relationship",
    "p"."emergency_contact_phone",
    "p"."admin_title",
    "p"."bio",
    "p"."is_747_alumni",
    "p"."is_developer",
    "p"."referred_by_user_id",
    "p"."playa_name",
    "p"."home_city",
    "p"."social_media",
    "p"."show_socials_in_directory",
    "p"."email_marketing_opt_in",
    "p"."sms_opt_in",
    "p"."whatsapp_opt_in",
    "p"."marketing_opt_in_at",
    "p"."marketing_opt_out_at",
    "p"."admin_notification_prefs",
    "p"."whatsapp_joined_at",
    "p"."meownual_acknowledged_at",
    "p"."bike_rental_interest",
    "p"."selected_dues_tier",
    "p"."other_allergies",
    "p"."team_interests",
    "p"."first_name",
    "p"."last_name",
    "p"."name",
    "p"."invited_at",
    "p"."directory_name_display",
    "p"."push_notification_prefs",
    "p"."burning_man_before",
    "cy"."year" AS "camp_year",
    "cy"."is_build_week",
    "cy"."is_strike",
    "cy"."arrival_date",
    "cy"."arrival_time",
    "cy"."build_arrival_date",
    "cy"."transport_mode",
    "cy"."burner_bus_arrival_date",
    "cy"."burner_bus_arrival_time",
    "cy"."burner_air_arrival_date",
    "cy"."burner_air_arrival_time",
    "cy"."private_plane_arrival_date",
    "cy"."private_plane_arrival_time",
    "cy"."departure_date",
    "cy"."departure_time",
    "cy"."departure_transport_mode",
    "cy"."burner_bus_departure_date",
    "cy"."burner_bus_departure_time",
    "cy"."burner_air_departure_date",
    "cy"."burner_air_departure_time",
    "cy"."private_plane_departure_date",
    "cy"."private_plane_departure_time",
    "cy"."ticket_status",
    "cy"."ticket_confirmation_number",
    "cy"."ticket_notes",
    "cy"."has_will_call_ticket",
    "cy"."wants_bike_rental",
    "cy"."bike_type_preference",
    "cy"."cook_or_clean_preference",
    "cy"."container_service",
    "cy"."container_item_count",
    "cy"."container_shipping_notes",
    ("cy"."attendance_response" = 'attending'::"text") AS "is_attending_this_year",
    "cy"."attendance_response"
   FROM ("public"."profiles" "p"
     LEFT JOIN "public"."member_camp_years" "cy" ON ((("cy"."user_id" = "p"."id") AND (("cy"."year")::numeric = EXTRACT(year FROM CURRENT_DATE)))));


ALTER VIEW "public"."member_current_year" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."member_custom_checklist_items" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "user_id" "uuid" NOT NULL,
    "category_id" "uuid" NOT NULL,
    "name" "text" NOT NULL,
    "completed" boolean DEFAULT false,
    "year" integer NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"(),
    "created_at" timestamp with time zone DEFAULT "now"(),
    "org_id" "uuid" NOT NULL
);


ALTER TABLE "public"."member_custom_checklist_items" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."member_custom_packing_items" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "user_id" "uuid" NOT NULL,
    "category_id" "uuid" NOT NULL,
    "name" "text" NOT NULL,
    "priority" "text" DEFAULT 'nice'::"text",
    "status" "text" DEFAULT 'need'::"text" NOT NULL,
    "notes" "text",
    "year" integer NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"(),
    "created_at" timestamp with time zone DEFAULT "now"(),
    "org_id" "uuid" NOT NULL,
    CONSTRAINT "member_custom_packing_items_priority_check" CHECK (("priority" = ANY (ARRAY['must'::"text", 'nice'::"text", 'optional'::"text", 'na'::"text"]))),
    CONSTRAINT "member_custom_packing_items_status_check" CHECK (("status" = ANY (ARRAY['review'::"text", 'camp_has'::"text", 'have'::"text", 'need'::"text", 'packed'::"text"])))
);


ALTER TABLE "public"."member_custom_packing_items" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."shelters" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "name" "text",
    "shelter_type" "text" NOT NULL,
    "rv_length_ft" integer,
    "rv_amperage" integer,
    "max_occupants" integer DEFAULT 1,
    "map_x" integer,
    "map_y" integer,
    "year" integer NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    "owner_user_id" "uuid" NOT NULL,
    "shelter_description" "text",
    "shelter_length_ft" numeric,
    "shelter_width_ft" numeric,
    "shelter_height_ft" numeric,
    "needs_power" boolean DEFAULT false,
    "needs_pumping" boolean DEFAULT false,
    "org_id" "uuid" NOT NULL,
    "rv_dues_payer_user_id" "uuid",
    CONSTRAINT "shelters_rv_amperage_check" CHECK (("rv_amperage" = ANY (ARRAY[30, 50]))),
    CONSTRAINT "shelters_shelter_type_check" CHECK (("shelter_type" = ANY (ARRAY['rv'::"text", 'shiftpod'::"text", 'tent'::"text", 'hexayurt'::"text", 'other'::"text", 'car'::"text", 'truck'::"text", 'van'::"text", 'trailer'::"text"])))
);


ALTER TABLE "public"."shelters" OWNER TO "postgres";


CREATE OR REPLACE VIEW "public"."member_dues_status" AS
 SELECT "id" AS "user_id",
    "name",
    "email",
    "status" AS "member_status",
    "org_id",
    (EXTRACT(year FROM "now"()))::integer AS "year",
    (EXISTS ( SELECT 1
           FROM ("public"."dues_payments" "dp"
             JOIN "public"."payments" "pay" ON (("pay"."id" = "dp"."payment_id")))
          WHERE (("dp"."user_id" = "p"."id") AND ("dp"."dues_type" = ANY (ARRAY['base_dues'::"public"."dues_type", 'standard_dues'::"public"."dues_type", 'supporter_dues'::"public"."dues_type", 'patron_dues'::"public"."dues_type"])) AND ("pay"."payment_status" = 'succeeded'::"text") AND ("dp"."year" = (EXTRACT(year FROM "now"()))::integer)))) AS "has_paid_base_dues",
    (EXISTS ( SELECT 1
           FROM ("public"."dues_payments" "dp"
             JOIN "public"."payments" "pay" ON (("pay"."id" = "dp"."payment_id")))
          WHERE (("dp"."user_id" = "p"."id") AND ("dp"."dues_type" = ANY (ARRAY['rv_30amp'::"public"."dues_type", 'rv_50amp'::"public"."dues_type"])) AND ("pay"."payment_status" = 'succeeded'::"text") AND ("dp"."year" = (EXTRACT(year FROM "now"()))::integer)))) AS "has_paid_rv_dues",
    ( SELECT ("dp"."dues_type")::"text" AS "dues_type"
           FROM ("public"."dues_payments" "dp"
             JOIN "public"."payments" "pay" ON (("pay"."id" = "dp"."payment_id")))
          WHERE (("dp"."user_id" = "p"."id") AND ("dp"."dues_type" = ANY (ARRAY['rv_30amp'::"public"."dues_type", 'rv_50amp'::"public"."dues_type"])) AND ("pay"."payment_status" = 'succeeded'::"text") AND ("dp"."year" = (EXTRACT(year FROM "now"()))::integer))
         LIMIT 1) AS "rv_type",
    COALESCE(( SELECT "sum"("dp"."total") AS "sum"
           FROM ("public"."dues_payments" "dp"
             JOIN "public"."payments" "pay" ON (("pay"."id" = "dp"."payment_id")))
          WHERE (("dp"."user_id" = "p"."id") AND ("pay"."payment_status" = 'succeeded'::"text") AND ("dp"."year" = (EXTRACT(year FROM "now"()))::integer) AND ("dp"."dues_type" = ANY (ARRAY['base_dues'::"public"."dues_type", 'standard_dues'::"public"."dues_type", 'supporter_dues'::"public"."dues_type", 'patron_dues'::"public"."dues_type", 'rv_30amp'::"public"."dues_type", 'rv_50amp'::"public"."dues_type"])))), (0)::numeric) AS "total_paid",
    COALESCE(( SELECT "sum"("dp"."total") AS "sum"
           FROM ("public"."dues_payments" "dp"
             JOIN "public"."payments" "pay" ON (("pay"."id" = "dp"."payment_id")))
          WHERE (("dp"."user_id" = "p"."id") AND ("pay"."payment_status" = 'succeeded'::"text") AND ("dp"."year" = (EXTRACT(year FROM "now"()))::integer) AND ("dp"."dues_type" = 'donation'::"public"."dues_type"))), (0)::numeric) AS "total_donations",
    (EXISTS ( SELECT 1
           FROM "public"."shelters" "s"
          WHERE (("s"."owner_user_id" = "p"."id") AND ("s"."shelter_type" = ANY (ARRAY['rv'::"text", 'trailer'::"text"])) AND ("s"."year" = (EXTRACT(year FROM "now"()))::integer)))) AS "owns_rv_shelter",
    ( SELECT "s"."rv_amperage"
           FROM "public"."shelters" "s"
          WHERE (("s"."owner_user_id" = "p"."id") AND ("s"."shelter_type" = ANY (ARRAY['rv'::"text", 'trailer'::"text"])) AND ("s"."year" = (EXTRACT(year FROM "now"()))::integer))
         LIMIT 1) AS "rv_amperage"
   FROM "public"."profiles" "p"
  WHERE (("status" = ANY (ARRAY['approved'::"text", 'active'::"text"])) OR ("role" = ANY (ARRAY['admin'::"text", 'super_admin'::"text"])))
  ORDER BY "name";


ALTER VIEW "public"."member_dues_status" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."member_packing_items" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "user_id" "uuid" NOT NULL,
    "item_id" "uuid" NOT NULL,
    "status" "text" DEFAULT 'review'::"text" NOT NULL,
    "member_notes" "text",
    "year" integer NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"(),
    "created_at" timestamp with time zone DEFAULT "now"(),
    "org_id" "uuid" NOT NULL,
    CONSTRAINT "member_packing_items_status_check" CHECK (("status" = ANY (ARRAY['review'::"text", 'camp_has'::"text", 'have'::"text", 'need'::"text", 'packed'::"text"])))
);


ALTER TABLE "public"."member_packing_items" OWNER TO "postgres";


CREATE OR REPLACE VIEW "public"."member_stored_bikes" AS
 SELECT "bi"."id",
    "bi"."bike_id",
    "bt"."name" AS "bike_type",
    "p"."name" AS "owner_name",
    "bi"."notes"
   FROM (("public"."bike_inventory" "bi"
     JOIN "public"."bike_types" "bt" ON (("bt"."id" = "bi"."type_id")))
     LEFT JOIN "public"."profiles" "p" ON (("p"."id" = "bi"."owner_id")))
  WHERE ("bi"."ownership_type" = 'member_stored'::"public"."bike_ownership")
  ORDER BY "p"."name", "bi"."bike_id";


ALTER VIEW "public"."member_stored_bikes" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."member_tag_assignments" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "user_id" "uuid" NOT NULL,
    "tag_id" "uuid" NOT NULL,
    "assigned_by" "uuid",
    "assigned_at" timestamp with time zone DEFAULT "now"(),
    "org_id" "uuid" NOT NULL
);


ALTER TABLE "public"."member_tag_assignments" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."member_tags" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "name" "text" NOT NULL,
    "description" "text",
    "color" "text" DEFAULT 'neutral'::"text",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "org_id" "uuid" NOT NULL
);


ALTER TABLE "public"."member_tags" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."menu_ingredients" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "menu_item_id" "uuid" NOT NULL,
    "ingredient" "text" NOT NULL,
    "quantity_per_person" numeric(10,2),
    "unit" "text",
    "notes" "text",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "org_id" "uuid" NOT NULL
);


ALTER TABLE "public"."menu_ingredients" OWNER TO "postgres";


CREATE OR REPLACE VIEW "public"."mob_required_tasks" AS
 SELECT "t"."id",
    "t"."title",
    "t"."description",
    "t"."phase",
    "t"."priority",
    "t"."status",
    "t"."team",
    "t"."estimated_duration_hours",
    "t"."due_date",
    "t"."assignee_id",
    "t"."completed_at",
    "t"."completed_by",
    "t"."dependencies",
    "t"."notes",
    "t"."year",
    "t"."created_at",
    "t"."updated_at",
    "t"."min_people_required",
    "t"."is_safety_critical",
    "p"."name" AS "assignee_name",
        CASE
            WHEN ("t"."min_people_required" >= 8) THEN 'Full Camp Rally'::"text"
            WHEN ("t"."min_people_required" >= 4) THEN 'Mob Required'::"text"
            ELSE 'Standard'::"text"
        END AS "coordination_level"
   FROM ("public"."tasks" "t"
     LEFT JOIN "public"."profiles" "p" ON (("p"."id" = "t"."assignee_id")))
  WHERE (("t"."min_people_required" > 1) AND ("t"."status" <> ALL (ARRAY['completed'::"public"."task_status", 'cancelled'::"public"."task_status"])) AND (("t"."year")::numeric = EXTRACT(year FROM CURRENT_DATE)))
  ORDER BY "t"."min_people_required" DESC, "t"."priority" DESC;


ALTER VIEW "public"."mob_required_tasks" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."notification_log" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "user_ids" "uuid"[] NOT NULL,
    "category" "text" NOT NULL,
    "title" "text" NOT NULL,
    "body" "text" NOT NULL,
    "data" "jsonb" DEFAULT '{}'::"jsonb",
    "status" "text" DEFAULT 'pending'::"text",
    "sent_at" timestamp with time zone,
    "error" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "org_id" "uuid" NOT NULL
);


ALTER TABLE "public"."notification_log" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."org_abilities" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "role" "text" NOT NULL,
    "action" "text" NOT NULL,
    "subject" "text" NOT NULL,
    "conditions" "jsonb",
    "inverted" boolean DEFAULT false,
    "created_at" timestamp with time zone DEFAULT "now"()
);


ALTER TABLE "public"."org_abilities" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."org_content" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    "key" "text" NOT NULL,
    "value_text" "text",
    "value_rich" "jsonb",
    "updated_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"()
);


ALTER TABLE "public"."org_content" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."org_integrations" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "org_id" "uuid",
    "scope" "text" DEFAULT 'org'::"text" NOT NULL,
    "provider" "text" NOT NULL,
    "credentials" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "metadata" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "is_active" boolean DEFAULT false NOT NULL,
    "verified_at" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."org_integrations" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."organizations" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "clerk_org_id" "text" NOT NULL,
    "name" "text" NOT NULL,
    "slug" "text" NOT NULL,
    "settings" "jsonb" DEFAULT '{}'::"jsonb",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    "preset" "text",
    "custom_domain" "text",
    "features" "jsonb" DEFAULT '{}'::"jsonb",
    "plan" "text" DEFAULT 'free'::"text",
    "plan_expires_at" timestamp with time zone,
    "owner_clerk_user_id" "text",
    "onboarding_dismissed" boolean DEFAULT false,
    "logo_url" "text",
    "hero_url" "text",
    "tagline" "text",
    "description" "text"
);


ALTER TABLE "public"."organizations" OWNER TO "postgres";


CREATE OR REPLACE VIEW "public"."overdue_tasks" AS
 SELECT "t"."id",
    "t"."title",
    "t"."description",
    "t"."phase",
    "t"."priority",
    "t"."status",
    "t"."team",
    "t"."estimated_duration_hours",
    "t"."due_date",
    "t"."assignee_id",
    "t"."completed_at",
    "t"."completed_by",
    "t"."dependencies",
    "t"."notes",
    "t"."year",
    "t"."created_at",
    "t"."updated_at",
    "t"."min_people_required",
    "t"."is_safety_critical",
    "p"."name" AS "assignee_name"
   FROM ("public"."tasks" "t"
     LEFT JOIN "public"."profiles" "p" ON (("p"."id" = "t"."assignee_id")))
  WHERE (("t"."due_date" < CURRENT_DATE) AND ("t"."status" <> ALL (ARRAY['completed'::"public"."task_status", 'cancelled'::"public"."task_status"])) AND (("t"."year")::numeric = EXTRACT(year FROM CURRENT_DATE)))
  ORDER BY "t"."due_date", "t"."priority" DESC;


ALTER VIEW "public"."overdue_tasks" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."packing_list_categories" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "name" "text" NOT NULL,
    "sort_order" integer DEFAULT 0,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "org_id" "uuid" NOT NULL
);


ALTER TABLE "public"."packing_list_categories" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."packing_list_items" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "category_id" "uuid" NOT NULL,
    "name" "text" NOT NULL,
    "priority" "text" DEFAULT 'nice'::"text",
    "notes" "text",
    "sort_order" integer DEFAULT 0,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "org_id" "uuid" NOT NULL,
    CONSTRAINT "packing_list_items_priority_check" CHECK (("priority" = ANY (ARRAY['must'::"text", 'nice'::"text", 'optional'::"text", 'na'::"text"])))
);


ALTER TABLE "public"."packing_list_items" OWNER TO "postgres";


CREATE OR REPLACE VIEW "public"."pg_stat_statements" AS
 SELECT "userid",
    "dbid",
    "toplevel",
    "queryid",
    "query",
    "plans",
    "total_plan_time",
    "min_plan_time",
    "max_plan_time",
    "mean_plan_time",
    "stddev_plan_time",
    "calls",
    "total_exec_time",
    "min_exec_time",
    "max_exec_time",
    "mean_exec_time",
    "stddev_exec_time",
    "rows",
    "shared_blks_hit",
    "shared_blks_read",
    "shared_blks_dirtied",
    "shared_blks_written",
    "local_blks_hit",
    "local_blks_read",
    "local_blks_dirtied",
    "local_blks_written",
    "temp_blks_read",
    "temp_blks_written",
    "shared_blk_read_time",
    "shared_blk_write_time",
    "local_blk_read_time",
    "local_blk_write_time",
    "temp_blk_read_time",
    "temp_blk_write_time",
    "wal_records",
    "wal_fpi",
    "wal_bytes",
    "jit_functions",
    "jit_generation_time",
    "jit_inlining_count",
    "jit_inlining_time",
    "jit_optimization_count",
    "jit_optimization_time",
    "jit_emission_count",
    "jit_emission_time",
    "jit_deform_count",
    "jit_deform_time",
    "stats_since",
    "minmax_stats_since"
   FROM "extensions"."pg_stat_statements"(true) "pg_stat_statements"("userid", "dbid", "toplevel", "queryid", "query", "plans", "total_plan_time", "min_plan_time", "max_plan_time", "mean_plan_time", "stddev_plan_time", "calls", "total_exec_time", "min_exec_time", "max_exec_time", "mean_exec_time", "stddev_exec_time", "rows", "shared_blks_hit", "shared_blks_read", "shared_blks_dirtied", "shared_blks_written", "local_blks_hit", "local_blks_read", "local_blks_dirtied", "local_blks_written", "temp_blks_read", "temp_blks_written", "shared_blk_read_time", "shared_blk_write_time", "local_blk_read_time", "local_blk_write_time", "temp_blk_read_time", "temp_blk_write_time", "wal_records", "wal_fpi", "wal_bytes", "jit_functions", "jit_generation_time", "jit_inlining_count", "jit_inlining_time", "jit_optimization_count", "jit_optimization_time", "jit_emission_count", "jit_emission_time", "jit_deform_count", "jit_deform_time", "stats_since", "minmax_stats_since");


ALTER VIEW "public"."pg_stat_statements" OWNER TO "postgres";


CREATE OR REPLACE VIEW "public"."pg_stat_statements_info" AS
 SELECT "dealloc",
    "stats_reset"
   FROM "extensions"."pg_stat_statements_info"() "pg_stat_statements_info"("dealloc", "stats_reset");


ALTER VIEW "public"."pg_stat_statements_info" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."phone_verifications" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "user_id" "uuid" NOT NULL,
    "phone_number" "text" NOT NULL,
    "country_code" "text" DEFAULT '+1'::"text",
    "otp_code" "text",
    "otp_expires_at" timestamp with time zone,
    "verified_at" timestamp with time zone,
    "verification_attempts" integer DEFAULT 0,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "org_id" "uuid" NOT NULL
);


ALTER TABLE "public"."phone_verifications" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."playa_resources" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "title" "text" NOT NULL,
    "summary" "text",
    "external_url" "text",
    "icon" "text",
    "category" "text" NOT NULL,
    "first_timer_only" boolean DEFAULT false,
    "sort_order" integer DEFAULT 0,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "org_id" "uuid" NOT NULL,
    CONSTRAINT "playa_resources_category_check" CHECK (("category" = ANY (ARRAY['principles'::"text", 'guides'::"text", 'tips'::"text", 'newbie'::"text"])))
);


ALTER TABLE "public"."playa_resources" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."pricing_windows" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "fee_tier_id" "uuid" NOT NULL,
    "name" "text" NOT NULL,
    "starts_at" timestamp with time zone NOT NULL,
    "ends_at" timestamp with time zone NOT NULL,
    "base_amount" numeric(10,2) NOT NULL,
    "min_amount" numeric(10,2),
    "max_amount" numeric(10,2),
    "year" integer NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    "org_id" "uuid" NOT NULL
);


ALTER TABLE "public"."pricing_windows" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."profile_edit_logs" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "profile_id" "uuid" NOT NULL,
    "editor_user_id" "uuid" NOT NULL,
    "changes" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "org_id" "uuid" NOT NULL
);


ALTER TABLE "public"."profile_edit_logs" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."push_logs" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "push_queue_id" "uuid",
    "campaign_id" "uuid",
    "user_id" "uuid" NOT NULL,
    "platform" "text" NOT NULL,
    "title" "text" NOT NULL,
    "body" "text" NOT NULL,
    "payload" "jsonb",
    "status" "text" NOT NULL,
    "error_message" "text",
    "apns_id" "text",
    "fcm_message_id" "text",
    "sent_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    CONSTRAINT "push_logs_status_check" CHECK (("status" = ANY (ARRAY['sent'::"text", 'failed'::"text", 'bounced'::"text"])))
);


ALTER TABLE "public"."push_logs" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."push_queue" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "campaign_id" "uuid",
    "user_id" "uuid" NOT NULL,
    "platform" "text" NOT NULL,
    "token" "text" NOT NULL,
    "title" "text" NOT NULL,
    "body" "text" NOT NULL,
    "data" "jsonb" DEFAULT '{}'::"jsonb",
    "status" "text" DEFAULT 'pending'::"text" NOT NULL,
    "attempts" integer DEFAULT 0 NOT NULL,
    "max_attempts" integer DEFAULT 3 NOT NULL,
    "last_error" "text",
    "scheduled_at" timestamp with time zone DEFAULT "now"(),
    "sent_at" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "org_id" "uuid" NOT NULL,
    CONSTRAINT "push_queue_platform_check" CHECK (("platform" = ANY (ARRAY['ios'::"text", 'android'::"text"]))),
    CONSTRAINT "push_queue_status_check" CHECK (("status" = ANY (ARRAY['pending'::"text", 'sent'::"text", 'failed'::"text", 'cancelled'::"text"])))
);


ALTER TABLE "public"."push_queue" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."push_settings" (
    "user_id" "uuid" NOT NULL,
    "push_enabled" boolean DEFAULT true,
    "quiet_hours_start" time without time zone DEFAULT '22:00:00'::time without time zone,
    "quiet_hours_end" time without time zone DEFAULT '08:00:00'::time without time zone,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "org_id" "uuid" NOT NULL
);


ALTER TABLE "public"."push_settings" OWNER TO "postgres";


CREATE OR REPLACE VIEW "public"."rv_amperage_totals" AS
 SELECT COALESCE(("rv_amperage")::"text", 'Unknown'::"text") AS "amperage",
    "count"(*) AS "rv_count",
    COALESCE("sum"("rv_length_ft"), (0)::bigint) AS "total_length_ft"
   FROM "public"."shelters" "s"
  WHERE ("shelter_type" = 'rv'::"text")
  GROUP BY "rv_amperage"
  ORDER BY "rv_amperage";


ALTER VIEW "public"."rv_amperage_totals" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."sap_allocations" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "year" integer DEFAULT EXTRACT(year FROM CURRENT_DATE) NOT NULL,
    "total_allocated" integer DEFAULT 0 NOT NULL,
    "notes" "text",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    "org_id" "uuid" NOT NULL
);


ALTER TABLE "public"."sap_allocations" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."sap_assignments" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "user_id" "uuid" NOT NULL,
    "year" integer DEFAULT EXTRACT(year FROM CURRENT_DATE) NOT NULL,
    "vehicle_description" "text",
    "license_plate" "text",
    "arrival_date" "date",
    "notes" "text",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    "sap_number" "text",
    "org_id" "uuid" NOT NULL
);


ALTER TABLE "public"."sap_assignments" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."sap_day_allocations" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "year" integer DEFAULT EXTRACT(year FROM CURRENT_DATE) NOT NULL,
    "access_date" "date" NOT NULL,
    "slots_available" integer DEFAULT 0 NOT NULL,
    "notes" "text",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    "org_id" "uuid" NOT NULL
);


ALTER TABLE "public"."sap_day_allocations" OWNER TO "postgres";


CREATE OR REPLACE VIEW "public"."sap_summary" AS
 SELECT "sa"."year",
    "alloc"."total_allocated",
    "count"("sa"."id") AS "assigned_count",
    ("alloc"."total_allocated" - "count"("sa"."id")) AS "remaining",
    "array_agg"("jsonb_build_object"('user_id', "sa"."user_id", 'name', "p"."name", 'vehicle', "sa"."vehicle_description")) AS "assignments"
   FROM (("public"."sap_allocations" "alloc"
     LEFT JOIN "public"."sap_assignments" "sa" ON (("sa"."year" = "alloc"."year")))
     LEFT JOIN "public"."profiles" "p" ON (("p"."id" = "sa"."user_id")))
  GROUP BY "sa"."year", "alloc"."total_allocated", "alloc"."year";


ALTER VIEW "public"."sap_summary" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."scholarships" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "user_id" "uuid" NOT NULL,
    "promo_code" "text" NOT NULL,
    "discount_amount" numeric(10,2) NOT NULL,
    "reason" "text",
    "status" "public"."scholarship_status" DEFAULT 'assigned'::"public"."scholarship_status" NOT NULL,
    "year" integer NOT NULL,
    "used_at" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    "discount_code_id" "uuid",
    "org_id" "uuid" NOT NULL
);


ALTER TABLE "public"."scholarships" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."shelter_assignments" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "shelter_id" "uuid" NOT NULL,
    "is_owner" boolean DEFAULT false,
    "status" "text" DEFAULT 'confirmed'::"text",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    "user_id" "uuid" NOT NULL,
    "invited_by" "uuid",
    "org_id" "uuid" NOT NULL,
    CONSTRAINT "shelter_assignments_status_check" CHECK (("status" = ANY (ARRAY['pending'::"text", 'confirmed'::"text", 'invited'::"text", 'declined'::"text"])))
);


ALTER TABLE "public"."shelter_assignments" OWNER TO "postgres";


CREATE OR REPLACE VIEW "public"."shelter_occupancy" AS
 SELECT "s"."id" AS "shelter_id",
    "s"."name" AS "shelter_name",
    "s"."shelter_type",
    "s"."rv_amperage",
    "s"."max_occupants",
    "owner"."name" AS "owner_name",
    "owner"."id" AS "owner_id",
    "array_agg"(DISTINCT "member"."name" ORDER BY "member"."name") FILTER (WHERE ("member"."name" IS NOT NULL)) AS "members",
    "count"(DISTINCT "sa"."user_id") AS "occupant_count"
   FROM ((("public"."shelters" "s"
     LEFT JOIN "public"."profiles" "owner" ON (("s"."owner_user_id" = "owner"."id")))
     LEFT JOIN "public"."shelter_assignments" "sa" ON (("s"."id" = "sa"."shelter_id")))
     LEFT JOIN "public"."profiles" "member" ON (("sa"."user_id" = "member"."id")))
  GROUP BY "s"."id", "s"."name", "s"."shelter_type", "s"."rv_amperage", "s"."max_occupants", "owner"."name", "owner"."id"
  ORDER BY "s"."name";


ALTER VIEW "public"."shelter_occupancy" OWNER TO "postgres";


CREATE OR REPLACE VIEW "public"."shelter_type_distribution" AS
 SELECT "s"."shelter_type",
    "count"(*) AS "shelter_count",
    COALESCE("sum"("s"."max_occupants"), (0)::bigint) AS "total_capacity",
    "count"(DISTINCT "sa"."user_id") AS "current_occupants"
   FROM ("public"."shelters" "s"
     LEFT JOIN "public"."shelter_assignments" "sa" ON (("s"."id" = "sa"."shelter_id")))
  GROUP BY "s"."shelter_type"
  ORDER BY ("count"(*)) DESC;


ALTER VIEW "public"."shelter_type_distribution" OWNER TO "postgres";


CREATE OR REPLACE VIEW "public"."shift_details" AS
SELECT
    NULL::"uuid" AS "id",
    NULL::"date" AS "shift_date",
    NULL::time without time zone AS "start_time",
    NULL::time without time zone AS "end_time",
    NULL::integer AS "max_slots",
    NULL::"text" AS "notes",
    NULL::integer AS "year",
    NULL::"uuid" AS "shift_type_id",
    NULL::"text" AS "shift_type_name",
    NULL::"text" AS "shift_type_description",
    NULL::numeric(4,2) AS "duration_hours",
    NULL::bigint AS "current_signups",
    NULL::bigint AS "available_slots";


ALTER VIEW "public"."shift_details" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."shift_types" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "name" "text" NOT NULL,
    "description" "text",
    "duration_hours" numeric(4,2) DEFAULT '3'::numeric,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "org_id" "uuid" NOT NULL
);


ALTER TABLE "public"."shift_types" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."shifts" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "shift_type_id" "uuid" NOT NULL,
    "shift_date" "date" NOT NULL,
    "start_time" time without time zone,
    "end_time" time without time zone,
    "max_slots" integer DEFAULT 6,
    "notes" "text",
    "year" integer NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    "is_published" boolean DEFAULT false,
    "org_id" "uuid" NOT NULL
);


ALTER TABLE "public"."shifts" OWNER TO "postgres";


CREATE OR REPLACE VIEW "public"."shift_eligibility_pool" AS
 SELECT "s"."id" AS "shift_id",
    "s"."shift_date",
    "st"."name" AS "shift_type",
    "p"."id" AS "profile_id",
    "p"."name" AS "member_name",
        CASE
            WHEN (("cy"."arrival_date" IS NULL) OR ("cy"."departure_date" IS NULL)) THEN false
            WHEN (("s"."shift_date" >= "cy"."arrival_date") AND ("s"."shift_date" <= "cy"."departure_date")) THEN true
            ELSE false
        END AS "is_eligible"
   FROM ((("public"."shifts" "s"
     JOIN "public"."shift_types" "st" ON (("s"."shift_type_id" = "st"."id")))
     CROSS JOIN "public"."profiles" "p")
     JOIN "public"."member_camp_years" "cy" ON ((("cy"."user_id" = "p"."id") AND (("cy"."year")::numeric = EXTRACT(year FROM CURRENT_DATE)))))
  WHERE ("p"."role" = ANY (ARRAY['member'::"text", 'admin'::"text"]))
  ORDER BY "s"."shift_date", "st"."name", "p"."name";


ALTER VIEW "public"."shift_eligibility_pool" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."shift_signups" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "shift_id" "uuid" NOT NULL,
    "status" "text" DEFAULT 'signed_up'::"text",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    "user_id" "uuid" NOT NULL,
    "signed_up_by_user_id" "uuid",
    "role" "text" DEFAULT 'volunteer'::"text",
    "force_assigned" boolean DEFAULT false,
    "org_id" "uuid" NOT NULL,
    CONSTRAINT "shift_signups_role_check" CHECK (("role" = ANY (ARRAY['lead'::"text", 'grill_master'::"text", 'batter_maker'::"text", 'fluffer'::"text", 'volunteer'::"text", 'water'::"text", 'pump_trucks'::"text", 'placement'::"text", 'power_hookup'::"text", 'burn_barrel'::"text", 'compost_recycling'::"text"]))),
    CONSTRAINT "shift_signups_status_check" CHECK (("status" = ANY (ARRAY['signed_up'::"text", 'confirmed'::"text", 'completed'::"text", 'no_show'::"text"])))
);


ALTER TABLE "public"."shift_signups" OWNER TO "postgres";


CREATE OR REPLACE VIEW "public"."shift_gap_members" AS
 SELECT "p"."id" AS "user_id",
    "p"."name",
    "p"."email",
    "p"."phone",
    "cy"."arrival_date",
    "cy"."departure_date",
    ("cy"."departure_date" - "cy"."arrival_date") AS "days_attending",
    ( SELECT "count"(*) AS "count"
           FROM "public"."shift_signups" "ss"
          WHERE (("ss"."user_id" = "p"."id") AND ("ss"."status" <> 'cancelled'::"text"))) AS "shift_count"
   FROM ("public"."profiles" "p"
     JOIN "public"."member_camp_years" "cy" ON ((("cy"."user_id" = "p"."id") AND (("cy"."year")::numeric = EXTRACT(year FROM CURRENT_DATE)))))
  WHERE (("p"."role" = ANY (ARRAY['member'::"text", 'admin'::"text"])) AND ("p"."status" = 'active'::"text") AND ("cy"."arrival_date" IS NOT NULL) AND ("cy"."departure_date" IS NOT NULL) AND (NOT (EXISTS ( SELECT 1
           FROM "public"."shift_signups" "ss"
          WHERE (("ss"."user_id" = "p"."id") AND ("ss"."status" <> 'cancelled'::"text"))))))
  ORDER BY "p"."name";


ALTER VIEW "public"."shift_gap_members" OWNER TO "postgres";


CREATE OR REPLACE VIEW "public"."strike_crew_headcount" AS
 SELECT "count"(DISTINCT "p"."id") AS "strike_crew_count"
   FROM ("public"."profiles" "p"
     JOIN "public"."member_camp_years" "cy" ON ((("cy"."user_id" = "p"."id") AND (("cy"."year")::numeric = EXTRACT(year FROM CURRENT_DATE)))))
  WHERE (("p"."role" = ANY (ARRAY['member'::"text", 'admin'::"text"])) AND (("cy"."is_strike" = true) OR ("cy"."departure_date" > '2025-09-01'::"date")));


ALTER VIEW "public"."strike_crew_headcount" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."task_comments" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "task_id" "uuid" NOT NULL,
    "user_id" "uuid" NOT NULL,
    "content" "text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "org_id" "uuid" NOT NULL
);


ALTER TABLE "public"."task_comments" OWNER TO "postgres";


CREATE OR REPLACE VIEW "public"."task_tree" AS
 WITH RECURSIVE "tree" AS (
         SELECT "tasks"."id",
            "tasks"."title",
            "tasks"."parent_task_id",
            "tasks"."team",
            "tasks"."phase",
            "tasks"."status",
            "tasks"."priority",
            "tasks"."due_date",
            "tasks"."sort_order",
            "tasks"."needs_followup",
            "tasks"."year",
            0 AS "depth",
            ARRAY["tasks"."id"] AS "path"
           FROM "public"."tasks"
          WHERE ("tasks"."parent_task_id" IS NULL)
        UNION ALL
         SELECT "t"."id",
            "t"."title",
            "t"."parent_task_id",
            "t"."team",
            "t"."phase",
            "t"."status",
            "t"."priority",
            "t"."due_date",
            "t"."sort_order",
            "t"."needs_followup",
            "t"."year",
            ("tree_1"."depth" + 1),
            ("tree_1"."path" || "t"."id")
           FROM ("public"."tasks" "t"
             JOIN "tree" "tree_1" ON (("t"."parent_task_id" = "tree_1"."id")))
          WHERE (NOT ("t"."id" = ANY ("tree_1"."path")))
        )
 SELECT "tree"."id",
    "tree"."title",
    "tree"."parent_task_id",
    "tree"."team",
    "tree"."phase",
    "tree"."status",
    "tree"."priority",
    "tree"."due_date",
    "tree"."sort_order",
    "tree"."needs_followup",
    "tree"."year",
    "tree"."depth",
    "tree"."path",
    "parent"."title" AS "parent_title",
    ( SELECT "count"(*) AS "count"
           FROM "public"."tasks" "c"
          WHERE ("c"."parent_task_id" = "tree"."id")) AS "child_count",
    ( SELECT "count"(*) AS "count"
           FROM "public"."tasks" "c"
          WHERE (("c"."parent_task_id" = "tree"."id") AND ("c"."status" = 'completed'::"public"."task_status"))) AS "completed_child_count"
   FROM ("tree"
     LEFT JOIN "public"."tasks" "parent" ON (("parent"."id" = "tree"."parent_task_id")))
  ORDER BY "tree"."path", "tree"."sort_order";


ALTER VIEW "public"."task_tree" OWNER TO "postgres";


CREATE OR REPLACE VIEW "public"."tasks_by_phase" AS
 SELECT "phase",
    "status",
    "org_id",
    "count"(*) AS "task_count",
    "count"(*) FILTER (WHERE ("status" = 'completed'::"public"."task_status")) AS "completed_count",
    "sum"("estimated_duration_hours") AS "total_hours",
    "sum"("estimated_duration_hours") FILTER (WHERE ("status" = 'completed'::"public"."task_status")) AS "completed_hours"
   FROM "public"."tasks"
  GROUP BY "phase", "status", "org_id"
  ORDER BY "phase", "status";


ALTER VIEW "public"."tasks_by_phase" OWNER TO "postgres";


CREATE OR REPLACE VIEW "public"."tasks_by_team" AS
 SELECT "team",
    "org_id",
    "count"(*) AS "total_tasks",
    "count"(*) FILTER (WHERE ("status" = 'not_started'::"public"."task_status")) AS "not_started",
    "count"(*) FILTER (WHERE ("status" = 'in_progress'::"public"."task_status")) AS "in_progress",
    "count"(*) FILTER (WHERE ("status" = 'completed'::"public"."task_status")) AS "completed",
    "count"(*) FILTER (WHERE ("status" = 'blocked'::"public"."task_status")) AS "blocked",
    "sum"("estimated_duration_hours") AS "total_hours"
   FROM "public"."tasks"
  GROUP BY "team", "org_id"
  ORDER BY "team";


ALTER VIEW "public"."tasks_by_team" OWNER TO "postgres";


CREATE OR REPLACE VIEW "public"."ticket_gaps" AS
 SELECT "p"."id" AS "user_id",
    "p"."name",
    "p"."email",
    "cy"."ticket_status",
    "p"."status" AS "member_status",
    "a"."status" AS "application_status"
   FROM (("public"."profiles" "p"
     JOIN "public"."member_camp_years" "cy" ON ((("cy"."user_id" = "p"."id") AND (("cy"."year")::numeric = EXTRACT(year FROM CURRENT_DATE)))))
     LEFT JOIN "public"."applications" "a" ON ((("a"."user_id" = "p"."id") AND (("a"."year")::numeric = EXTRACT(year FROM CURRENT_DATE)))))
  WHERE ((("cy"."ticket_status" = 'need_ticket'::"public"."ticket_status") OR ("cy"."ticket_status" IS NULL)) AND (("p"."status" = 'active'::"text") OR ("a"."status" = 'approved'::"text")))
  ORDER BY "p"."name";


ALTER VIEW "public"."ticket_gaps" OWNER TO "postgres";


CREATE OR REPLACE VIEW "public"."tshirt_size_totals" AS
 SELECT COALESCE("p"."tshirt_size", 'Not specified'::"text") AS "size",
    "count"(*) AS "count"
   FROM ("public"."profiles" "p"
     JOIN "public"."member_camp_years" "cy" ON ((("cy"."user_id" = "p"."id") AND (("cy"."year")::numeric = EXTRACT(year FROM CURRENT_DATE)))))
  WHERE ("p"."role" = ANY (ARRAY['member'::"text", 'admin'::"text"]))
  GROUP BY "p"."tshirt_size"
  ORDER BY
        CASE "p"."tshirt_size"
            WHEN 'XS'::"text" THEN 1
            WHEN 'S'::"text" THEN 2
            WHEN 'M'::"text" THEN 3
            WHEN 'L'::"text" THEN 4
            WHEN 'XL'::"text" THEN 5
            WHEN '2XL'::"text" THEN 6
            WHEN '3XL'::"text" THEN 7
            ELSE 8
        END;


ALTER VIEW "public"."tshirt_size_totals" OWNER TO "postgres";


CREATE OR REPLACE VIEW "public"."user_payment_breakdown" AS
 SELECT "id" AS "user_id",
    "name",
    "email",
    (EXTRACT(year FROM "now"()))::integer AS "year",
    COALESCE(( SELECT "sum"("ft"."amount") AS "sum"
           FROM ("public"."fee_assignments" "fa"
             JOIN "public"."fee_tiers" "ft" ON (("ft"."id" = "fa"."fee_tier_id")))
          WHERE (("fa"."user_id" = "p"."id") AND ("fa"."year" = (EXTRACT(year FROM "now"()))::integer) AND ("fa"."fee_type" = 'base'::"text"))), (0)::numeric) AS "base_dues_owed",
    COALESCE(( SELECT "sum"("ft"."amount") AS "sum"
           FROM ("public"."fee_assignments" "fa"
             JOIN "public"."fee_tiers" "ft" ON (("ft"."id" = "fa"."fee_tier_id")))
          WHERE (("fa"."user_id" = "p"."id") AND ("fa"."year" = (EXTRACT(year FROM "now"()))::integer) AND ("fa"."fee_type" = 'addon'::"text"))), (0)::numeric) AS "addon_dues_owed",
    COALESCE(( SELECT "sum"("dp"."total") AS "sum"
           FROM ("public"."dues_payments" "dp"
             JOIN "public"."payments" "pay" ON (("pay"."id" = "dp"."payment_id")))
          WHERE (("dp"."user_id" = "p"."id") AND ("dp"."dues_type" = 'base_dues'::"public"."dues_type") AND ("pay"."payment_status" = 'succeeded'::"text") AND ("dp"."year" = (EXTRACT(year FROM "now"()))::integer))), (0)::numeric) AS "base_dues_paid",
    COALESCE(( SELECT "sum"("dp"."total") AS "sum"
           FROM ("public"."dues_payments" "dp"
             JOIN "public"."payments" "pay" ON (("pay"."id" = "dp"."payment_id")))
          WHERE (("dp"."user_id" = "p"."id") AND ("dp"."dues_type" = ANY (ARRAY['rv_30amp'::"public"."dues_type", 'rv_50amp'::"public"."dues_type"])) AND ("pay"."payment_status" = 'succeeded'::"text") AND ("dp"."year" = (EXTRACT(year FROM "now"()))::integer))), (0)::numeric) AS "rv_dues_paid",
    COALESCE(( SELECT "sum"("dp"."total") AS "sum"
           FROM ("public"."dues_payments" "dp"
             JOIN "public"."payments" "pay" ON (("pay"."id" = "dp"."payment_id")))
          WHERE (("dp"."user_id" = "p"."id") AND ("dp"."dues_type" = 'donation'::"public"."dues_type") AND ("pay"."payment_status" = 'succeeded'::"text") AND ("dp"."year" = (EXTRACT(year FROM "now"()))::integer))), (0)::numeric) AS "donations_paid"
   FROM "public"."profiles" "p";


ALTER VIEW "public"."user_payment_breakdown" OWNER TO "postgres";


CREATE OR REPLACE VIEW "public"."user_payment_status" AS
 SELECT "id" AS "user_id",
    "org_id",
    "name",
    "email",
    (EXTRACT(year FROM "now"()))::integer AS "year",
    (0)::numeric AS "amount_owed",
    (0)::numeric AS "amount_paid",
    (0)::numeric AS "balance",
    'unknown'::"text" AS "payment_status"
   FROM "public"."profiles" "p";


ALTER VIEW "public"."user_payment_status" OWNER TO "postgres";


CREATE OR REPLACE VIEW "public"."user_shift_eligibility" AS
 SELECT "p"."id" AS "user_id",
    "s"."id" AS "shift_id",
    "s"."shift_date",
        CASE
            WHEN (("cy"."arrival_date" IS NULL) OR ("cy"."departure_date" IS NULL)) THEN false
            WHEN (("s"."shift_date" >= "cy"."arrival_date") AND ("s"."shift_date" <= "cy"."departure_date")) THEN true
            ELSE false
        END AS "is_eligible",
        CASE
            WHEN (("cy"."is_build_week" = true) AND ("s"."shift_date" < '2026-08-25'::"date")) THEN true
            ELSE false
        END AS "is_build_week_shift"
   FROM (("public"."profiles" "p"
     JOIN "public"."member_camp_years" "cy" ON ((("cy"."user_id" = "p"."id") AND (("cy"."year")::numeric = EXTRACT(year FROM CURRENT_DATE)))))
     CROSS JOIN "public"."shifts" "s")
  WHERE ("p"."status" = 'active'::"text");


ALTER VIEW "public"."user_shift_eligibility" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."vendor_payments" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "vendor_id" "uuid" NOT NULL,
    "amount" numeric(10,2) NOT NULL,
    "description" "text",
    "due_date" "date",
    "paid_date" "date",
    "status" "public"."payment_status" DEFAULT 'pending'::"public"."payment_status" NOT NULL,
    "invoice_url" "text",
    "notes" "text",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    "org_id" "uuid" NOT NULL
);


ALTER TABLE "public"."vendor_payments" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."vendors" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "name" "text" NOT NULL,
    "contact_name" "text",
    "contact_email" "text",
    "contact_phone" "text",
    "service_type" "public"."vendor_service_type" DEFAULT 'other'::"public"."vendor_service_type" NOT NULL,
    "contract_url" "text",
    "notes" "text",
    "year" integer DEFAULT EXTRACT(year FROM CURRENT_DATE) NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    "vendor_type" "text" DEFAULT 'contractor'::"text",
    "on_playa_address" "text",
    "website" "text",
    "org_id" "uuid" NOT NULL,
    CONSTRAINT "vendors_vendor_type_check" CHECK (("vendor_type" = ANY (ARRAY['contractor'::"text", 'on_playa'::"text"])))
);


ALTER TABLE "public"."vendors" OWNER TO "postgres";


CREATE OR REPLACE VIEW "public"."vendor_payment_summary" AS
 SELECT "v"."id" AS "vendor_id",
    "v"."name" AS "vendor_name",
    "v"."service_type",
    "v"."vendor_type",
    "v"."year",
    "count"("vp"."id") AS "total_payments",
    "sum"(
        CASE
            WHEN ("vp"."status" = 'paid'::"public"."payment_status") THEN 1
            ELSE 0
        END) AS "paid_count",
    "sum"(
        CASE
            WHEN ("vp"."status" = 'pending'::"public"."payment_status") THEN 1
            ELSE 0
        END) AS "pending_count",
    "sum"(
        CASE
            WHEN ("vp"."status" = 'overdue'::"public"."payment_status") THEN 1
            ELSE 0
        END) AS "overdue_count",
    "sum"("vp"."amount") AS "total_amount",
    "sum"(
        CASE
            WHEN ("vp"."status" = 'paid'::"public"."payment_status") THEN "vp"."amount"
            ELSE (0)::numeric
        END) AS "paid_amount",
    "sum"(
        CASE
            WHEN ("vp"."status" = ANY (ARRAY['pending'::"public"."payment_status", 'overdue'::"public"."payment_status"])) THEN "vp"."amount"
            ELSE (0)::numeric
        END) AS "outstanding_amount"
   FROM ("public"."vendors" "v"
     LEFT JOIN "public"."vendor_payments" "vp" ON (("vp"."vendor_id" = "v"."id")))
  GROUP BY "v"."id", "v"."name", "v"."service_type", "v"."vendor_type", "v"."year";


ALTER VIEW "public"."vendor_payment_summary" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."vendor_quotes" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "vendor_id" "uuid" NOT NULL,
    "year" integer NOT NULL,
    "quote_amount" numeric,
    "prior_year_amount" numeric,
    "deadline" "date",
    "estimate_received" boolean DEFAULT false,
    "email_sent_at" timestamp with time zone,
    "notes" "text",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "org_id" "uuid" NOT NULL
);


ALTER TABLE "public"."vendor_quotes" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."waiver_templates" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "slug" "text" NOT NULL,
    "name" "text" NOT NULL,
    "description" "text",
    "category" "text" NOT NULL,
    "content" "jsonb" NOT NULL,
    "is_system" boolean DEFAULT true NOT NULL,
    "org_id" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "waiver_templates_category_check" CHECK (("category" = ANY (ARRAY['liability'::"text", 'photo_release'::"text", 'code_of_conduct'::"text", 'medical_consent'::"text", 'vehicle_responsibility'::"text", 'culture_contract'::"text"])))
);


ALTER TABLE "public"."waiver_templates" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."webhook_logs" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "provider" "text" NOT NULL,
    "event_type" "text" NOT NULL,
    "payload" "jsonb" NOT NULL,
    "processed_at" timestamp with time zone,
    "processing_status" "text" DEFAULT 'pending'::"text",
    "error_message" "text",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "org_id" "uuid" NOT NULL,
    CONSTRAINT "webhook_logs_processing_status_check" CHECK (("processing_status" = ANY (ARRAY['pending'::"text", 'processed'::"text", 'failed'::"text"]))),
    CONSTRAINT "webhook_logs_provider_check" CHECK (("provider" = ANY (ARRAY['givebutter'::"text", 'calcom'::"text", 'resend'::"text", 'documenso'::"text"])))
);


ALTER TABLE "public"."webhook_logs" OWNER TO "postgres";


ALTER TABLE ONLY "public"."account_merge_logs"
    ADD CONSTRAINT "account_merge_logs_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."admin_google_tokens"
    ADD CONSTRAINT "admin_google_tokens_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."admin_google_tokens"
    ADD CONSTRAINT "admin_google_tokens_user_id_key" UNIQUE ("user_id");



ALTER TABLE ONLY "public"."admin_team_members"
    ADD CONSTRAINT "admin_team_members_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."admin_team_members"
    ADD CONSTRAINT "admin_team_members_team_id_user_id_key" UNIQUE ("team_id", "user_id");



ALTER TABLE ONLY "public"."admin_teams"
    ADD CONSTRAINT "admin_teams_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."application_audit_logs"
    ADD CONSTRAINT "application_audit_logs_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."application_messages"
    ADD CONSTRAINT "application_messages_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."applications"
    ADD CONSTRAINT "applications_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."applications"
    ADD CONSTRAINT "applications_user_id_year_key" UNIQUE ("year", "user_id");



ALTER TABLE ONLY "public"."availability_overrides"
    ADD CONSTRAINT "availability_overrides_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."bike_inventory"
    ADD CONSTRAINT "bike_inventory_bike_id_key" UNIQUE ("bike_id");



ALTER TABLE ONLY "public"."bike_inventory"
    ADD CONSTRAINT "bike_inventory_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."bike_rentals"
    ADD CONSTRAINT "bike_rentals_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."bike_types"
    ADD CONSTRAINT "bike_types_name_key" UNIQUE ("name");



ALTER TABLE ONLY "public"."bike_types"
    ADD CONSTRAINT "bike_types_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."booking_links"
    ADD CONSTRAINT "booking_links_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."booking_links"
    ADD CONSTRAINT "booking_links_slug_key" UNIQUE ("slug");



ALTER TABLE ONLY "public"."budget_items"
    ADD CONSTRAINT "budget_items_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."camp_settings"
    ADD CONSTRAINT "camp_settings_pkey" PRIMARY KEY ("key");



ALTER TABLE ONLY "public"."camp_years"
    ADD CONSTRAINT "camp_years_pkey" PRIMARY KEY ("year");



ALTER TABLE ONLY "public"."checkin_log"
    ADD CONSTRAINT "checkin_log_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."checklist_categories"
    ADD CONSTRAINT "checklist_categories_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."checklist_items"
    ADD CONSTRAINT "checklist_items_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."device_tokens"
    ADD CONSTRAINT "device_tokens_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."device_tokens"
    ADD CONSTRAINT "device_tokens_user_token_unique" UNIQUE ("user_id", "token");



ALTER TABLE ONLY "public"."discount_codes"
    ADD CONSTRAINT "discount_codes_code_key" UNIQUE ("code");



ALTER TABLE ONLY "public"."discount_codes"
    ADD CONSTRAINT "discount_codes_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."discounts_applied"
    ADD CONSTRAINT "discounts_applied_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."discounts_applied"
    ADD CONSTRAINT "discounts_applied_user_id_year_discount_code_id_key" UNIQUE ("user_id", "year", "discount_code_id");



CREATE UNIQUE INDEX IF NOT EXISTS "dismissed_duplicates_pair_unique" ON "public"."dismissed_duplicates" (LEAST("profile_id_a", "profile_id_b"), GREATEST("profile_id_a", "profile_id_b"));



ALTER TABLE ONLY "public"."dismissed_duplicates"
    ADD CONSTRAINT "dismissed_duplicates_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."document_reminders"
    ADD CONSTRAINT "document_reminders_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."document_signatures"
    ADD CONSTRAINT "document_signatures_document_id_user_id_key" UNIQUE ("document_id", "user_id");



ALTER TABLE ONLY "public"."document_signatures"
    ADD CONSTRAINT "document_signatures_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."documents"
    ADD CONSTRAINT "documents_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."dues_payments"
    ADD CONSTRAINT "dues_payments_givebutter_ticket_id_key" UNIQUE ("givebutter_ticket_id");



ALTER TABLE ONLY "public"."dues_payments"
    ADD CONSTRAINT "dues_payments_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."email_broadcast_recipients"
    ADD CONSTRAINT "email_broadcast_recipients_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."email_broadcasts"
    ADD CONSTRAINT "email_broadcasts_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."email_logs"
    ADD CONSTRAINT "email_logs_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."email_templates"
    ADD CONSTRAINT "email_templates_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."fee_assignments"
    ADD CONSTRAINT "fee_assignments_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."fee_assignments"
    ADD CONSTRAINT "fee_assignments_user_type_year_unique" UNIQUE ("user_id", "year", "fee_type");



ALTER TABLE ONLY "public"."fee_tiers"
    ADD CONSTRAINT "fee_tiers_name_year_key" UNIQUE ("name", "year");



ALTER TABLE ONLY "public"."fee_tiers"
    ADD CONSTRAINT "fee_tiers_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."givebutter_widgets"
    ADD CONSTRAINT "givebutter_widgets_category_tier_year_unique" UNIQUE ("category", "tier_key", "year");



ALTER TABLE ONLY "public"."givebutter_widgets"
    ADD CONSTRAINT "givebutter_widgets_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."important_dates"
    ADD CONSTRAINT "important_dates_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."interview_bookings"
    ADD CONSTRAINT "interview_bookings_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."interviewer_availability"
    ADD CONSTRAINT "interviewer_availability_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."interviewers"
    ADD CONSTRAINT "interviewers_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."interviewers"
    ADD CONSTRAINT "interviewers_user_id_unique" UNIQUE ("user_id");



ALTER TABLE ONLY "public"."inventory_audit_logs"
    ADD CONSTRAINT "inventory_audit_logs_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."inventory_items"
    ADD CONSTRAINT "inventory_items_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."inventory_transactions"
    ADD CONSTRAINT "inventory_transactions_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."kitchen_daily_notes"
    ADD CONSTRAINT "kitchen_daily_notes_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."kitchen_daily_notes"
    ADD CONSTRAINT "kitchen_daily_notes_year_date_key" UNIQUE ("year", "date");



ALTER TABLE ONLY "public"."meeting_date_options"
    ADD CONSTRAINT "meeting_date_options_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."meeting_rsvps"
    ADD CONSTRAINT "meeting_rsvps_meeting_id_user_id_key" UNIQUE ("meeting_id", "user_id");



ALTER TABLE ONLY "public"."meeting_rsvps"
    ADD CONSTRAINT "meeting_rsvps_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."meetings"
    ADD CONSTRAINT "meetings_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."member_camp_years"
    ADD CONSTRAINT "member_camp_years_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."member_camp_years"
    ADD CONSTRAINT "member_camp_years_user_id_year_key" UNIQUE ("user_id", "year");



ALTER TABLE ONLY "public"."member_checklist_progress"
    ADD CONSTRAINT "member_checklist_progress_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."member_checklist_progress"
    ADD CONSTRAINT "member_checklist_progress_user_id_item_id_year_key" UNIQUE ("user_id", "item_id", "year");



ALTER TABLE ONLY "public"."member_custom_checklist_items"
    ADD CONSTRAINT "member_custom_checklist_items_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."member_custom_packing_items"
    ADD CONSTRAINT "member_custom_packing_items_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."member_packing_items"
    ADD CONSTRAINT "member_packing_items_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."member_packing_items"
    ADD CONSTRAINT "member_packing_items_user_id_item_id_year_key" UNIQUE ("user_id", "item_id", "year");



ALTER TABLE ONLY "public"."member_tag_assignments"
    ADD CONSTRAINT "member_tag_assignments_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."member_tag_assignments"
    ADD CONSTRAINT "member_tag_assignments_user_id_tag_id_key" UNIQUE ("user_id", "tag_id");



ALTER TABLE ONLY "public"."member_tags"
    ADD CONSTRAINT "member_tags_name_key" UNIQUE ("name");



ALTER TABLE ONLY "public"."member_tags"
    ADD CONSTRAINT "member_tags_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."menu_ingredients"
    ADD CONSTRAINT "menu_ingredients_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."menu_items"
    ADD CONSTRAINT "menu_items_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."notification_log"
    ADD CONSTRAINT "notification_log_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."org_abilities"
    ADD CONSTRAINT "org_abilities_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."org_content"
    ADD CONSTRAINT "org_content_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."org_integrations"
    ADD CONSTRAINT "org_integrations_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."organizations"
    ADD CONSTRAINT "organizations_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."packing_list_categories"
    ADD CONSTRAINT "packing_list_categories_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."packing_list_items"
    ADD CONSTRAINT "packing_list_items_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."payments"
    ADD CONSTRAINT "payments_givebutter_transaction_id_key" UNIQUE ("givebutter_transaction_id");



ALTER TABLE ONLY "public"."payments"
    ADD CONSTRAINT "payments_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."phone_verifications"
    ADD CONSTRAINT "phone_verifications_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."phone_verifications"
    ADD CONSTRAINT "phone_verifications_user_id_key" UNIQUE ("user_id");



ALTER TABLE ONLY "public"."playa_resources"
    ADD CONSTRAINT "playa_resources_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."pricing_windows"
    ADD CONSTRAINT "pricing_windows_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."profile_edit_logs"
    ADD CONSTRAINT "profile_edit_logs_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."profiles"
    ADD CONSTRAINT "profiles_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."profiles"
    ADD CONSTRAINT "profiles_referral_code_key" UNIQUE ("referral_code");



ALTER TABLE ONLY "public"."push_logs"
    ADD CONSTRAINT "push_logs_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."push_queue"
    ADD CONSTRAINT "push_queue_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."push_settings"
    ADD CONSTRAINT "push_settings_pkey" PRIMARY KEY ("user_id");



ALTER TABLE ONLY "public"."sap_allocations"
    ADD CONSTRAINT "sap_allocations_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."sap_allocations"
    ADD CONSTRAINT "sap_allocations_year_key" UNIQUE ("year");



ALTER TABLE ONLY "public"."sap_assignments"
    ADD CONSTRAINT "sap_assignments_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."sap_assignments"
    ADD CONSTRAINT "sap_assignments_user_id_year_key" UNIQUE ("user_id", "year");



ALTER TABLE ONLY "public"."sap_day_allocations"
    ADD CONSTRAINT "sap_day_allocations_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."sap_day_allocations"
    ADD CONSTRAINT "sap_day_allocations_year_access_date_key" UNIQUE ("year", "access_date");



ALTER TABLE ONLY "public"."scholarships"
    ADD CONSTRAINT "scholarships_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."shelter_assignments"
    ADD CONSTRAINT "shelter_assignments_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."shelter_assignments"
    ADD CONSTRAINT "shelter_assignments_shelter_id_user_id_key" UNIQUE ("shelter_id", "user_id");



ALTER TABLE ONLY "public"."shelters"
    ADD CONSTRAINT "shelters_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."shift_signups"
    ADD CONSTRAINT "shift_signups_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."shift_signups"
    ADD CONSTRAINT "shift_signups_shift_id_user_id_key" UNIQUE ("shift_id", "user_id");



ALTER TABLE ONLY "public"."shift_types"
    ADD CONSTRAINT "shift_types_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."shifts"
    ADD CONSTRAINT "shifts_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."task_comments"
    ADD CONSTRAINT "task_comments_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."tasks"
    ADD CONSTRAINT "tasks_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."scholarships"
    ADD CONSTRAINT "unique_scholarship_per_member_year" UNIQUE ("user_id", "year");



ALTER TABLE ONLY "public"."vendor_payments"
    ADD CONSTRAINT "vendor_payments_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."vendor_quotes"
    ADD CONSTRAINT "vendor_quotes_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."vendor_quotes"
    ADD CONSTRAINT "vendor_quotes_vendor_id_year_key" UNIQUE ("vendor_id", "year");



ALTER TABLE ONLY "public"."vendors"
    ADD CONSTRAINT "vendors_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."waiver_templates"
    ADD CONSTRAINT "waiver_templates_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."waiver_templates"
    ADD CONSTRAINT "waiver_templates_slug_key" UNIQUE ("slug");



ALTER TABLE ONLY "public"."webhook_logs"
    ADD CONSTRAINT "webhook_logs_pkey" PRIMARY KEY ("id");



CREATE UNIQUE INDEX "email_templates_org_template_key" ON "public"."email_templates" USING "btree" ("org_id", "template_key");



CREATE INDEX IF NOT EXISTS "idx_account_merge_logs_primary_profile" ON "public"."account_merge_logs" USING "btree" ("primary_profile_id");



CREATE INDEX "idx_admin_google_tokens_org" ON "public"."admin_google_tokens" USING "btree" ("org_id");



CREATE INDEX "idx_admin_google_tokens_user_id" ON "public"."admin_google_tokens" USING "btree" ("user_id");



CREATE INDEX "idx_admin_team_members_org" ON "public"."admin_team_members" USING "btree" ("org_id");



CREATE INDEX "idx_admin_team_members_team_id" ON "public"."admin_team_members" USING "btree" ("team_id");



CREATE INDEX "idx_admin_team_members_user_id" ON "public"."admin_team_members" USING "btree" ("user_id");



CREATE INDEX "idx_admin_teams_org" ON "public"."admin_teams" USING "btree" ("org_id");



CREATE INDEX "idx_admin_teams_year" ON "public"."admin_teams" USING "btree" ("year");



CREATE INDEX "idx_application_audit_logs_actor" ON "public"."application_audit_logs" USING "btree" ("actor_user_id");



CREATE INDEX "idx_application_audit_logs_application" ON "public"."application_audit_logs" USING "btree" ("application_id");



CREATE INDEX "idx_application_audit_logs_created" ON "public"."application_audit_logs" USING "btree" ("created_at");



CREATE INDEX "idx_application_audit_logs_org" ON "public"."application_audit_logs" USING "btree" ("org_id");



CREATE INDEX "idx_application_messages_application" ON "public"."application_messages" USING "btree" ("application_id");



CREATE INDEX "idx_application_messages_created" ON "public"."application_messages" USING "btree" ("created_at");



CREATE INDEX "idx_application_messages_direction" ON "public"."application_messages" USING "btree" ("direction");



CREATE INDEX "idx_application_messages_org" ON "public"."application_messages" USING "btree" ("org_id");



CREATE INDEX "idx_application_messages_resend_id" ON "public"."application_messages" USING "btree" ("resend_id");



CREATE INDEX "idx_applications_assigned_interviewer" ON "public"."applications" USING "btree" ("assigned_interviewer_id");



CREATE INDEX "idx_applications_decision_made_by" ON "public"."applications" USING "btree" ("decision_made_by_user_id");



CREATE INDEX "idx_applications_org" ON "public"."applications" USING "btree" ("org_id");



CREATE INDEX "idx_applications_referred_by" ON "public"."applications" USING "btree" ("referred_by_user_id");



CREATE INDEX "idx_applications_reviewed_by" ON "public"."applications" USING "btree" ("reviewed_by_user_id");



CREATE INDEX "idx_applications_user" ON "public"."applications" USING "btree" ("user_id");



CREATE INDEX "idx_applications_year_status" ON "public"."applications" USING "btree" ("year", "status");



CREATE INDEX "idx_audit_logs_audited_at" ON "public"."inventory_audit_logs" USING "btree" ("audited_at" DESC);



CREATE INDEX "idx_audit_logs_item" ON "public"."inventory_audit_logs" USING "btree" ("item_id");



CREATE INDEX "idx_audit_logs_item_audited" ON "public"."inventory_audit_logs" USING "btree" ("item_id", "audited_at" DESC);



CREATE INDEX "idx_availability_interviewer" ON "public"."interviewer_availability" USING "btree" ("interviewer_id");



CREATE INDEX "idx_availability_overrides_org" ON "public"."availability_overrides" USING "btree" ("org_id");



CREATE INDEX "idx_bike_inventory_current_renter" ON "public"."bike_inventory" USING "btree" ("current_renter_id");



CREATE INDEX "idx_bike_inventory_org" ON "public"."bike_inventory" USING "btree" ("org_id");



CREATE INDEX "idx_bike_inventory_owner" ON "public"."bike_inventory" USING "btree" ("owner_id");



CREATE INDEX "idx_bike_inventory_status" ON "public"."bike_inventory" USING "btree" ("status");



CREATE INDEX "idx_bike_inventory_type" ON "public"."bike_inventory" USING "btree" ("type_id");



CREATE INDEX "idx_bike_ownership" ON "public"."bike_inventory" USING "btree" ("ownership_type");



CREATE INDEX "idx_bike_rentals_bike" ON "public"."bike_rentals" USING "btree" ("bike_id");



CREATE INDEX "idx_bike_rentals_checked_out_by" ON "public"."bike_rentals" USING "btree" ("checked_out_by");



CREATE INDEX "idx_bike_rentals_member" ON "public"."bike_rentals" USING "btree" ("member_id");



CREATE INDEX "idx_bike_rentals_org" ON "public"."bike_rentals" USING "btree" ("org_id");



CREATE INDEX "idx_bike_rentals_returned_to" ON "public"."bike_rentals" USING "btree" ("returned_to");



CREATE INDEX "idx_bike_rentals_status" ON "public"."bike_rentals" USING "btree" ("status");



CREATE INDEX "idx_bike_rentals_type" ON "public"."bike_rentals" USING "btree" ("type_id");



CREATE INDEX "idx_bike_rentals_waiver_doc" ON "public"."bike_rentals" USING "btree" ("waiver_document_id");



CREATE INDEX "idx_bike_rentals_year" ON "public"."bike_rentals" USING "btree" ("year");



CREATE INDEX "idx_bike_types_org" ON "public"."bike_types" USING "btree" ("org_id");



CREATE INDEX "idx_booking_links_org" ON "public"."booking_links" USING "btree" ("org_id");



CREATE INDEX "idx_bookings_application" ON "public"."interview_bookings" USING "btree" ("application_id");



CREATE INDEX "idx_bookings_interviewer_time" ON "public"."interview_bookings" USING "btree" ("interviewer_id", "starts_at") WHERE ("status" = 'confirmed'::"text");



CREATE INDEX "idx_bookings_status" ON "public"."interview_bookings" USING "btree" ("status", "starts_at");



CREATE INDEX "idx_budget_items_category" ON "public"."budget_items" USING "btree" ("category");



CREATE INDEX "idx_budget_items_org" ON "public"."budget_items" USING "btree" ("org_id");



CREATE INDEX "idx_budget_items_vendor" ON "public"."budget_items" USING "btree" ("vendor_id");



CREATE INDEX "idx_budget_items_year" ON "public"."budget_items" USING "btree" ("year");



CREATE INDEX "idx_camp_settings_org" ON "public"."camp_settings" USING "btree" ("org_id");



CREATE INDEX "idx_camp_years_org" ON "public"."camp_years" USING "btree" ("org_id");



CREATE INDEX "idx_camp_years_rolled_from" ON "public"."camp_years" USING "btree" ("rolled_from_year");



CREATE INDEX "idx_checkin_log_checked_in_at" ON "public"."checkin_log" USING "btree" ("checked_in_at");



CREATE INDEX "idx_checkin_log_org" ON "public"."checkin_log" USING "btree" ("org_id");



CREATE INDEX "idx_checkin_log_presence" ON "public"."checkin_log" USING "btree" ("checked_in_at") WHERE ("checked_out_at" IS NULL);



CREATE INDEX "idx_checkin_log_user_id" ON "public"."checkin_log" USING "btree" ("user_id");



CREATE INDEX "idx_checklist_categories_org" ON "public"."checklist_categories" USING "btree" ("org_id");



CREATE INDEX "idx_checklist_items_category" ON "public"."checklist_items" USING "btree" ("category_id");



CREATE INDEX "idx_checklist_items_org" ON "public"."checklist_items" USING "btree" ("org_id");



CREATE INDEX "idx_device_tokens_active" ON "public"."device_tokens" USING "btree" ("is_active") WHERE ("is_active" = true);



CREATE INDEX "idx_device_tokens_org" ON "public"."device_tokens" USING "btree" ("org_id");



CREATE INDEX "idx_device_tokens_platform" ON "public"."device_tokens" USING "btree" ("platform");



CREATE INDEX "idx_device_tokens_user_id" ON "public"."device_tokens" USING "btree" ("user_id");



CREATE INDEX "idx_discount_codes_code" ON "public"."discount_codes" USING "btree" ("code") WHERE ("is_active" = true);



CREATE INDEX "idx_discount_codes_org" ON "public"."discount_codes" USING "btree" ("org_id");



CREATE INDEX "idx_discounts_applied_by" ON "public"."discounts_applied" USING "btree" ("applied_by");



CREATE INDEX "idx_discounts_applied_org" ON "public"."discounts_applied" USING "btree" ("org_id");



CREATE INDEX "idx_discounts_applied_user_year" ON "public"."discounts_applied" USING "btree" ("user_id", "year");



CREATE INDEX "idx_discounts_applied_year" ON "public"."discounts_applied" USING "btree" ("year");



CREATE INDEX "idx_document_reminders_document" ON "public"."document_reminders" USING "btree" ("document_id");



CREATE INDEX "idx_document_reminders_org" ON "public"."document_reminders" USING "btree" ("org_id");



CREATE INDEX "idx_document_reminders_user" ON "public"."document_reminders" USING "btree" ("user_id");



CREATE INDEX "idx_document_signatures_document" ON "public"."document_signatures" USING "btree" ("document_id");



CREATE INDEX "idx_document_signatures_org" ON "public"."document_signatures" USING "btree" ("org_id");



CREATE INDEX "idx_document_signatures_user" ON "public"."document_signatures" USING "btree" ("user_id");



CREATE INDEX "idx_documents_org" ON "public"."documents" USING "btree" ("org_id");



CREATE INDEX "idx_documents_type" ON "public"."documents" USING "btree" ("document_type");



CREATE INDEX "idx_documents_year" ON "public"."documents" USING "btree" ("year");



CREATE INDEX "idx_dues_payments_category" ON "public"."dues_payments" USING "btree" ("category");



CREATE INDEX "idx_dues_payments_fee_tier" ON "public"."dues_payments" USING "btree" ("fee_tier_id");



CREATE INDEX "idx_dues_payments_org" ON "public"."dues_payments" USING "btree" ("org_id");



CREATE INDEX "idx_dues_payments_paid_by" ON "public"."dues_payments" USING "btree" ("paid_by_user_id");



CREATE INDEX "idx_dues_payments_payment" ON "public"."dues_payments" USING "btree" ("payment_id");



CREATE INDEX "idx_dues_payments_refunded" ON "public"."dues_payments" USING "btree" ("refunded") WHERE ("refunded" = true);



CREATE INDEX "idx_dues_payments_user" ON "public"."dues_payments" USING "btree" ("user_id");



CREATE INDEX "idx_email_broadcast_recipients_broadcast" ON "public"."email_broadcast_recipients" USING "btree" ("broadcast_id");



CREATE INDEX "idx_email_broadcast_recipients_org" ON "public"."email_broadcast_recipients" USING "btree" ("org_id");



CREATE INDEX "idx_email_broadcast_recipients_user" ON "public"."email_broadcast_recipients" USING "btree" ("user_id");



CREATE INDEX "idx_email_broadcasts_org" ON "public"."email_broadcasts" USING "btree" ("org_id");



CREATE INDEX "idx_email_broadcasts_sent_at" ON "public"."email_broadcasts" USING "btree" ("sent_at");



CREATE INDEX "idx_email_broadcasts_sent_by" ON "public"."email_broadcasts" USING "btree" ("sent_by");



CREATE INDEX "idx_email_broadcasts_year" ON "public"."email_broadcasts" USING "btree" ("year");



CREATE INDEX "idx_email_logs_broadcast" ON "public"."email_logs" USING "btree" ("broadcast_id");



CREATE INDEX "idx_email_logs_org" ON "public"."email_logs" USING "btree" ("org_id");



CREATE INDEX "idx_email_logs_sent_at" ON "public"."email_logs" USING "btree" ("sent_at");



CREATE INDEX "idx_email_logs_type" ON "public"."email_logs" USING "btree" ("email_type");



CREATE INDEX "idx_email_logs_user" ON "public"."email_logs" USING "btree" ("user_id");



CREATE INDEX "idx_email_templates_updated_by" ON "public"."email_templates" USING "btree" ("updated_by");



CREATE INDEX "idx_fee_assignments_assigned_by" ON "public"."fee_assignments" USING "btree" ("assigned_by");



CREATE INDEX "idx_fee_assignments_fee_tier" ON "public"."fee_assignments" USING "btree" ("fee_tier_id");



CREATE INDEX "idx_fee_assignments_org" ON "public"."fee_assignments" USING "btree" ("org_id");



CREATE INDEX "idx_fee_assignments_user_year" ON "public"."fee_assignments" USING "btree" ("user_id", "year");



CREATE INDEX "idx_fee_assignments_year" ON "public"."fee_assignments" USING "btree" ("year");



CREATE INDEX "idx_fee_tiers_org" ON "public"."fee_tiers" USING "btree" ("org_id");



CREATE INDEX "idx_givebutter_widgets_lookup" ON "public"."givebutter_widgets" USING "btree" ("category", "tier_key", "year") WHERE ("is_active" = true);



CREATE INDEX "idx_givebutter_widgets_org" ON "public"."givebutter_widgets" USING "btree" ("org_id");



CREATE INDEX "idx_important_dates_date" ON "public"."important_dates" USING "btree" ("date");



CREATE INDEX "idx_important_dates_org" ON "public"."important_dates" USING "btree" ("org_id");



CREATE INDEX "idx_important_dates_year" ON "public"."important_dates" USING "btree" ("year");



CREATE INDEX "idx_interview_bookings_booking_link" ON "public"."interview_bookings" USING "btree" ("booking_link_id");



CREATE INDEX "idx_interview_bookings_org" ON "public"."interview_bookings" USING "btree" ("org_id");



CREATE INDEX "idx_interviewer_availability_org" ON "public"."interviewer_availability" USING "btree" ("org_id");



CREATE INDEX "idx_interviewers_active" ON "public"."interviewers" USING "btree" ("is_active") WHERE ("is_active" = true);



CREATE INDEX "idx_interviewers_org" ON "public"."interviewers" USING "btree" ("org_id");



CREATE INDEX "idx_inventory_audit_logs_audited_by" ON "public"."inventory_audit_logs" USING "btree" ("audited_by");



CREATE INDEX "idx_inventory_audit_logs_org" ON "public"."inventory_audit_logs" USING "btree" ("org_id");



CREATE INDEX "idx_inventory_condition" ON "public"."inventory_items" USING "btree" ("condition_status");



CREATE INDEX "idx_inventory_items_audited_by" ON "public"."inventory_items" USING "btree" ("audited_by");



CREATE INDEX "idx_inventory_items_category" ON "public"."inventory_items" USING "btree" ("category");



CREATE INDEX "idx_inventory_items_location" ON "public"."inventory_items" USING "btree" ("location");



CREATE INDEX "idx_inventory_items_org" ON "public"."inventory_items" USING "btree" ("org_id");



CREATE INDEX "idx_inventory_items_year" ON "public"."inventory_items" USING "btree" ("year");



CREATE INDEX "idx_inventory_load_order" ON "public"."inventory_items" USING "btree" ("location", "packing_priority");



CREATE INDEX "idx_inventory_transactions_item" ON "public"."inventory_transactions" USING "btree" ("item_id");



CREATE INDEX "idx_inventory_transactions_org" ON "public"."inventory_transactions" USING "btree" ("org_id");



CREATE INDEX "idx_inventory_transactions_performed_by" ON "public"."inventory_transactions" USING "btree" ("performed_by");



CREATE INDEX "idx_kitchen_daily_notes_created_by" ON "public"."kitchen_daily_notes" USING "btree" ("created_by");



CREATE INDEX "idx_kitchen_daily_notes_date" ON "public"."kitchen_daily_notes" USING "btree" ("year", "date");



CREATE INDEX "idx_kitchen_daily_notes_org" ON "public"."kitchen_daily_notes" USING "btree" ("org_id");



CREATE INDEX "idx_meeting_date_options_meeting" ON "public"."meeting_date_options" USING "btree" ("meeting_id");



CREATE INDEX "idx_meeting_date_options_org" ON "public"."meeting_date_options" USING "btree" ("org_id");



CREATE INDEX "idx_meeting_rsvps_date_option" ON "public"."meeting_rsvps" USING "btree" ("date_option_id");



CREATE INDEX "idx_meeting_rsvps_meeting" ON "public"."meeting_rsvps" USING "btree" ("meeting_id");



CREATE INDEX "idx_meeting_rsvps_org" ON "public"."meeting_rsvps" USING "btree" ("org_id");



CREATE INDEX "idx_meeting_rsvps_user" ON "public"."meeting_rsvps" USING "btree" ("user_id");



CREATE INDEX "idx_meetings_created_by" ON "public"."meetings" USING "btree" ("created_by");



CREATE INDEX "idx_meetings_org" ON "public"."meetings" USING "btree" ("org_id");



CREATE INDEX "idx_meetings_year" ON "public"."meetings" USING "btree" ("year");



CREATE INDEX "idx_member_camp_years_org" ON "public"."member_camp_years" USING "btree" ("org_id");



CREATE INDEX "idx_member_camp_years_ticket" ON "public"."member_camp_years" USING "btree" ("ticket_status") WHERE ("ticket_status" IS NOT NULL);



CREATE INDEX "idx_member_camp_years_user" ON "public"."member_camp_years" USING "btree" ("user_id");



CREATE INDEX "idx_member_camp_years_year" ON "public"."member_camp_years" USING "btree" ("year");



CREATE INDEX "idx_member_checklist_progress_org" ON "public"."member_checklist_progress" USING "btree" ("org_id");



CREATE INDEX "idx_member_checklist_progress_user_year" ON "public"."member_checklist_progress" USING "btree" ("user_id", "year");



CREATE INDEX "idx_member_custom_checklist_items_category" ON "public"."member_custom_checklist_items" USING "btree" ("category_id");



CREATE INDEX "idx_member_custom_checklist_items_org" ON "public"."member_custom_checklist_items" USING "btree" ("org_id");



CREATE INDEX "idx_member_custom_checklist_items_user_year" ON "public"."member_custom_checklist_items" USING "btree" ("user_id", "year");



CREATE INDEX "idx_member_custom_packing_items_category" ON "public"."member_custom_packing_items" USING "btree" ("category_id");



CREATE INDEX "idx_member_custom_packing_items_org" ON "public"."member_custom_packing_items" USING "btree" ("org_id");



CREATE INDEX "idx_member_custom_packing_items_user_year" ON "public"."member_custom_packing_items" USING "btree" ("user_id", "year");



CREATE INDEX "idx_member_packing_items_org" ON "public"."member_packing_items" USING "btree" ("org_id");



CREATE INDEX "idx_member_packing_items_user_year" ON "public"."member_packing_items" USING "btree" ("user_id", "year");



CREATE INDEX "idx_member_tag_assignments_assigned_by" ON "public"."member_tag_assignments" USING "btree" ("assigned_by");



CREATE INDEX "idx_member_tag_assignments_org" ON "public"."member_tag_assignments" USING "btree" ("org_id");



CREATE INDEX "idx_member_tag_assignments_tag" ON "public"."member_tag_assignments" USING "btree" ("tag_id");



CREATE INDEX "idx_member_tag_assignments_user" ON "public"."member_tag_assignments" USING "btree" ("user_id");



CREATE INDEX "idx_member_tags_org" ON "public"."member_tags" USING "btree" ("org_id");



CREATE INDEX "idx_menu_ingredients_item" ON "public"."menu_ingredients" USING "btree" ("menu_item_id");



CREATE INDEX "idx_menu_ingredients_org" ON "public"."menu_ingredients" USING "btree" ("org_id");



CREATE INDEX "idx_menu_items_created_by" ON "public"."menu_items" USING "btree" ("created_by");



CREATE INDEX "idx_menu_items_meal" ON "public"."menu_items" USING "btree" ("meal_type");



CREATE INDEX "idx_menu_items_org" ON "public"."menu_items" USING "btree" ("org_id");



CREATE INDEX "idx_menu_items_year_date" ON "public"."menu_items" USING "btree" ("year", "date");



CREATE INDEX "idx_notification_log_org" ON "public"."notification_log" USING "btree" ("org_id");



CREATE INDEX "idx_notification_log_status" ON "public"."notification_log" USING "btree" ("status", "created_at") WHERE ("status" = 'pending'::"text");



CREATE INDEX "idx_org_abilities_org_role" ON "public"."org_abilities" USING "btree" ("org_id", "role");



CREATE INDEX "idx_org_content_updated_by" ON "public"."org_content" USING "btree" ("updated_by");



CREATE INDEX "idx_org_integrations_org_id" ON "public"."org_integrations" USING "btree" ("org_id");



CREATE INDEX "idx_overrides_date" ON "public"."availability_overrides" USING "btree" ("interviewer_id", "override_date");



CREATE INDEX "idx_packing_list_categories_org" ON "public"."packing_list_categories" USING "btree" ("org_id");



CREATE INDEX "idx_packing_list_items_category" ON "public"."packing_list_items" USING "btree" ("category_id");



CREATE INDEX "idx_packing_list_items_org" ON "public"."packing_list_items" USING "btree" ("org_id");



CREATE INDEX "idx_payments_date" ON "public"."payments" USING "btree" ("payment_date");



CREATE INDEX "idx_payments_org" ON "public"."payments" USING "btree" ("org_id");



CREATE INDEX "idx_payments_refunded_at" ON "public"."payments" USING "btree" ("refunded_at") WHERE ("refunded_at" IS NOT NULL);



CREATE INDEX "idx_payments_user" ON "public"."payments" USING "btree" ("user_id");



CREATE INDEX "idx_phone_verifications_org" ON "public"."phone_verifications" USING "btree" ("org_id");



CREATE INDEX "idx_phone_verifications_phone" ON "public"."phone_verifications" USING "btree" ("phone_number");



CREATE INDEX "idx_phone_verifications_user" ON "public"."phone_verifications" USING "btree" ("user_id");



CREATE INDEX "idx_playa_resources_org" ON "public"."playa_resources" USING "btree" ("org_id");



CREATE INDEX "idx_pricing_windows_dates" ON "public"."pricing_windows" USING "btree" ("year", "starts_at", "ends_at");



CREATE INDEX "idx_pricing_windows_fee_tier" ON "public"."pricing_windows" USING "btree" ("fee_tier_id");



CREATE INDEX "idx_pricing_windows_org" ON "public"."pricing_windows" USING "btree" ("org_id");



CREATE INDEX "idx_profile_edit_logs_editor" ON "public"."profile_edit_logs" USING "btree" ("editor_user_id");



CREATE INDEX "idx_profile_edit_logs_org" ON "public"."profile_edit_logs" USING "btree" ("org_id");



CREATE INDEX "idx_profile_edit_logs_profile" ON "public"."profile_edit_logs" USING "btree" ("profile_id", "created_at" DESC);



CREATE INDEX "idx_profiles_admin_roles" ON "public"."profiles" USING "gin" ("admin_roles");



CREATE INDEX "idx_profiles_email" ON "public"."profiles" USING "btree" ("email");



CREATE INDEX "idx_profiles_first_name" ON "public"."profiles" USING "btree" ("first_name");



CREATE INDEX "idx_profiles_is_developer" ON "public"."profiles" USING "btree" ("is_developer") WHERE ("is_developer" = true);



CREATE INDEX "idx_profiles_last_name" ON "public"."profiles" USING "btree" ("last_name");



CREATE INDEX "idx_profiles_onesignal_id" ON "public"."profiles" USING "btree" ("onesignal_subscription_id") WHERE ("onesignal_subscription_id" IS NOT NULL);



CREATE INDEX "idx_profiles_org" ON "public"."profiles" USING "btree" ("org_id");



CREATE INDEX "idx_profiles_referred_by" ON "public"."profiles" USING "btree" ("referred_by_user_id");



CREATE INDEX "idx_profiles_role" ON "public"."profiles" USING "btree" ("role");



CREATE INDEX "idx_profiles_shift_capabilities" ON "public"."profiles" USING "gin" ("shift_capabilities");



CREATE INDEX "idx_profiles_status" ON "public"."profiles" USING "btree" ("status");



CREATE INDEX "idx_push_logs_campaign" ON "public"."push_logs" USING "btree" ("campaign_id");



CREATE INDEX "idx_push_logs_org" ON "public"."push_logs" USING "btree" ("org_id");



CREATE INDEX "idx_push_logs_sent_at" ON "public"."push_logs" USING "btree" ("sent_at");



CREATE INDEX "idx_push_queue_campaign" ON "public"."push_queue" USING "btree" ("campaign_id");



CREATE INDEX "idx_push_queue_org" ON "public"."push_queue" USING "btree" ("org_id");



CREATE INDEX "idx_push_queue_platform" ON "public"."push_queue" USING "btree" ("platform");



CREATE INDEX "idx_push_queue_status" ON "public"."push_queue" USING "btree" ("status") WHERE ("status" = 'pending'::"text");



CREATE INDEX "idx_push_queue_user" ON "public"."push_queue" USING "btree" ("user_id");



CREATE INDEX "idx_push_settings_org" ON "public"."push_settings" USING "btree" ("org_id");



CREATE INDEX "idx_sap_allocations_org" ON "public"."sap_allocations" USING "btree" ("org_id");



CREATE INDEX "idx_sap_assignments_org" ON "public"."sap_assignments" USING "btree" ("org_id");



CREATE UNIQUE INDEX "idx_sap_assignments_sap_number" ON "public"."sap_assignments" USING "btree" ("sap_number") WHERE ("sap_number" IS NOT NULL);



CREATE INDEX "idx_sap_assignments_user" ON "public"."sap_assignments" USING "btree" ("user_id");



CREATE INDEX "idx_sap_assignments_year" ON "public"."sap_assignments" USING "btree" ("year");



CREATE INDEX "idx_sap_day_allocations_org" ON "public"."sap_day_allocations" USING "btree" ("org_id");



CREATE INDEX "idx_sap_day_allocations_year" ON "public"."sap_day_allocations" USING "btree" ("year");



CREATE INDEX "idx_scholarships_discount_code" ON "public"."scholarships" USING "btree" ("discount_code_id");



CREATE INDEX "idx_scholarships_org" ON "public"."scholarships" USING "btree" ("org_id");



CREATE INDEX "idx_scholarships_promo_code" ON "public"."scholarships" USING "btree" ("promo_code");



CREATE INDEX "idx_scholarships_status" ON "public"."scholarships" USING "btree" ("status");



CREATE INDEX "idx_scholarships_user" ON "public"."scholarships" USING "btree" ("user_id");



CREATE INDEX "idx_scholarships_year" ON "public"."scholarships" USING "btree" ("year");



CREATE INDEX "idx_shelter_assignments_org" ON "public"."shelter_assignments" USING "btree" ("org_id");



CREATE INDEX "idx_shelter_assignments_shelter" ON "public"."shelter_assignments" USING "btree" ("shelter_id");



CREATE INDEX "idx_shelter_assignments_user" ON "public"."shelter_assignments" USING "btree" ("user_id");



CREATE INDEX "idx_shelters_org" ON "public"."shelters" USING "btree" ("org_id");



CREATE INDEX "idx_shelters_owner" ON "public"."shelters" USING "btree" ("owner_user_id");



CREATE INDEX "idx_shelters_rv_dues_payer" ON "public"."shelters" USING "btree" ("rv_dues_payer_user_id") WHERE ("rv_dues_payer_user_id" IS NOT NULL);



CREATE INDEX "idx_shelters_year" ON "public"."shelters" USING "btree" ("year");



CREATE INDEX "idx_shift_signups_org" ON "public"."shift_signups" USING "btree" ("org_id");



CREATE INDEX "idx_shift_signups_role" ON "public"."shift_signups" USING "btree" ("role");



CREATE INDEX "idx_shift_signups_shift" ON "public"."shift_signups" USING "btree" ("shift_id");



CREATE INDEX "idx_shift_signups_signed_up_by" ON "public"."shift_signups" USING "btree" ("signed_up_by_user_id");



CREATE INDEX "idx_shift_signups_user" ON "public"."shift_signups" USING "btree" ("user_id");



CREATE INDEX "idx_shift_types_org" ON "public"."shift_types" USING "btree" ("org_id");



CREATE INDEX "idx_shifts_date" ON "public"."shifts" USING "btree" ("shift_date");



CREATE INDEX "idx_shifts_org" ON "public"."shifts" USING "btree" ("org_id");



CREATE INDEX "idx_shifts_published" ON "public"."shifts" USING "btree" ("is_published") WHERE ("is_published" = true);



CREATE INDEX "idx_shifts_shift_type" ON "public"."shifts" USING "btree" ("shift_type_id");



CREATE INDEX "idx_shifts_year" ON "public"."shifts" USING "btree" ("year");



CREATE INDEX "idx_task_comments_org" ON "public"."task_comments" USING "btree" ("org_id");



CREATE INDEX "idx_task_comments_task" ON "public"."task_comments" USING "btree" ("task_id");



CREATE INDEX "idx_task_comments_user" ON "public"."task_comments" USING "btree" ("user_id");



CREATE INDEX "idx_tasks_assignee" ON "public"."tasks" USING "btree" ("assignee_id");



CREATE INDEX "idx_tasks_completed_by" ON "public"."tasks" USING "btree" ("completed_by");



CREATE INDEX "idx_tasks_due_date" ON "public"."tasks" USING "btree" ("due_date");



CREATE INDEX "idx_tasks_min_people" ON "public"."tasks" USING "btree" ("min_people_required") WHERE ("min_people_required" > 1);



CREATE INDEX "idx_tasks_org" ON "public"."tasks" USING "btree" ("org_id");



CREATE INDEX "idx_tasks_parent" ON "public"."tasks" USING "btree" ("parent_task_id");



CREATE INDEX "idx_tasks_phase" ON "public"."tasks" USING "btree" ("phase");



CREATE INDEX "idx_tasks_status" ON "public"."tasks" USING "btree" ("status");



CREATE INDEX "idx_tasks_team" ON "public"."tasks" USING "btree" ("team");



CREATE INDEX "idx_tasks_year" ON "public"."tasks" USING "btree" ("year");



CREATE INDEX "idx_vendor_payments_due_date" ON "public"."vendor_payments" USING "btree" ("due_date");



CREATE INDEX "idx_vendor_payments_org" ON "public"."vendor_payments" USING "btree" ("org_id");



CREATE INDEX "idx_vendor_payments_status" ON "public"."vendor_payments" USING "btree" ("status");



CREATE INDEX "idx_vendor_payments_vendor_id" ON "public"."vendor_payments" USING "btree" ("vendor_id");



CREATE INDEX "idx_vendor_quotes_org" ON "public"."vendor_quotes" USING "btree" ("org_id");



CREATE INDEX "idx_vendor_quotes_vendor_id" ON "public"."vendor_quotes" USING "btree" ("vendor_id");



CREATE INDEX "idx_vendor_quotes_year" ON "public"."vendor_quotes" USING "btree" ("year");



CREATE INDEX "idx_vendors_org" ON "public"."vendors" USING "btree" ("org_id");



CREATE INDEX "idx_vendors_service_type" ON "public"."vendors" USING "btree" ("service_type");



CREATE INDEX "idx_vendors_year" ON "public"."vendors" USING "btree" ("year");



CREATE INDEX "idx_waiver_templates_category" ON "public"."waiver_templates" USING "btree" ("category");



CREATE INDEX "idx_waiver_templates_org" ON "public"."waiver_templates" USING "btree" ("org_id");



CREATE INDEX "idx_webhook_logs_created" ON "public"."webhook_logs" USING "btree" ("created_at");



CREATE INDEX "idx_webhook_logs_org" ON "public"."webhook_logs" USING "btree" ("org_id");



CREATE INDEX "idx_webhook_logs_provider" ON "public"."webhook_logs" USING "btree" ("provider");



CREATE INDEX "idx_webhook_logs_status" ON "public"."webhook_logs" USING "btree" ("processing_status");



CREATE UNIQUE INDEX "org_content_org_id_key_key" ON "public"."org_content" USING "btree" ("org_id", "key");



CREATE UNIQUE INDEX "org_integrations_org_provider_key" ON "public"."org_integrations" USING "btree" (COALESCE("org_id", '00000000-0000-0000-0000-000000000000'::"uuid"), "provider");



CREATE UNIQUE INDEX "organizations_clerk_org_id_key" ON "public"."organizations" USING "btree" ("clerk_org_id");



CREATE UNIQUE INDEX "organizations_custom_domain_key" ON "public"."organizations" USING "btree" ("custom_domain");



CREATE UNIQUE INDEX "organizations_slug_key" ON "public"."organizations" USING "btree" ("slug");



CREATE UNIQUE INDEX "profiles_clerk_user_id_org_id_key" ON "public"."profiles" USING "btree" ("clerk_user_id", "org_id");



CREATE OR REPLACE VIEW "public"."shift_details" AS
 SELECT "s"."id",
    "s"."shift_date",
    "s"."start_time",
    "s"."end_time",
    "s"."max_slots",
    "s"."notes",
    "s"."year",
    "st"."id" AS "shift_type_id",
    "st"."name" AS "shift_type_name",
    "st"."description" AS "shift_type_description",
    "st"."duration_hours",
    "count"("ss"."id") FILTER (WHERE ("ss"."status" <> 'cancelled'::"text")) AS "current_signups",
    ("s"."max_slots" - "count"("ss"."id") FILTER (WHERE ("ss"."status" <> 'cancelled'::"text"))) AS "available_slots"
   FROM (("public"."shifts" "s"
     JOIN "public"."shift_types" "st" ON (("s"."shift_type_id" = "st"."id")))
     LEFT JOIN "public"."shift_signups" "ss" ON (("s"."id" = "ss"."shift_id")))
  GROUP BY "s"."id", "st"."id";



ALTER TABLE ONLY "public"."account_merge_logs"
    ADD CONSTRAINT "account_merge_logs_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."account_merge_logs"
    ADD CONSTRAINT "account_merge_logs_merged_by_fkey" FOREIGN KEY ("merged_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."account_merge_logs"
    ADD CONSTRAINT "account_merge_logs_primary_profile_id_fkey" FOREIGN KEY ("primary_profile_id") REFERENCES "public"."profiles"("id");



ALTER TABLE ONLY "public"."admin_google_tokens"
    ADD CONSTRAINT "admin_google_tokens_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."admin_team_members"
    ADD CONSTRAINT "admin_team_members_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."admin_team_members"
    ADD CONSTRAINT "admin_team_members_team_id_fkey" FOREIGN KEY ("team_id") REFERENCES "public"."admin_teams"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."admin_team_members"
    ADD CONSTRAINT "admin_team_members_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id");



ALTER TABLE ONLY "public"."admin_teams"
    ADD CONSTRAINT "admin_teams_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."application_audit_logs"
    ADD CONSTRAINT "application_audit_logs_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."application_audit_logs"
    ADD CONSTRAINT "application_audit_logs_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."application_messages"
    ADD CONSTRAINT "application_messages_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."application_messages"
    ADD CONSTRAINT "application_messages_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."applications"
    ADD CONSTRAINT "applications_assigned_interviewer_id_fkey" FOREIGN KEY ("assigned_interviewer_id") REFERENCES "public"."profiles"("id");



ALTER TABLE ONLY "public"."applications"
    ADD CONSTRAINT "applications_decision_made_by_user_id_fkey" FOREIGN KEY ("decision_made_by_user_id") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."applications"
    ADD CONSTRAINT "applications_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."applications"
    ADD CONSTRAINT "applications_referred_by_user_id_fkey" FOREIGN KEY ("referred_by_user_id") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."applications"
    ADD CONSTRAINT "applications_reviewed_by_user_id_fkey" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."applications"
    ADD CONSTRAINT "applications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."availability_overrides"
    ADD CONSTRAINT "availability_overrides_interviewer_id_fkey" FOREIGN KEY ("interviewer_id") REFERENCES "public"."interviewers"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."availability_overrides"
    ADD CONSTRAINT "availability_overrides_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."bike_inventory"
    ADD CONSTRAINT "bike_inventory_current_renter_id_fkey" FOREIGN KEY ("current_renter_id") REFERENCES "public"."profiles"("id");



ALTER TABLE ONLY "public"."bike_inventory"
    ADD CONSTRAINT "bike_inventory_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."bike_inventory"
    ADD CONSTRAINT "bike_inventory_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "public"."profiles"("id");



ALTER TABLE ONLY "public"."bike_inventory"
    ADD CONSTRAINT "bike_inventory_type_id_fkey" FOREIGN KEY ("type_id") REFERENCES "public"."bike_types"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."bike_rentals"
    ADD CONSTRAINT "bike_rentals_bike_id_fkey" FOREIGN KEY ("bike_id") REFERENCES "public"."bike_inventory"("id");



ALTER TABLE ONLY "public"."bike_rentals"
    ADD CONSTRAINT "bike_rentals_checked_out_by_fkey" FOREIGN KEY ("checked_out_by") REFERENCES "public"."profiles"("id");



ALTER TABLE ONLY "public"."bike_rentals"
    ADD CONSTRAINT "bike_rentals_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."bike_rentals"
    ADD CONSTRAINT "bike_rentals_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."bike_rentals"
    ADD CONSTRAINT "bike_rentals_returned_to_fkey" FOREIGN KEY ("returned_to") REFERENCES "public"."profiles"("id");



ALTER TABLE ONLY "public"."bike_rentals"
    ADD CONSTRAINT "bike_rentals_type_id_fkey" FOREIGN KEY ("type_id") REFERENCES "public"."bike_types"("id");



ALTER TABLE ONLY "public"."bike_rentals"
    ADD CONSTRAINT "bike_rentals_waiver_document_id_fkey" FOREIGN KEY ("waiver_document_id") REFERENCES "public"."documents"("id");



ALTER TABLE ONLY "public"."bike_types"
    ADD CONSTRAINT "bike_types_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."booking_links"
    ADD CONSTRAINT "booking_links_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."budget_items"
    ADD CONSTRAINT "budget_items_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."budget_items"
    ADD CONSTRAINT "budget_items_vendor_id_fkey" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."camp_settings"
    ADD CONSTRAINT "camp_settings_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."camp_years"
    ADD CONSTRAINT "camp_years_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."camp_years"
    ADD CONSTRAINT "camp_years_rolled_from_year_fkey" FOREIGN KEY ("rolled_from_year") REFERENCES "public"."camp_years"("year");



ALTER TABLE ONLY "public"."checkin_log"
    ADD CONSTRAINT "checkin_log_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."checkin_log"
    ADD CONSTRAINT "checkin_log_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id");



ALTER TABLE ONLY "public"."checklist_categories"
    ADD CONSTRAINT "checklist_categories_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."checklist_items"
    ADD CONSTRAINT "checklist_items_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "public"."checklist_categories"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."checklist_items"
    ADD CONSTRAINT "checklist_items_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."device_tokens"
    ADD CONSTRAINT "device_tokens_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."discount_codes"
    ADD CONSTRAINT "discount_codes_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."discounts_applied"
    ADD CONSTRAINT "discounts_applied_applied_by_fkey" FOREIGN KEY ("applied_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."discounts_applied"
    ADD CONSTRAINT "discounts_applied_discount_code_id_fkey" FOREIGN KEY ("discount_code_id") REFERENCES "public"."discount_codes"("id");



ALTER TABLE ONLY "public"."discounts_applied"
    ADD CONSTRAINT "discounts_applied_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."discounts_applied"
    ADD CONSTRAINT "discounts_applied_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."dismissed_duplicates"
    ADD CONSTRAINT "dismissed_duplicates_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."dismissed_duplicates"
    ADD CONSTRAINT "dismissed_duplicates_dismissed_by_fkey" FOREIGN KEY ("dismissed_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."document_reminders"
    ADD CONSTRAINT "document_reminders_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."document_reminders"
    ADD CONSTRAINT "document_reminders_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."document_reminders"
    ADD CONSTRAINT "document_reminders_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."document_signatures"
    ADD CONSTRAINT "document_signatures_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."document_signatures"
    ADD CONSTRAINT "document_signatures_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."document_signatures"
    ADD CONSTRAINT "document_signatures_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."documents"
    ADD CONSTRAINT "documents_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."dues_payments"
    ADD CONSTRAINT "dues_payments_fee_tier_id_fkey" FOREIGN KEY ("fee_tier_id") REFERENCES "public"."fee_tiers"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."dues_payments"
    ADD CONSTRAINT "dues_payments_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."dues_payments"
    ADD CONSTRAINT "dues_payments_paid_by_user_id_fkey" FOREIGN KEY ("paid_by_user_id") REFERENCES "public"."profiles"("id");



ALTER TABLE ONLY "public"."email_broadcast_recipients"
    ADD CONSTRAINT "email_broadcast_recipients_broadcast_id_fkey" FOREIGN KEY ("broadcast_id") REFERENCES "public"."email_broadcasts"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."email_broadcast_recipients"
    ADD CONSTRAINT "email_broadcast_recipients_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."email_broadcast_recipients"
    ADD CONSTRAINT "email_broadcast_recipients_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id");



ALTER TABLE ONLY "public"."email_broadcasts"
    ADD CONSTRAINT "email_broadcasts_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."email_broadcasts"
    ADD CONSTRAINT "email_broadcasts_sent_by_fkey" FOREIGN KEY ("sent_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."email_logs"
    ADD CONSTRAINT "email_logs_broadcast_id_fkey" FOREIGN KEY ("broadcast_id") REFERENCES "public"."email_broadcasts"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."email_logs"
    ADD CONSTRAINT "email_logs_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."email_logs"
    ADD CONSTRAINT "email_logs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."email_templates"
    ADD CONSTRAINT "email_templates_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."email_templates"
    ADD CONSTRAINT "email_templates_updated_by_profiles_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."fee_assignments"
    ADD CONSTRAINT "fee_assignments_assigned_by_fkey" FOREIGN KEY ("assigned_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."fee_assignments"
    ADD CONSTRAINT "fee_assignments_fee_tier_id_fkey" FOREIGN KEY ("fee_tier_id") REFERENCES "public"."fee_tiers"("id");



ALTER TABLE ONLY "public"."fee_assignments"
    ADD CONSTRAINT "fee_assignments_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."fee_assignments"
    ADD CONSTRAINT "fee_assignments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."fee_tiers"
    ADD CONSTRAINT "fee_tiers_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."givebutter_widgets"
    ADD CONSTRAINT "givebutter_widgets_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."important_dates"
    ADD CONSTRAINT "important_dates_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."interview_bookings"
    ADD CONSTRAINT "interview_bookings_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."interview_bookings"
    ADD CONSTRAINT "interview_bookings_booking_link_id_fkey" FOREIGN KEY ("booking_link_id") REFERENCES "public"."booking_links"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."interview_bookings"
    ADD CONSTRAINT "interview_bookings_interviewer_id_fkey" FOREIGN KEY ("interviewer_id") REFERENCES "public"."interviewers"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."interview_bookings"
    ADD CONSTRAINT "interview_bookings_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."interviewer_availability"
    ADD CONSTRAINT "interviewer_availability_interviewer_id_fkey" FOREIGN KEY ("interviewer_id") REFERENCES "public"."interviewers"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."interviewer_availability"
    ADD CONSTRAINT "interviewer_availability_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."interviewers"
    ADD CONSTRAINT "interviewers_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."interviewers"
    ADD CONSTRAINT "interviewers_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."inventory_audit_logs"
    ADD CONSTRAINT "inventory_audit_logs_audited_by_fkey" FOREIGN KEY ("audited_by") REFERENCES "public"."profiles"("id");



ALTER TABLE ONLY "public"."inventory_audit_logs"
    ADD CONSTRAINT "inventory_audit_logs_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "public"."inventory_items"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."inventory_audit_logs"
    ADD CONSTRAINT "inventory_audit_logs_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."inventory_items"
    ADD CONSTRAINT "inventory_items_audited_by_fkey" FOREIGN KEY ("audited_by") REFERENCES "public"."profiles"("id");



ALTER TABLE ONLY "public"."inventory_items"
    ADD CONSTRAINT "inventory_items_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."inventory_transactions"
    ADD CONSTRAINT "inventory_transactions_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "public"."inventory_items"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."inventory_transactions"
    ADD CONSTRAINT "inventory_transactions_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."inventory_transactions"
    ADD CONSTRAINT "inventory_transactions_performed_by_fkey" FOREIGN KEY ("performed_by") REFERENCES "public"."profiles"("id");



ALTER TABLE ONLY "public"."kitchen_daily_notes"
    ADD CONSTRAINT "kitchen_daily_notes_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id");



ALTER TABLE ONLY "public"."kitchen_daily_notes"
    ADD CONSTRAINT "kitchen_daily_notes_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."meeting_date_options"
    ADD CONSTRAINT "meeting_date_options_meeting_id_fkey" FOREIGN KEY ("meeting_id") REFERENCES "public"."meetings"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."meeting_date_options"
    ADD CONSTRAINT "meeting_date_options_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."meeting_rsvps"
    ADD CONSTRAINT "meeting_rsvps_date_option_id_fkey" FOREIGN KEY ("date_option_id") REFERENCES "public"."meeting_date_options"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."meeting_rsvps"
    ADD CONSTRAINT "meeting_rsvps_meeting_id_fkey" FOREIGN KEY ("meeting_id") REFERENCES "public"."meetings"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."meeting_rsvps"
    ADD CONSTRAINT "meeting_rsvps_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."meeting_rsvps"
    ADD CONSTRAINT "meeting_rsvps_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."meetings"
    ADD CONSTRAINT "meetings_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id");



ALTER TABLE ONLY "public"."meetings"
    ADD CONSTRAINT "meetings_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."member_camp_years"
    ADD CONSTRAINT "member_camp_years_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."member_camp_years"
    ADD CONSTRAINT "member_camp_years_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."member_checklist_progress"
    ADD CONSTRAINT "member_checklist_progress_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "public"."checklist_items"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."member_checklist_progress"
    ADD CONSTRAINT "member_checklist_progress_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."member_checklist_progress"
    ADD CONSTRAINT "member_checklist_progress_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."member_custom_checklist_items"
    ADD CONSTRAINT "member_custom_checklist_items_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "public"."checklist_categories"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."member_custom_checklist_items"
    ADD CONSTRAINT "member_custom_checklist_items_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."member_custom_checklist_items"
    ADD CONSTRAINT "member_custom_checklist_items_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."member_custom_packing_items"
    ADD CONSTRAINT "member_custom_packing_items_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "public"."packing_list_categories"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."member_custom_packing_items"
    ADD CONSTRAINT "member_custom_packing_items_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."member_custom_packing_items"
    ADD CONSTRAINT "member_custom_packing_items_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."member_packing_items"
    ADD CONSTRAINT "member_packing_items_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "public"."packing_list_items"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."member_packing_items"
    ADD CONSTRAINT "member_packing_items_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."member_packing_items"
    ADD CONSTRAINT "member_packing_items_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."member_tag_assignments"
    ADD CONSTRAINT "member_tag_assignments_assigned_by_fkey" FOREIGN KEY ("assigned_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."member_tag_assignments"
    ADD CONSTRAINT "member_tag_assignments_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."member_tag_assignments"
    ADD CONSTRAINT "member_tag_assignments_tag_id_fkey" FOREIGN KEY ("tag_id") REFERENCES "public"."member_tags"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."member_tag_assignments"
    ADD CONSTRAINT "member_tag_assignments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."member_tags"
    ADD CONSTRAINT "member_tags_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."menu_ingredients"
    ADD CONSTRAINT "menu_ingredients_menu_item_id_fkey" FOREIGN KEY ("menu_item_id") REFERENCES "public"."menu_items"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."menu_ingredients"
    ADD CONSTRAINT "menu_ingredients_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."menu_items"
    ADD CONSTRAINT "menu_items_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id");



ALTER TABLE ONLY "public"."menu_items"
    ADD CONSTRAINT "menu_items_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."notification_log"
    ADD CONSTRAINT "notification_log_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."org_abilities"
    ADD CONSTRAINT "org_abilities_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."org_content"
    ADD CONSTRAINT "org_content_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."org_content"
    ADD CONSTRAINT "org_content_updated_by_profiles_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."org_integrations"
    ADD CONSTRAINT "org_integrations_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."packing_list_categories"
    ADD CONSTRAINT "packing_list_categories_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."packing_list_items"
    ADD CONSTRAINT "packing_list_items_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "public"."packing_list_categories"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."packing_list_items"
    ADD CONSTRAINT "packing_list_items_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."dues_payments"
    ADD CONSTRAINT "payment_line_items_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "public"."payments"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."dues_payments"
    ADD CONSTRAINT "payment_line_items_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."payments"
    ADD CONSTRAINT "payments_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."payments"
    ADD CONSTRAINT "payments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."phone_verifications"
    ADD CONSTRAINT "phone_verifications_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."phone_verifications"
    ADD CONSTRAINT "phone_verifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."playa_resources"
    ADD CONSTRAINT "playa_resources_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."pricing_windows"
    ADD CONSTRAINT "pricing_windows_fee_tier_id_fkey" FOREIGN KEY ("fee_tier_id") REFERENCES "public"."fee_tiers"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."pricing_windows"
    ADD CONSTRAINT "pricing_windows_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."profile_edit_logs"
    ADD CONSTRAINT "profile_edit_logs_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."profile_edit_logs"
    ADD CONSTRAINT "profile_edit_logs_profile_id_fkey" FOREIGN KEY ("profile_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."profiles"
    ADD CONSTRAINT "profiles_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."profiles"
    ADD CONSTRAINT "profiles_referred_by_user_id_fkey" FOREIGN KEY ("referred_by_user_id") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."push_logs"
    ADD CONSTRAINT "push_logs_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."push_queue"
    ADD CONSTRAINT "push_queue_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."push_settings"
    ADD CONSTRAINT "push_settings_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."sap_allocations"
    ADD CONSTRAINT "sap_allocations_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."sap_assignments"
    ADD CONSTRAINT "sap_assignments_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."sap_assignments"
    ADD CONSTRAINT "sap_assignments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."sap_day_allocations"
    ADD CONSTRAINT "sap_day_allocations_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."scholarships"
    ADD CONSTRAINT "scholarships_discount_code_id_fkey" FOREIGN KEY ("discount_code_id") REFERENCES "public"."discount_codes"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."scholarships"
    ADD CONSTRAINT "scholarships_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."scholarships"
    ADD CONSTRAINT "scholarships_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."shelter_assignments"
    ADD CONSTRAINT "shelter_assignments_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."shelter_assignments"
    ADD CONSTRAINT "shelter_assignments_shelter_id_fkey" FOREIGN KEY ("shelter_id") REFERENCES "public"."shelters"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."shelter_assignments"
    ADD CONSTRAINT "shelter_assignments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."shelters"
    ADD CONSTRAINT "shelters_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."shelters"
    ADD CONSTRAINT "shelters_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."shelters"
    ADD CONSTRAINT "shelters_rv_dues_payer_user_id_fkey" FOREIGN KEY ("rv_dues_payer_user_id") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."shift_signups"
    ADD CONSTRAINT "shift_signups_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."shift_signups"
    ADD CONSTRAINT "shift_signups_shift_id_fkey" FOREIGN KEY ("shift_id") REFERENCES "public"."shifts"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."shift_signups"
    ADD CONSTRAINT "shift_signups_signed_up_by_user_id_fkey" FOREIGN KEY ("signed_up_by_user_id") REFERENCES "public"."profiles"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."shift_signups"
    ADD CONSTRAINT "shift_signups_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."shift_types"
    ADD CONSTRAINT "shift_types_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."shifts"
    ADD CONSTRAINT "shifts_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."shifts"
    ADD CONSTRAINT "shifts_shift_type_id_fkey" FOREIGN KEY ("shift_type_id") REFERENCES "public"."shift_types"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."task_comments"
    ADD CONSTRAINT "task_comments_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."task_comments"
    ADD CONSTRAINT "task_comments_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "public"."tasks"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."task_comments"
    ADD CONSTRAINT "task_comments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id");



ALTER TABLE ONLY "public"."tasks"
    ADD CONSTRAINT "tasks_assignee_id_fkey" FOREIGN KEY ("assignee_id") REFERENCES "public"."profiles"("id");



ALTER TABLE ONLY "public"."tasks"
    ADD CONSTRAINT "tasks_completed_by_fkey" FOREIGN KEY ("completed_by") REFERENCES "public"."profiles"("id");



ALTER TABLE ONLY "public"."tasks"
    ADD CONSTRAINT "tasks_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."tasks"
    ADD CONSTRAINT "tasks_parent_task_id_fkey" FOREIGN KEY ("parent_task_id") REFERENCES "public"."tasks"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."vendor_payments"
    ADD CONSTRAINT "vendor_payments_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."vendor_payments"
    ADD CONSTRAINT "vendor_payments_vendor_id_fkey" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."vendor_quotes"
    ADD CONSTRAINT "vendor_quotes_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."vendor_quotes"
    ADD CONSTRAINT "vendor_quotes_vendor_id_fkey" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."vendors"
    ADD CONSTRAINT "vendors_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."waiver_templates"
    ADD CONSTRAINT "waiver_templates_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



ALTER TABLE ONLY "public"."webhook_logs"
    ADD CONSTRAINT "webhook_logs_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id");



CREATE POLICY "Admins can delete dismissed duplicates" ON "public"."dismissed_duplicates" FOR DELETE USING (("dismissed_duplicates"."org_id" = ((("auth"."jwt"() -> 'publicMetadata'::"text") ->> 'orgId'::"text"))::"uuid") AND (EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."clerk_user_id" = ("auth"."jwt"() ->> 'sub'::"text")) AND ("p"."org_id" = ((("auth"."jwt"() -> 'publicMetadata'::"text") ->> 'orgId'::"text"))::"uuid") AND ("p"."role" = ANY (ARRAY['admin'::"text", 'super_admin'::"text"]))))));



CREATE POLICY "Admins can insert dismissed duplicates" ON "public"."dismissed_duplicates" FOR INSERT WITH CHECK (("dismissed_duplicates"."org_id" = ((("auth"."jwt"() -> 'publicMetadata'::"text") ->> 'orgId'::"text"))::"uuid") AND (EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."clerk_user_id" = ("auth"."jwt"() ->> 'sub'::"text")) AND ("p"."org_id" = ((("auth"."jwt"() -> 'publicMetadata'::"text") ->> 'orgId'::"text"))::"uuid") AND ("p"."role" = ANY (ARRAY['admin'::"text", 'super_admin'::"text"]))))));



CREATE POLICY "Admins can read dismissed duplicates" ON "public"."dismissed_duplicates" FOR SELECT USING (("dismissed_duplicates"."org_id" = ((("auth"."jwt"() -> 'publicMetadata'::"text") ->> 'orgId'::"text"))::"uuid") AND (EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."clerk_user_id" = ("auth"."jwt"() ->> 'sub'::"text")) AND ("p"."org_id" = ((("auth"."jwt"() -> 'publicMetadata'::"text") ->> 'orgId'::"text"))::"uuid") AND ("p"."role" = ANY (ARRAY['admin'::"text", 'super_admin'::"text"]))))));



CREATE POLICY "Admins can read merge logs" ON "public"."account_merge_logs" FOR SELECT USING (("account_merge_logs"."org_id" = ((("auth"."jwt"() -> 'publicMetadata'::"text") ->> 'orgId'::"text"))::"uuid") AND (EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."clerk_user_id" = ("auth"."jwt"() ->> 'sub'::"text")) AND ("p"."org_id" = ((("auth"."jwt"() -> 'publicMetadata'::"text") ->> 'orgId'::"text"))::"uuid") AND ("p"."role" = ANY (ARRAY['admin'::"text", 'super_admin'::"text"])))))));



-- Service role writes merge logs; this INSERT policy covers client-side admin tooling if needed
CREATE POLICY "Admins can insert merge logs" ON "public"."account_merge_logs" FOR INSERT WITH CHECK (("account_merge_logs"."org_id" = ((("auth"."jwt"() -> 'publicMetadata'::"text") ->> 'orgId'::"text"))::"uuid") AND (EXISTS ( SELECT 1
   FROM "public"."profiles" "p"
  WHERE (("p"."clerk_user_id" = ("auth"."jwt"() ->> 'sub'::"text")) AND ("p"."org_id" = ((("auth"."jwt"() -> 'publicMetadata'::"text") ->> 'orgId'::"text"))::"uuid") AND ("p"."role" = ANY (ARRAY['admin'::"text", 'super_admin'::"text"]))))));

ALTER TABLE "public"."account_merge_logs" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."dismissed_duplicates" ENABLE ROW LEVEL SECURITY;




ALTER PUBLICATION "supabase_realtime" OWNER TO "postgres";





GRANT USAGE ON SCHEMA "public" TO "postgres";
GRANT USAGE ON SCHEMA "public" TO "anon";
GRANT USAGE ON SCHEMA "public" TO "authenticated";
GRANT USAGE ON SCHEMA "public" TO "service_role";
















































































































































































































































































































































REVOKE ALL ON FUNCTION "public"."cron_application_audit"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."cron_application_audit"() TO "anon";
GRANT ALL ON FUNCTION "public"."cron_application_audit"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."cron_application_audit"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."cron_draft_cleanup"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."cron_draft_cleanup"() TO "anon";
GRANT ALL ON FUNCTION "public"."cron_draft_cleanup"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."cron_draft_cleanup"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."cron_stale_bookings"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."cron_stale_bookings"() TO "anon";
GRANT ALL ON FUNCTION "public"."cron_stale_bookings"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."cron_stale_bookings"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."cron_webhook_alerts"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."cron_webhook_alerts"() TO "anon";
GRANT ALL ON FUNCTION "public"."cron_webhook_alerts"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."cron_webhook_alerts"() TO "service_role";



-- get_auth_metadata reads auth.users/auth.identities — restrict to service_role only
REVOKE ALL ON FUNCTION "public"."get_auth_metadata"("user_ids" "uuid"[]) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_auth_metadata"("user_ids" "uuid"[]) TO "service_role";



REVOKE ALL ON FUNCTION "public"."pgmq_delete"("queue_name" "text", "msg_id" bigint) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."pgmq_delete"("queue_name" "text", "msg_id" bigint) TO "anon";
GRANT ALL ON FUNCTION "public"."pgmq_delete"("queue_name" "text", "msg_id" bigint) TO "authenticated";
GRANT ALL ON FUNCTION "public"."pgmq_delete"("queue_name" "text", "msg_id" bigint) TO "service_role";



REVOKE ALL ON FUNCTION "public"."pgmq_metrics"("queue_name" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."pgmq_metrics"("queue_name" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."pgmq_metrics"("queue_name" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."pgmq_metrics"("queue_name" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."pgmq_metrics_all"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."pgmq_metrics_all"() TO "anon";
GRANT ALL ON FUNCTION "public"."pgmq_metrics_all"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."pgmq_metrics_all"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."pgmq_read"("queue_name" "text", "vt" integer, "qty" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."pgmq_read"("queue_name" "text", "vt" integer, "qty" integer) TO "anon";
GRANT ALL ON FUNCTION "public"."pgmq_read"("queue_name" "text", "vt" integer, "qty" integer) TO "authenticated";
GRANT ALL ON FUNCTION "public"."pgmq_read"("queue_name" "text", "vt" integer, "qty" integer) TO "service_role";



REVOKE ALL ON FUNCTION "public"."pgmq_send"("queue_name" "text", "message" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."pgmq_send"("queue_name" "text", "message" "jsonb") TO "anon";
GRANT ALL ON FUNCTION "public"."pgmq_send"("queue_name" "text", "message" "jsonb") TO "authenticated";
GRANT ALL ON FUNCTION "public"."pgmq_send"("queue_name" "text", "message" "jsonb") TO "service_role";



REVOKE ALL ON FUNCTION "public"."process_analytics_queue"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."process_analytics_queue"() TO "anon";
GRANT ALL ON FUNCTION "public"."process_analytics_queue"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."process_analytics_queue"() TO "service_role";



-- transfer_auth_identities updates auth.identities — restrict to service_role only
REVOKE ALL ON FUNCTION "public"."transfer_auth_identities"("source_user_id" "uuid", "target_user_id" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."transfer_auth_identities"("source_user_id" "uuid", "target_user_id" "uuid") TO "service_role";



























GRANT ALL ON TABLE "public"."account_merge_logs" TO "anon";
GRANT ALL ON TABLE "public"."account_merge_logs" TO "authenticated";
GRANT ALL ON TABLE "public"."account_merge_logs" TO "service_role";



GRANT ALL ON TABLE "public"."admin_google_tokens" TO "anon";
GRANT ALL ON TABLE "public"."admin_google_tokens" TO "authenticated";
GRANT ALL ON TABLE "public"."admin_google_tokens" TO "service_role";



GRANT ALL ON TABLE "public"."admin_team_members" TO "anon";
GRANT ALL ON TABLE "public"."admin_team_members" TO "authenticated";
GRANT ALL ON TABLE "public"."admin_team_members" TO "service_role";



GRANT ALL ON TABLE "public"."admin_teams" TO "anon";
GRANT ALL ON TABLE "public"."admin_teams" TO "authenticated";
GRANT ALL ON TABLE "public"."admin_teams" TO "service_role";



GRANT ALL ON TABLE "public"."application_audit_logs" TO "anon";
GRANT ALL ON TABLE "public"."application_audit_logs" TO "authenticated";
GRANT ALL ON TABLE "public"."application_audit_logs" TO "service_role";



GRANT ALL ON TABLE "public"."application_messages" TO "anon";
GRANT ALL ON TABLE "public"."application_messages" TO "authenticated";
GRANT ALL ON TABLE "public"."application_messages" TO "service_role";



GRANT ALL ON TABLE "public"."applications" TO "anon";
GRANT ALL ON TABLE "public"."applications" TO "authenticated";
GRANT ALL ON TABLE "public"."applications" TO "service_role";



GRANT ALL ON TABLE "public"."availability_overrides" TO "anon";
GRANT ALL ON TABLE "public"."availability_overrides" TO "authenticated";
GRANT ALL ON TABLE "public"."availability_overrides" TO "service_role";



GRANT ALL ON TABLE "public"."bike_inventory" TO "anon";
GRANT ALL ON TABLE "public"."bike_inventory" TO "authenticated";
GRANT ALL ON TABLE "public"."bike_inventory" TO "service_role";



GRANT ALL ON TABLE "public"."bike_types" TO "anon";
GRANT ALL ON TABLE "public"."bike_types" TO "authenticated";
GRANT ALL ON TABLE "public"."bike_types" TO "service_role";



GRANT ALL ON TABLE "public"."bike_fleet_availability" TO "anon";
GRANT ALL ON TABLE "public"."bike_fleet_availability" TO "authenticated";
GRANT ALL ON TABLE "public"."bike_fleet_availability" TO "service_role";



GRANT ALL ON TABLE "public"."bike_rentals" TO "anon";
GRANT ALL ON TABLE "public"."bike_rentals" TO "authenticated";
GRANT ALL ON TABLE "public"."bike_rentals" TO "service_role";



GRANT ALL ON TABLE "public"."booking_links" TO "anon";
GRANT ALL ON TABLE "public"."booking_links" TO "authenticated";
GRANT ALL ON TABLE "public"."booking_links" TO "service_role";



GRANT ALL ON TABLE "public"."budget_items" TO "anon";
GRANT ALL ON TABLE "public"."budget_items" TO "authenticated";
GRANT ALL ON TABLE "public"."budget_items" TO "service_role";



GRANT ALL ON TABLE "public"."budget_summary" TO "anon";
GRANT ALL ON TABLE "public"."budget_summary" TO "authenticated";
GRANT ALL ON TABLE "public"."budget_summary" TO "service_role";



GRANT ALL ON TABLE "public"."budget_totals" TO "anon";
GRANT ALL ON TABLE "public"."budget_totals" TO "authenticated";
GRANT ALL ON TABLE "public"."budget_totals" TO "service_role";



GRANT ALL ON TABLE "public"."member_camp_years" TO "anon";
GRANT ALL ON TABLE "public"."member_camp_years" TO "authenticated";
GRANT ALL ON TABLE "public"."member_camp_years" TO "service_role";



GRANT ALL ON TABLE "public"."profiles" TO "anon";
GRANT ALL ON TABLE "public"."profiles" TO "authenticated";
GRANT ALL ON TABLE "public"."profiles" TO "service_role";



GRANT ALL ON TABLE "public"."build_week_headcount" TO "anon";
GRANT ALL ON TABLE "public"."build_week_headcount" TO "authenticated";
GRANT ALL ON TABLE "public"."build_week_headcount" TO "service_role";



GRANT ALL ON TABLE "public"."tasks" TO "anon";
GRANT ALL ON TABLE "public"."tasks" TO "authenticated";
GRANT ALL ON TABLE "public"."tasks" TO "service_role";



GRANT ALL ON TABLE "public"."build_week_tasks_by_day" TO "anon";
GRANT ALL ON TABLE "public"."build_week_tasks_by_day" TO "authenticated";
GRANT ALL ON TABLE "public"."build_week_tasks_by_day" TO "service_role";



GRANT ALL ON TABLE "public"."camp_settings" TO "anon";
GRANT ALL ON TABLE "public"."camp_settings" TO "authenticated";
GRANT ALL ON TABLE "public"."camp_settings" TO "service_role";



GRANT ALL ON TABLE "public"."camp_years" TO "anon";
GRANT ALL ON TABLE "public"."camp_years" TO "authenticated";
GRANT ALL ON TABLE "public"."camp_years" TO "service_role";



GRANT ALL ON TABLE "public"."checkin_log" TO "anon";
GRANT ALL ON TABLE "public"."checkin_log" TO "authenticated";
GRANT ALL ON TABLE "public"."checkin_log" TO "service_role";



GRANT ALL ON TABLE "public"."checklist_categories" TO "anon";
GRANT ALL ON TABLE "public"."checklist_categories" TO "authenticated";
GRANT ALL ON TABLE "public"."checklist_categories" TO "service_role";



GRANT ALL ON TABLE "public"."checklist_items" TO "anon";
GRANT ALL ON TABLE "public"."checklist_items" TO "authenticated";
GRANT ALL ON TABLE "public"."checklist_items" TO "service_role";



GRANT ALL ON TABLE "public"."inventory_items" TO "anon";
GRANT ALL ON TABLE "public"."inventory_items" TO "authenticated";
GRANT ALL ON TABLE "public"."inventory_items" TO "service_role";



GRANT ALL ON TABLE "public"."container_manifest" TO "anon";
GRANT ALL ON TABLE "public"."container_manifest" TO "authenticated";
GRANT ALL ON TABLE "public"."container_manifest" TO "service_role";



GRANT ALL ON TABLE "public"."daily_headcount" TO "anon";
GRANT ALL ON TABLE "public"."daily_headcount" TO "authenticated";
GRANT ALL ON TABLE "public"."daily_headcount" TO "service_role";



GRANT ALL ON TABLE "public"."device_tokens" TO "anon";
GRANT ALL ON TABLE "public"."device_tokens" TO "authenticated";
GRANT ALL ON TABLE "public"."device_tokens" TO "service_role";



GRANT ALL ON TABLE "public"."discount_codes" TO "anon";
GRANT ALL ON TABLE "public"."discount_codes" TO "authenticated";
GRANT ALL ON TABLE "public"."discount_codes" TO "service_role";



GRANT ALL ON TABLE "public"."discounts_applied" TO "anon";
GRANT ALL ON TABLE "public"."discounts_applied" TO "authenticated";
GRANT ALL ON TABLE "public"."discounts_applied" TO "service_role";



GRANT ALL ON TABLE "public"."dismissed_duplicates" TO "anon";
GRANT ALL ON TABLE "public"."dismissed_duplicates" TO "authenticated";
GRANT ALL ON TABLE "public"."dismissed_duplicates" TO "service_role";



GRANT ALL ON TABLE "public"."document_reminders" TO "anon";
GRANT ALL ON TABLE "public"."document_reminders" TO "authenticated";
GRANT ALL ON TABLE "public"."document_reminders" TO "service_role";



GRANT ALL ON TABLE "public"."document_signatures" TO "anon";
GRANT ALL ON TABLE "public"."document_signatures" TO "authenticated";
GRANT ALL ON TABLE "public"."document_signatures" TO "service_role";



GRANT ALL ON TABLE "public"."documents" TO "anon";
GRANT ALL ON TABLE "public"."documents" TO "authenticated";
GRANT ALL ON TABLE "public"."documents" TO "service_role";



GRANT ALL ON TABLE "public"."dues_payments" TO "anon";
GRANT ALL ON TABLE "public"."dues_payments" TO "authenticated";
GRANT ALL ON TABLE "public"."dues_payments" TO "service_role";



GRANT ALL ON TABLE "public"."fee_tiers" TO "anon";
GRANT ALL ON TABLE "public"."fee_tiers" TO "authenticated";
GRANT ALL ON TABLE "public"."fee_tiers" TO "service_role";



GRANT ALL ON TABLE "public"."payments" TO "anon";
GRANT ALL ON TABLE "public"."payments" TO "authenticated";
GRANT ALL ON TABLE "public"."payments" TO "service_role";



GRANT ALL ON TABLE "public"."dues_summary" TO "anon";
GRANT ALL ON TABLE "public"."dues_summary" TO "authenticated";
GRANT ALL ON TABLE "public"."dues_summary" TO "service_role";



GRANT ALL ON TABLE "public"."email_broadcast_recipients" TO "anon";
GRANT ALL ON TABLE "public"."email_broadcast_recipients" TO "authenticated";
GRANT ALL ON TABLE "public"."email_broadcast_recipients" TO "service_role";



GRANT ALL ON TABLE "public"."email_broadcasts" TO "anon";
GRANT ALL ON TABLE "public"."email_broadcasts" TO "authenticated";
GRANT ALL ON TABLE "public"."email_broadcasts" TO "service_role";



GRANT ALL ON TABLE "public"."email_broadcast_stats" TO "anon";
GRANT ALL ON TABLE "public"."email_broadcast_stats" TO "authenticated";
GRANT ALL ON TABLE "public"."email_broadcast_stats" TO "service_role";



GRANT ALL ON TABLE "public"."email_logs" TO "anon";
GRANT ALL ON TABLE "public"."email_logs" TO "authenticated";
GRANT ALL ON TABLE "public"."email_logs" TO "service_role";



GRANT ALL ON TABLE "public"."email_templates" TO "anon";
GRANT ALL ON TABLE "public"."email_templates" TO "authenticated";
GRANT ALL ON TABLE "public"."email_templates" TO "service_role";



GRANT ALL ON TABLE "public"."fee_assignments" TO "anon";
GRANT ALL ON TABLE "public"."fee_assignments" TO "authenticated";
GRANT ALL ON TABLE "public"."fee_assignments" TO "service_role";



GRANT ALL ON TABLE "public"."givebutter_widgets" TO "anon";
GRANT ALL ON TABLE "public"."givebutter_widgets" TO "authenticated";
GRANT ALL ON TABLE "public"."givebutter_widgets" TO "service_role";



GRANT ALL ON TABLE "public"."important_dates" TO "anon";
GRANT ALL ON TABLE "public"."important_dates" TO "authenticated";
GRANT ALL ON TABLE "public"."important_dates" TO "service_role";



GRANT ALL ON TABLE "public"."interview_bookings" TO "anon";
GRANT ALL ON TABLE "public"."interview_bookings" TO "authenticated";
GRANT ALL ON TABLE "public"."interview_bookings" TO "service_role";



GRANT ALL ON TABLE "public"."interviewer_availability" TO "anon";
GRANT ALL ON TABLE "public"."interviewer_availability" TO "authenticated";
GRANT ALL ON TABLE "public"."interviewer_availability" TO "service_role";



GRANT ALL ON TABLE "public"."interviewer_workload" TO "anon";
GRANT ALL ON TABLE "public"."interviewer_workload" TO "authenticated";
GRANT ALL ON TABLE "public"."interviewer_workload" TO "service_role";



GRANT ALL ON TABLE "public"."interviewers" TO "anon";
GRANT ALL ON TABLE "public"."interviewers" TO "authenticated";
GRANT ALL ON TABLE "public"."interviewers" TO "service_role";



GRANT ALL ON TABLE "public"."inventory_audit_logs" TO "anon";
GRANT ALL ON TABLE "public"."inventory_audit_logs" TO "authenticated";
GRANT ALL ON TABLE "public"."inventory_audit_logs" TO "service_role";



GRANT ALL ON TABLE "public"."inventory_by_category" TO "anon";
GRANT ALL ON TABLE "public"."inventory_by_category" TO "authenticated";
GRANT ALL ON TABLE "public"."inventory_by_category" TO "service_role";



GRANT ALL ON TABLE "public"."inventory_by_location" TO "anon";
GRANT ALL ON TABLE "public"."inventory_by_location" TO "authenticated";
GRANT ALL ON TABLE "public"."inventory_by_location" TO "service_role";



GRANT ALL ON TABLE "public"."inventory_shopping_list" TO "anon";
GRANT ALL ON TABLE "public"."inventory_shopping_list" TO "authenticated";
GRANT ALL ON TABLE "public"."inventory_shopping_list" TO "service_role";



GRANT ALL ON TABLE "public"."inventory_transactions" TO "anon";
GRANT ALL ON TABLE "public"."inventory_transactions" TO "authenticated";
GRANT ALL ON TABLE "public"."inventory_transactions" TO "service_role";



GRANT ALL ON TABLE "public"."kitchen_allergy_alerts" TO "anon";
GRANT ALL ON TABLE "public"."kitchen_allergy_alerts" TO "authenticated";
GRANT ALL ON TABLE "public"."kitchen_allergy_alerts" TO "service_role";



GRANT ALL ON TABLE "public"."kitchen_daily_notes" TO "anon";
GRANT ALL ON TABLE "public"."kitchen_daily_notes" TO "authenticated";
GRANT ALL ON TABLE "public"."kitchen_daily_notes" TO "service_role";



GRANT ALL ON TABLE "public"."menu_items" TO "anon";
GRANT ALL ON TABLE "public"."menu_items" TO "authenticated";
GRANT ALL ON TABLE "public"."menu_items" TO "service_role";



GRANT ALL ON TABLE "public"."kitchen_ingredient_needs" TO "anon";
GRANT ALL ON TABLE "public"."kitchen_ingredient_needs" TO "authenticated";
GRANT ALL ON TABLE "public"."kitchen_ingredient_needs" TO "service_role";



GRANT ALL ON TABLE "public"."liability_alerts" TO "anon";
GRANT ALL ON TABLE "public"."liability_alerts" TO "authenticated";
GRANT ALL ON TABLE "public"."liability_alerts" TO "service_role";



GRANT ALL ON TABLE "public"."meeting_date_options" TO "anon";
GRANT ALL ON TABLE "public"."meeting_date_options" TO "authenticated";
GRANT ALL ON TABLE "public"."meeting_date_options" TO "service_role";



GRANT ALL ON TABLE "public"."meeting_rsvps" TO "anon";
GRANT ALL ON TABLE "public"."meeting_rsvps" TO "authenticated";
GRANT ALL ON TABLE "public"."meeting_rsvps" TO "service_role";



GRANT ALL ON TABLE "public"."meetings" TO "anon";
GRANT ALL ON TABLE "public"."meetings" TO "authenticated";
GRANT ALL ON TABLE "public"."meetings" TO "service_role";



GRANT ALL ON TABLE "public"."member_checklist_progress" TO "anon";
GRANT ALL ON TABLE "public"."member_checklist_progress" TO "authenticated";
GRANT ALL ON TABLE "public"."member_checklist_progress" TO "service_role";



GRANT ALL ON TABLE "public"."member_current_year" TO "anon";
GRANT ALL ON TABLE "public"."member_current_year" TO "authenticated";
GRANT ALL ON TABLE "public"."member_current_year" TO "service_role";



GRANT ALL ON TABLE "public"."member_custom_checklist_items" TO "anon";
GRANT ALL ON TABLE "public"."member_custom_checklist_items" TO "authenticated";
GRANT ALL ON TABLE "public"."member_custom_checklist_items" TO "service_role";



GRANT ALL ON TABLE "public"."member_custom_packing_items" TO "anon";
GRANT ALL ON TABLE "public"."member_custom_packing_items" TO "authenticated";
GRANT ALL ON TABLE "public"."member_custom_packing_items" TO "service_role";



GRANT ALL ON TABLE "public"."shelters" TO "anon";
GRANT ALL ON TABLE "public"."shelters" TO "authenticated";
GRANT ALL ON TABLE "public"."shelters" TO "service_role";



GRANT ALL ON TABLE "public"."member_dues_status" TO "anon";
GRANT ALL ON TABLE "public"."member_dues_status" TO "authenticated";
GRANT ALL ON TABLE "public"."member_dues_status" TO "service_role";



GRANT ALL ON TABLE "public"."member_packing_items" TO "anon";
GRANT ALL ON TABLE "public"."member_packing_items" TO "authenticated";
GRANT ALL ON TABLE "public"."member_packing_items" TO "service_role";



GRANT ALL ON TABLE "public"."member_stored_bikes" TO "anon";
GRANT ALL ON TABLE "public"."member_stored_bikes" TO "authenticated";
GRANT ALL ON TABLE "public"."member_stored_bikes" TO "service_role";



GRANT ALL ON TABLE "public"."member_tag_assignments" TO "anon";
GRANT ALL ON TABLE "public"."member_tag_assignments" TO "authenticated";
GRANT ALL ON TABLE "public"."member_tag_assignments" TO "service_role";



GRANT ALL ON TABLE "public"."member_tags" TO "anon";
GRANT ALL ON TABLE "public"."member_tags" TO "authenticated";
GRANT ALL ON TABLE "public"."member_tags" TO "service_role";



GRANT ALL ON TABLE "public"."menu_ingredients" TO "anon";
GRANT ALL ON TABLE "public"."menu_ingredients" TO "authenticated";
GRANT ALL ON TABLE "public"."menu_ingredients" TO "service_role";



GRANT ALL ON TABLE "public"."mob_required_tasks" TO "anon";
GRANT ALL ON TABLE "public"."mob_required_tasks" TO "authenticated";
GRANT ALL ON TABLE "public"."mob_required_tasks" TO "service_role";



GRANT ALL ON TABLE "public"."notification_log" TO "anon";
GRANT ALL ON TABLE "public"."notification_log" TO "authenticated";
GRANT ALL ON TABLE "public"."notification_log" TO "service_role";



GRANT ALL ON TABLE "public"."org_abilities" TO "anon";
GRANT ALL ON TABLE "public"."org_abilities" TO "authenticated";
GRANT ALL ON TABLE "public"."org_abilities" TO "service_role";



GRANT ALL ON TABLE "public"."org_content" TO "anon";
GRANT ALL ON TABLE "public"."org_content" TO "authenticated";
GRANT ALL ON TABLE "public"."org_content" TO "service_role";



GRANT ALL ON TABLE "public"."org_integrations" TO "anon";
GRANT ALL ON TABLE "public"."org_integrations" TO "authenticated";
GRANT ALL ON TABLE "public"."org_integrations" TO "service_role";



GRANT ALL ON TABLE "public"."organizations" TO "anon";
GRANT ALL ON TABLE "public"."organizations" TO "authenticated";
GRANT ALL ON TABLE "public"."organizations" TO "service_role";



GRANT ALL ON TABLE "public"."overdue_tasks" TO "anon";
GRANT ALL ON TABLE "public"."overdue_tasks" TO "authenticated";
GRANT ALL ON TABLE "public"."overdue_tasks" TO "service_role";



GRANT ALL ON TABLE "public"."packing_list_categories" TO "anon";
GRANT ALL ON TABLE "public"."packing_list_categories" TO "authenticated";
GRANT ALL ON TABLE "public"."packing_list_categories" TO "service_role";



GRANT ALL ON TABLE "public"."packing_list_items" TO "anon";
GRANT ALL ON TABLE "public"."packing_list_items" TO "authenticated";
GRANT ALL ON TABLE "public"."packing_list_items" TO "service_role";



GRANT ALL ON TABLE "public"."pg_stat_statements" TO "anon";
GRANT ALL ON TABLE "public"."pg_stat_statements" TO "authenticated";
GRANT ALL ON TABLE "public"."pg_stat_statements" TO "service_role";



GRANT ALL ON TABLE "public"."pg_stat_statements_info" TO "anon";
GRANT ALL ON TABLE "public"."pg_stat_statements_info" TO "authenticated";
GRANT ALL ON TABLE "public"."pg_stat_statements_info" TO "service_role";



GRANT ALL ON TABLE "public"."phone_verifications" TO "anon";
GRANT ALL ON TABLE "public"."phone_verifications" TO "authenticated";
GRANT ALL ON TABLE "public"."phone_verifications" TO "service_role";



GRANT ALL ON TABLE "public"."playa_resources" TO "anon";
GRANT ALL ON TABLE "public"."playa_resources" TO "authenticated";
GRANT ALL ON TABLE "public"."playa_resources" TO "service_role";



GRANT ALL ON TABLE "public"."pricing_windows" TO "anon";
GRANT ALL ON TABLE "public"."pricing_windows" TO "authenticated";
GRANT ALL ON TABLE "public"."pricing_windows" TO "service_role";



GRANT ALL ON TABLE "public"."profile_edit_logs" TO "anon";
GRANT ALL ON TABLE "public"."profile_edit_logs" TO "authenticated";
GRANT ALL ON TABLE "public"."profile_edit_logs" TO "service_role";



GRANT ALL ON TABLE "public"."push_logs" TO "anon";
GRANT ALL ON TABLE "public"."push_logs" TO "authenticated";
GRANT ALL ON TABLE "public"."push_logs" TO "service_role";



GRANT ALL ON TABLE "public"."push_queue" TO "anon";
GRANT ALL ON TABLE "public"."push_queue" TO "authenticated";
GRANT ALL ON TABLE "public"."push_queue" TO "service_role";



GRANT ALL ON TABLE "public"."push_settings" TO "anon";
GRANT ALL ON TABLE "public"."push_settings" TO "authenticated";
GRANT ALL ON TABLE "public"."push_settings" TO "service_role";



GRANT ALL ON TABLE "public"."rv_amperage_totals" TO "anon";
GRANT ALL ON TABLE "public"."rv_amperage_totals" TO "authenticated";
GRANT ALL ON TABLE "public"."rv_amperage_totals" TO "service_role";



GRANT ALL ON TABLE "public"."sap_allocations" TO "anon";
GRANT ALL ON TABLE "public"."sap_allocations" TO "authenticated";
GRANT ALL ON TABLE "public"."sap_allocations" TO "service_role";



GRANT ALL ON TABLE "public"."sap_assignments" TO "anon";
GRANT ALL ON TABLE "public"."sap_assignments" TO "authenticated";
GRANT ALL ON TABLE "public"."sap_assignments" TO "service_role";



GRANT ALL ON TABLE "public"."sap_day_allocations" TO "anon";
GRANT ALL ON TABLE "public"."sap_day_allocations" TO "authenticated";
GRANT ALL ON TABLE "public"."sap_day_allocations" TO "service_role";



GRANT ALL ON TABLE "public"."sap_summary" TO "anon";
GRANT ALL ON TABLE "public"."sap_summary" TO "authenticated";
GRANT ALL ON TABLE "public"."sap_summary" TO "service_role";



GRANT ALL ON TABLE "public"."scholarships" TO "anon";
GRANT ALL ON TABLE "public"."scholarships" TO "authenticated";
GRANT ALL ON TABLE "public"."scholarships" TO "service_role";



GRANT ALL ON TABLE "public"."shelter_assignments" TO "anon";
GRANT ALL ON TABLE "public"."shelter_assignments" TO "authenticated";
GRANT ALL ON TABLE "public"."shelter_assignments" TO "service_role";



GRANT ALL ON TABLE "public"."shelter_occupancy" TO "anon";
GRANT ALL ON TABLE "public"."shelter_occupancy" TO "authenticated";
GRANT ALL ON TABLE "public"."shelter_occupancy" TO "service_role";



GRANT ALL ON TABLE "public"."shelter_type_distribution" TO "anon";
GRANT ALL ON TABLE "public"."shelter_type_distribution" TO "authenticated";
GRANT ALL ON TABLE "public"."shelter_type_distribution" TO "service_role";



GRANT ALL ON TABLE "public"."shift_details" TO "anon";
GRANT ALL ON TABLE "public"."shift_details" TO "authenticated";
GRANT ALL ON TABLE "public"."shift_details" TO "service_role";



GRANT ALL ON TABLE "public"."shift_types" TO "anon";
GRANT ALL ON TABLE "public"."shift_types" TO "authenticated";
GRANT ALL ON TABLE "public"."shift_types" TO "service_role";



GRANT ALL ON TABLE "public"."shifts" TO "anon";
GRANT ALL ON TABLE "public"."shifts" TO "authenticated";
GRANT ALL ON TABLE "public"."shifts" TO "service_role";



GRANT ALL ON TABLE "public"."shift_eligibility_pool" TO "anon";
GRANT ALL ON TABLE "public"."shift_eligibility_pool" TO "authenticated";
GRANT ALL ON TABLE "public"."shift_eligibility_pool" TO "service_role";



GRANT ALL ON TABLE "public"."shift_signups" TO "anon";
GRANT ALL ON TABLE "public"."shift_signups" TO "authenticated";
GRANT ALL ON TABLE "public"."shift_signups" TO "service_role";



GRANT ALL ON TABLE "public"."shift_gap_members" TO "anon";
GRANT ALL ON TABLE "public"."shift_gap_members" TO "authenticated";
GRANT ALL ON TABLE "public"."shift_gap_members" TO "service_role";



GRANT ALL ON TABLE "public"."strike_crew_headcount" TO "anon";
GRANT ALL ON TABLE "public"."strike_crew_headcount" TO "authenticated";
GRANT ALL ON TABLE "public"."strike_crew_headcount" TO "service_role";



GRANT ALL ON TABLE "public"."task_comments" TO "anon";
GRANT ALL ON TABLE "public"."task_comments" TO "authenticated";
GRANT ALL ON TABLE "public"."task_comments" TO "service_role";



GRANT ALL ON TABLE "public"."task_tree" TO "anon";
GRANT ALL ON TABLE "public"."task_tree" TO "authenticated";
GRANT ALL ON TABLE "public"."task_tree" TO "service_role";



GRANT ALL ON TABLE "public"."tasks_by_phase" TO "anon";
GRANT ALL ON TABLE "public"."tasks_by_phase" TO "authenticated";
GRANT ALL ON TABLE "public"."tasks_by_phase" TO "service_role";



GRANT ALL ON TABLE "public"."tasks_by_team" TO "anon";
GRANT ALL ON TABLE "public"."tasks_by_team" TO "authenticated";
GRANT ALL ON TABLE "public"."tasks_by_team" TO "service_role";



GRANT ALL ON TABLE "public"."ticket_gaps" TO "anon";
GRANT ALL ON TABLE "public"."ticket_gaps" TO "authenticated";
GRANT ALL ON TABLE "public"."ticket_gaps" TO "service_role";



GRANT ALL ON TABLE "public"."tshirt_size_totals" TO "anon";
GRANT ALL ON TABLE "public"."tshirt_size_totals" TO "authenticated";
GRANT ALL ON TABLE "public"."tshirt_size_totals" TO "service_role";



GRANT ALL ON TABLE "public"."user_payment_breakdown" TO "anon";
GRANT ALL ON TABLE "public"."user_payment_breakdown" TO "authenticated";
GRANT ALL ON TABLE "public"."user_payment_breakdown" TO "service_role";



GRANT ALL ON TABLE "public"."user_payment_status" TO "anon";
GRANT ALL ON TABLE "public"."user_payment_status" TO "authenticated";
GRANT ALL ON TABLE "public"."user_payment_status" TO "service_role";



GRANT ALL ON TABLE "public"."user_shift_eligibility" TO "anon";
GRANT ALL ON TABLE "public"."user_shift_eligibility" TO "authenticated";
GRANT ALL ON TABLE "public"."user_shift_eligibility" TO "service_role";



GRANT ALL ON TABLE "public"."vendor_payments" TO "anon";
GRANT ALL ON TABLE "public"."vendor_payments" TO "authenticated";
GRANT ALL ON TABLE "public"."vendor_payments" TO "service_role";



GRANT ALL ON TABLE "public"."vendors" TO "anon";
GRANT ALL ON TABLE "public"."vendors" TO "authenticated";
GRANT ALL ON TABLE "public"."vendors" TO "service_role";



GRANT ALL ON TABLE "public"."vendor_payment_summary" TO "anon";
GRANT ALL ON TABLE "public"."vendor_payment_summary" TO "authenticated";
GRANT ALL ON TABLE "public"."vendor_payment_summary" TO "service_role";



GRANT ALL ON TABLE "public"."vendor_quotes" TO "anon";
GRANT ALL ON TABLE "public"."vendor_quotes" TO "authenticated";
GRANT ALL ON TABLE "public"."vendor_quotes" TO "service_role";



GRANT ALL ON TABLE "public"."waiver_templates" TO "anon";
GRANT ALL ON TABLE "public"."waiver_templates" TO "authenticated";
GRANT ALL ON TABLE "public"."waiver_templates" TO "service_role";



GRANT ALL ON TABLE "public"."webhook_logs" TO "anon";
GRANT ALL ON TABLE "public"."webhook_logs" TO "authenticated";
GRANT ALL ON TABLE "public"."webhook_logs" TO "service_role";









ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "service_role";






ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "service_role";






ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "service_role";































drop extension if exists "pg_net";

create extension if not exists "pg_net" with schema "public";


