-- Current sql file was generated after introspecting the database
-- If you want to run this migration please uncomment this code before executing migrations
/*
CREATE TYPE "public"."app_role" AS ENUM('applicant', 'member', 'admin', 'super_admin');--> statement-breakpoint
CREATE TYPE "public"."bike_ownership" AS ENUM('camp_owned', 'member_stored');--> statement-breakpoint
CREATE TYPE "public"."budget_category" AS ENUM('infrastructure', 'kitchen', 'entertainment', 'sanitation', 'power', 'water', 'supplies', 'transportation', 'contingency', 'other');--> statement-breakpoint
CREATE TYPE "public"."dues_type" AS ENUM('base_dues', 'rv_30amp', 'rv_50amp', 'donation', 'other', 'standard_dues', 'supporter_dues', 'patron_dues');--> statement-breakpoint
CREATE TYPE "public"."inventory_category" AS ENUM('infrastructure', 'kitchen', 'power', 'water', 'swag', 'tools', 'safety', 'decor', 'other');--> statement-breakpoint
CREATE TYPE "public"."inventory_condition" AS ENUM('functional', 'needs_repair', 'inaccurate', 'broken');--> statement-breakpoint
CREATE TYPE "public"."inventory_location" AS ENUM('container_b1', 'container_b2', 'container_b3', 'chilly', 'storage_unit', 'personal', 'onsite', 'offsite', 'unknown');--> statement-breakpoint
CREATE TYPE "public"."inventory_usage_category" AS ENUM('general', 'external_gifts', 'medical', 'restricted', 'consumable');--> statement-breakpoint
CREATE TYPE "public"."payment_status" AS ENUM('pending', 'paid', 'overdue', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."scholarship_status" AS ENUM('assigned', 'used', 'expired');--> statement-breakpoint
CREATE TYPE "public"."task_phase" AS ENUM('pre_event', 'build_week', 'burn_week', 'strike');--> statement-breakpoint
CREATE TYPE "public"."task_priority" AS ENUM('low', 'medium', 'high', 'urgent');--> statement-breakpoint
CREATE TYPE "public"."task_status" AS ENUM('not_started', 'in_progress', 'completed', 'blocked', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."task_team" AS ENUM('infrastructure', 'kitchen', 'power', 'water', 'entertainment', 'logistics', 'placement', 'general', 'lounge');--> statement-breakpoint
CREATE TYPE "public"."ticket_status" AS ENUM('have_ticket', 'need_ticket', 'step_enrolled', 'low_income_approved');--> statement-breakpoint
CREATE TYPE "public"."transport_mode" AS ENUM('personal_vehicle', 'rv', 'burner_bus', 'rideshare', 'other', 'burner_air', 'private_plane');--> statement-breakpoint
CREATE TYPE "public"."vendor_service_type" AS ENUM('power', 'water', 'sanitation', 'waste', 'rental', 'food', 'supplies', 'entertainment', 'other');--> statement-breakpoint
CREATE TABLE "applications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"year" integer NOT NULL,
	"why_join" text,
	"burning_man_experience" text,
	"status" text DEFAULT 'pending',
	"submitted_at" timestamp with time zone DEFAULT now(),
	"reviewed_at" timestamp with time zone,
	"interview_scheduled_at" timestamp with time zone,
	"interviewer_notes" jsonb DEFAULT '[]'::jsonb,
	"decision" text,
	"decision_made_at" timestamp with time zone,
	"rejection_reason" text,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now(),
	"how_heard" text,
	"burning_man_before" boolean,
	"shelter_type" text,
	"shelter_mates" text,
	"ticket_status" text,
	"build_availability" text,
	"post_burn_availability" text,
	"agrees_to_principles" boolean DEFAULT false,
	"draft_step" integer,
	"build_available" boolean,
	"strike_available" boolean,
	"build_skills" text,
	"build_arrival" text,
	"strike_departure" text,
	"strike_help" text,
	"user_id" uuid NOT NULL,
	"referred_by_user_id" uuid,
	"reviewed_by_user_id" uuid,
	"decision_made_by_user_id" uuid,
	"assigned_interviewer_id" uuid,
	"interviewed_at" timestamp with time zone,
	"interview_red_flags" jsonb DEFAULT '[]'::jsonb,
	"socials" text,
	"acknowledged_expectations" boolean DEFAULT false,
	CONSTRAINT "applications_user_id_year_key" UNIQUE("year","user_id"),
	CONSTRAINT "applications_decision_check" CHECK (decision = ANY (ARRAY['approved'::text, 'rejected'::text, 'waitlisted'::text])),
	CONSTRAINT "applications_status_check" CHECK (status = ANY (ARRAY['draft'::text, 'pending'::text, 'invite_sent'::text, 'interview_scheduled'::text, 'interviewed'::text, 'approved'::text, 'rejected'::text, 'waitlisted'::text]))
);
--> statement-breakpoint
ALTER TABLE "applications" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "camp_settings" (
	"key" text PRIMARY KEY NOT NULL,
	"value" text NOT NULL,
	"description" text,
	"updated_at" timestamp with time zone DEFAULT now(),
	"updated_by" uuid
);
--> statement-breakpoint
ALTER TABLE "camp_settings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "givebutter_widgets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"category" text NOT NULL,
	"tier_key" text DEFAULT 'default' NOT NULL,
	"widget_id" text NOT NULL,
	"label" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"year" integer DEFAULT EXTRACT(year FROM CURRENT_DATE) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "givebutter_widgets_category_tier_year_unique" UNIQUE("category","tier_key","year"),
	CONSTRAINT "givebutter_widgets_category_check" CHECK (category = ANY (ARRAY['dues'::text, 'rv_addon'::text, 'donation'::text])),
	CONSTRAINT "givebutter_widgets_widget_id_check" CHECK (widget_id ~ '^[a-zA-Z0-9]+$'::text)
);
--> statement-breakpoint
ALTER TABLE "givebutter_widgets" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "summer_camp_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"year" integer DEFAULT EXTRACT(year FROM now()) NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date NOT NULL,
	"location" text,
	"description" text,
	"max_attendees" integer,
	"airbnb_cost_per_person" numeric(10, 2),
	"food_cost_per_person" numeric(10, 2),
	"is_active" boolean DEFAULT true,
	"created_at" timestamp with time zone DEFAULT now(),
	"hero_image_url" text,
	"tagline" text,
	"details_markdown" text,
	"itinerary" jsonb DEFAULT '[]'::jsonb,
	"packing_list" jsonb DEFAULT '[]'::jsonb,
	"directions_url" text,
	"directions_notes" text,
	"group_chat_url" text,
	"registration_deadline" date,
	"available_nights" jsonb DEFAULT '[]'::jsonb,
	"cost_per_night" numeric(10, 2),
	CONSTRAINT "summer_camp_events_year_key" UNIQUE("year")
);
--> statement-breakpoint
ALTER TABLE "summer_camp_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "summer_camp_rsvps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"event_id" uuid NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"dietary_restrictions" text,
	"owes_food" boolean DEFAULT true,
	"amount_paid" numeric(10, 2) DEFAULT '0',
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now(),
	"nights_attending" jsonb DEFAULT '[]'::jsonb,
	"is_day_trip_only" boolean DEFAULT false,
	CONSTRAINT "summer_camp_rsvps_user_id_event_id_key" UNIQUE("user_id","event_id"),
	CONSTRAINT "summer_camp_rsvps_status_check" CHECK (status = ANY (ARRAY['pending'::text, 'confirmed'::text, 'cancelled'::text]))
);
--> statement-breakpoint
ALTER TABLE "summer_camp_rsvps" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "shelter_assignments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"shelter_id" uuid NOT NULL,
	"is_owner" boolean DEFAULT false,
	"status" text DEFAULT 'confirmed',
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now(),
	"user_id" uuid NOT NULL,
	"invited_by" uuid,
	CONSTRAINT "shelter_assignments_shelter_id_user_id_key" UNIQUE("shelter_id","user_id"),
	CONSTRAINT "shelter_assignments_status_check" CHECK (status = ANY (ARRAY['pending'::text, 'confirmed'::text, 'invited'::text, 'declined'::text]))
);
--> statement-breakpoint
ALTER TABLE "shelter_assignments" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "scholarships" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"promo_code" text NOT NULL,
	"discount_amount" numeric(10, 2) NOT NULL,
	"reason" text,
	"status" "scholarship_status" DEFAULT 'assigned' NOT NULL,
	"year" integer NOT NULL,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now(),
	"discount_code_id" uuid,
	CONSTRAINT "unique_scholarship_per_member_year" UNIQUE("user_id","year")
);
--> statement-breakpoint
ALTER TABLE "scholarships" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "camp_years" (
	"year" integer PRIMARY KEY NOT NULL,
	"status" text DEFAULT 'planning' NOT NULL,
	"started_at" timestamp with time zone,
	"finalized_at" timestamp with time zone,
	"rolled_from_year" integer,
	"lessons_learned" text,
	"created_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "camp_years_status_check" CHECK (status = ANY (ARRAY['planning'::text, 'active'::text, 'finalized'::text]))
);
--> statement-breakpoint
ALTER TABLE "camp_years" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "vendor_quotes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"vendor_id" uuid NOT NULL,
	"year" integer NOT NULL,
	"quote_amount" numeric,
	"prior_year_amount" numeric,
	"deadline" date,
	"estimate_received" boolean DEFAULT false,
	"email_sent_at" timestamp with time zone,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "vendor_quotes_vendor_id_year_key" UNIQUE("vendor_id","year")
);
--> statement-breakpoint
ALTER TABLE "vendor_quotes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "checkin_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"checked_in_at" timestamp with time zone DEFAULT now() NOT NULL,
	"checked_out_at" timestamp with time zone,
	"type" text,
	"notes" text,
	CONSTRAINT "checkin_log_type_check" CHECK (type = ANY (ARRAY['placement'::text, 'donation'::text, 'lnt'::text, 'general'::text]))
);
--> statement-breakpoint
ALTER TABLE "checkin_log" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "admin_teams" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"year" integer NOT NULL,
	"description" text,
	"responsibilities" text,
	"created_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
ALTER TABLE "admin_teams" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "admin_team_members" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"team_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role" text DEFAULT 'member',
	"created_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "admin_team_members_team_id_user_id_key" UNIQUE("team_id","user_id"),
	CONSTRAINT "admin_team_members_role_check" CHECK (role = ANY (ARRAY['lead'::text, 'member'::text]))
);
--> statement-breakpoint
ALTER TABLE "admin_team_members" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "shelters" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text,
	"shelter_type" text NOT NULL,
	"rv_length_ft" integer,
	"rv_amperage" integer,
	"max_occupants" integer DEFAULT 1,
	"map_x" integer,
	"map_y" integer,
	"year" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now(),
	"owner_user_id" uuid NOT NULL,
	"shelter_description" text,
	"shelter_length_ft" numeric,
	"shelter_width_ft" numeric,
	"shelter_height_ft" numeric,
	"needs_power" boolean DEFAULT false,
	"needs_pumping" boolean DEFAULT false,
	CONSTRAINT "shelters_rv_amperage_check" CHECK (rv_amperage = ANY (ARRAY[30, 50])),
	CONSTRAINT "shelters_shelter_type_check" CHECK (shelter_type = ANY (ARRAY['rv'::text, 'shiftpod'::text, 'tent'::text, 'hexayurt'::text, 'other'::text, 'car'::text, 'truck'::text, 'van'::text, 'trailer'::text]))
);
--> statement-breakpoint
ALTER TABLE "shelters" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "fee_tiers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"display_name" text NOT NULL,
	"amount" numeric(10, 2) NOT NULL,
	"year" integer NOT NULL,
	"is_active" boolean DEFAULT true,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "fee_tiers_name_year_key" UNIQUE("name","year")
);
--> statement-breakpoint
ALTER TABLE "fee_tiers" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "pricing_windows" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"fee_tier_id" uuid NOT NULL,
	"name" text NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"base_amount" numeric(10, 2) NOT NULL,
	"min_amount" numeric(10, 2),
	"max_amount" numeric(10, 2),
	"year" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
ALTER TABLE "pricing_windows" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "discount_codes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"description" text,
	"discount_type" text NOT NULL,
	"discount_value" numeric(10, 2) NOT NULL,
	"applies_to" text[],
	"max_uses" integer,
	"current_uses" integer DEFAULT 0,
	"valid_from" timestamp with time zone,
	"valid_until" timestamp with time zone,
	"year" integer NOT NULL,
	"is_active" boolean DEFAULT true,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "discount_codes_code_key" UNIQUE("code"),
	CONSTRAINT "discount_codes_discount_type_check" CHECK (discount_type = ANY (ARRAY['fixed'::text, 'percent'::text, 'set_price'::text]))
);
--> statement-breakpoint
ALTER TABLE "discount_codes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "members_backup" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"auth_user_id" uuid,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"phone" text,
	"emergency_contact" text,
	"birthday" date,
	"profile_photo_path" text,
	"role" text DEFAULT 'applicant',
	"status" text DEFAULT 'registered',
	"is_attending_this_year" boolean DEFAULT false,
	"year_joined" integer,
	"years_attended" integer[],
	"referral_code" varchar(12) NOT NULL,
	"arrival_date" date,
	"departure_date" date,
	"is_build_week" boolean DEFAULT false,
	"build_arrival_date" date,
	"is_strike" boolean DEFAULT false,
	"dietary_restrictions" text[],
	"has_epipen" boolean DEFAULT false,
	"tshirt_size" text,
	"cook_or_clean_preference" text,
	"fee_tier_id" uuid,
	"discount_code_id" uuid,
	"amount_owed" numeric(10, 2),
	"amount_paid" numeric(10, 2) DEFAULT '0',
	"payment_status" text DEFAULT 'unpaid',
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "members_email_key" UNIQUE("email"),
	CONSTRAINT "members_referral_code_key" UNIQUE("referral_code"),
	CONSTRAINT "members_cook_or_clean_preference_check" CHECK (cook_or_clean_preference = ANY (ARRAY['cook'::text, 'clean'::text, 'no_preference'::text])),
	CONSTRAINT "members_payment_status_check" CHECK (payment_status = ANY (ARRAY['unpaid'::text, 'partial'::text, 'paid'::text, 'scholarship'::text])),
	CONSTRAINT "members_role_check" CHECK (role = ANY (ARRAY['applicant'::text, 'member'::text, 'admin'::text])),
	CONSTRAINT "members_status_check" CHECK (status = ANY (ARRAY['registered'::text, 'pending'::text, 'invite_sent'::text, 'interview_scheduled'::text, 'approved'::text, 'active'::text, 'rejected'::text, 'inactive'::text]))
);
--> statement-breakpoint
ALTER TABLE "members_backup" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "profile_edit_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"profile_id" uuid NOT NULL,
	"editor_user_id" uuid NOT NULL,
	"changes" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "profile_edit_logs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"file_path" text,
	"document_type" text NOT NULL,
	"deadline" date,
	"year" integer NOT NULL,
	"is_active" boolean DEFAULT true,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now(),
	"documenso_template_id" text,
	"requires_esignature" boolean DEFAULT false,
	CONSTRAINT "documents_document_type_check" CHECK (document_type = ANY (ARRAY['required'::text, 'resource'::text]))
);
--> statement-breakpoint
ALTER TABLE "documents" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "document_signatures" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"document_id" uuid NOT NULL,
	"signed_at" timestamp with time zone DEFAULT now(),
	"ip_address" text,
	"user_id" uuid NOT NULL,
	"signed_pdf_path" text,
	"documenso_document_id" text,
	CONSTRAINT "document_signatures_document_id_user_id_key" UNIQUE("document_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "document_signatures" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "shift_types" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"duration_hours" numeric(4, 2) DEFAULT '3',
	"created_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
ALTER TABLE "shift_types" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "shifts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"shift_type_id" uuid NOT NULL,
	"shift_date" date NOT NULL,
	"start_time" time,
	"end_time" time,
	"max_slots" integer DEFAULT 6,
	"notes" text,
	"year" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now(),
	"is_published" boolean DEFAULT false
);
--> statement-breakpoint
ALTER TABLE "shifts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "document_reminders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"document_id" uuid NOT NULL,
	"reminder_type" text NOT NULL,
	"sent_at" timestamp with time zone DEFAULT now(),
	"opened_at" timestamp with time zone,
	"user_id" uuid NOT NULL,
	CONSTRAINT "document_reminders_reminder_type_check" CHECK (reminder_type = ANY (ARRAY['initial'::text, '7day'::text, '3day'::text, '1day'::text, 'overdue'::text]))
);
--> statement-breakpoint
ALTER TABLE "document_reminders" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "important_dates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"date" date NOT NULL,
	"category" text,
	"is_visible" boolean DEFAULT true,
	"year" integer NOT NULL,
	"notify_days_before" integer[],
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "important_dates_category_check" CHECK (category = ANY (ARRAY['dues'::text, 'documents'::text, 'tickets'::text, 'event'::text, 'other'::text]))
);
--> statement-breakpoint
ALTER TABLE "important_dates" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "fee_assignments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"year" integer NOT NULL,
	"fee_tier_id" uuid NOT NULL,
	"assigned_at" timestamp with time zone DEFAULT now(),
	"assigned_by" uuid,
	"notes" text,
	"fee_type" text DEFAULT 'base',
	CONSTRAINT "fee_assignments_user_type_year_unique" UNIQUE("user_id","year","fee_type"),
	CONSTRAINT "fee_assignments_fee_type_check" CHECK (fee_type = ANY (ARRAY['base'::text, 'addon'::text]))
);
--> statement-breakpoint
ALTER TABLE "fee_assignments" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "discounts_applied" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"year" integer NOT NULL,
	"discount_code_id" uuid NOT NULL,
	"applied_at" timestamp with time zone DEFAULT now(),
	"applied_by" uuid,
	CONSTRAINT "discounts_applied_user_id_year_discount_code_id_key" UNIQUE("user_id","year","discount_code_id")
);
--> statement-breakpoint
ALTER TABLE "discounts_applied" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "email_broadcasts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"subject" text NOT NULL,
	"body" text NOT NULL,
	"filter_criteria" jsonb,
	"sent_by" uuid,
	"sent_at" timestamp with time zone,
	"recipient_count" integer,
	"year" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now(),
	"body_html" text,
	"filters" jsonb DEFAULT '{}'::jsonb
);
--> statement-breakpoint
ALTER TABLE "email_broadcasts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "email_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email_type" text NOT NULL,
	"broadcast_id" uuid,
	"subject" text NOT NULL,
	"sent_at" timestamp with time zone DEFAULT now(),
	"opened_at" timestamp with time zone,
	"clicked_at" timestamp with time zone,
	"user_id" uuid
);
--> statement-breakpoint
ALTER TABLE "email_logs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "camp_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"camp_name" text NOT NULL,
	"bm_camp_id" text,
	"years" integer[] NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now(),
	"user_id" uuid NOT NULL
);
--> statement-breakpoint
ALTER TABLE "camp_history" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "admin_google_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"access_token" text NOT NULL,
	"refresh_token" text NOT NULL,
	"token_expires_at" timestamp with time zone NOT NULL,
	"granted_scopes" text[] DEFAULT '{""}' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "admin_google_tokens_user_id_key" UNIQUE("user_id")
);
--> statement-breakpoint
ALTER TABLE "admin_google_tokens" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "webhook_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider" text NOT NULL,
	"event_type" text NOT NULL,
	"payload" jsonb NOT NULL,
	"processed_at" timestamp with time zone,
	"processing_status" text DEFAULT 'pending',
	"error_message" text,
	"created_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "webhook_logs_processing_status_check" CHECK (processing_status = ANY (ARRAY['pending'::text, 'processed'::text, 'failed'::text])),
	CONSTRAINT "webhook_logs_provider_check" CHECK (provider = ANY (ARRAY['givebutter'::text, 'calcom'::text, 'resend'::text, 'documenso'::text]))
);
--> statement-breakpoint
ALTER TABLE "webhook_logs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"givebutter_transaction_id" text,
	"amount" numeric(10, 2) NOT NULL,
	"payment_method" text,
	"payment_status" text DEFAULT 'pending',
	"payment_date" timestamp with time zone,
	"raw_webhook_data" jsonb,
	"created_at" timestamp with time zone DEFAULT now(),
	"user_id" uuid,
	"refunded_at" timestamp with time zone,
	CONSTRAINT "payments_givebutter_transaction_id_key" UNIQUE("givebutter_transaction_id"),
	CONSTRAINT "payments_payment_status_check" CHECK (payment_status = ANY (ARRAY['pending'::text, 'succeeded'::text, 'failed'::text, 'refunded'::text]))
);
--> statement-breakpoint
ALTER TABLE "payments" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "dues_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"payment_id" uuid NOT NULL,
	"user_id" uuid,
	"description" text NOT NULL,
	"item_type" text,
	"price" numeric(10, 2) NOT NULL,
	"discount" numeric(10, 2) DEFAULT '0',
	"total" numeric(10, 2) NOT NULL,
	"quantity" integer DEFAULT 1,
	"category" text,
	"created_at" timestamp with time zone DEFAULT now(),
	"givebutter_ticket_id" text,
	"dues_type" "dues_type",
	"year" integer DEFAULT EXTRACT(year FROM CURRENT_DATE),
	"paid_by_user_id" uuid,
	"refunded" boolean DEFAULT false,
	CONSTRAINT "dues_payments_givebutter_ticket_id_key" UNIQUE("givebutter_ticket_id"),
	CONSTRAINT "payment_line_items_category_check" CHECK (category = ANY (ARRAY['base_dues'::text, 'rv_dues'::text, 'donation'::text, 'other'::text]))
);
--> statement-breakpoint
ALTER TABLE "dues_payments" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "application_audit_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"application_id" uuid NOT NULL,
	"actor_user_id" uuid,
	"action" text NOT NULL,
	"details" jsonb DEFAULT '{}'::jsonb,
	"created_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "application_audit_logs_action_check" CHECK (action = ANY (ARRAY['status_changed'::text, 'note_added'::text, 'message_sent'::text, 'message_received'::text, 'approved'::text, 'rejected'::text, 'interview_invite_sent'::text]))
);
--> statement-breakpoint
ALTER TABLE "application_audit_logs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "application_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"application_id" uuid NOT NULL,
	"direction" text NOT NULL,
	"from_email" text NOT NULL,
	"to_email" text NOT NULL,
	"subject" text NOT NULL,
	"body" text NOT NULL,
	"resend_id" text,
	"sender_user_id" uuid,
	"sent_at" timestamp with time zone DEFAULT now(),
	"created_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "application_messages_direction_check" CHECK (direction = ANY (ARRAY['inbound'::text, 'outbound'::text]))
);
--> statement-breakpoint
ALTER TABLE "application_messages" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "sap_allocations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"year" integer DEFAULT EXTRACT(year FROM CURRENT_DATE) NOT NULL,
	"total_allocated" integer DEFAULT 0 NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "sap_allocations_year_key" UNIQUE("year")
);
--> statement-breakpoint
ALTER TABLE "sap_allocations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "vendor_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"vendor_id" uuid NOT NULL,
	"amount" numeric(10, 2) NOT NULL,
	"description" text,
	"due_date" date,
	"paid_date" date,
	"status" "payment_status" DEFAULT 'pending' NOT NULL,
	"invoice_url" text,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
ALTER TABLE "vendor_payments" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "budget_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"category" "budget_category" DEFAULT 'other' NOT NULL,
	"description" text NOT NULL,
	"estimated_amount" numeric(10, 2) DEFAULT '0' NOT NULL,
	"actual_amount" numeric(10, 2),
	"vendor_id" uuid,
	"notes" text,
	"year" integer DEFAULT EXTRACT(year FROM CURRENT_DATE) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
ALTER TABLE "budget_items" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "vendors" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"contact_name" text,
	"contact_email" text,
	"contact_phone" text,
	"service_type" "vendor_service_type" DEFAULT 'other' NOT NULL,
	"contract_url" text,
	"notes" text,
	"year" integer DEFAULT EXTRACT(year FROM CURRENT_DATE) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now(),
	"vendor_type" text DEFAULT 'contractor',
	"on_playa_address" text,
	"website" text,
	CONSTRAINT "vendors_vendor_type_check" CHECK (vendor_type = ANY (ARRAY['contractor'::text, 'on_playa'::text]))
);
--> statement-breakpoint
ALTER TABLE "vendors" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "inventory_transactions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"item_id" uuid NOT NULL,
	"transaction_type" text NOT NULL,
	"quantity" integer NOT NULL,
	"previous_quantity" integer NOT NULL,
	"new_quantity" integer NOT NULL,
	"performed_by" uuid,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "inventory_transactions_transaction_type_check" CHECK (transaction_type = ANY (ARRAY['check_out'::text, 'check_in'::text, 'adjustment'::text, 'loss'::text, 'purchase'::text]))
);
--> statement-breakpoint
ALTER TABLE "inventory_transactions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "profiles" (
	"id" uuid PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"phone" text,
	"emergency_contact" text,
	"birthday" date,
	"profile_photo_path" text,
	"role" text DEFAULT 'applicant',
	"status" text DEFAULT 'registered',
	"is_attending_this_year" boolean DEFAULT false,
	"year_joined" integer,
	"years_attended" integer[],
	"referral_code" varchar(12) NOT NULL,
	"arrival_date" date,
	"departure_date" date,
	"is_build_week" boolean DEFAULT false,
	"build_arrival_date" date,
	"is_strike" boolean DEFAULT false,
	"dietary_restrictions" text[],
	"has_epipen" boolean DEFAULT false,
	"tshirt_size" text,
	"cook_or_clean_preference" text,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now(),
	"shift_capabilities" text[] DEFAULT '{""}',
	"ticket_status" "ticket_status" DEFAULT 'need_ticket',
	"ticket_confirmation_number" text,
	"ticket_notes" text,
	"transport_mode" "transport_mode",
	"has_will_call_ticket" boolean DEFAULT false,
	"admin_roles" text[] DEFAULT '{""}',
	"onesignal_subscription_id" text,
	"burner_bus_arrival_date" date,
	"burner_bus_arrival_time" time,
	"container_item_count" integer DEFAULT 0,
	"container_shipping_notes" text,
	"wants_bike_rental" boolean DEFAULT false,
	"bike_type_preference" text,
	"emergency_contact_name" text,
	"emergency_contact_relationship" text,
	"emergency_contact_phone" text,
	"admin_title" text,
	"bio" text,
	"is_747_alumni" boolean DEFAULT false,
	"is_developer" boolean DEFAULT false,
	"referred_by_user_id" uuid,
	"playa_name" text,
	"home_city" text,
	"social_media" jsonb,
	"show_socials_in_directory" boolean DEFAULT false,
	"email_marketing_opt_in" boolean DEFAULT false,
	"sms_opt_in" boolean DEFAULT false,
	"whatsapp_opt_in" boolean DEFAULT false,
	"marketing_opt_in_at" timestamp with time zone,
	"marketing_opt_out_at" timestamp with time zone,
	"admin_notification_prefs" jsonb DEFAULT '{}'::jsonb,
	"whatsapp_joined_at" timestamp with time zone,
	"meownual_acknowledged_at" timestamp with time zone,
	"bike_rental_interest" boolean,
	"selected_dues_tier" text,
	"container_service" text,
	"other_allergies" text,
	"arrival_time" text,
	"departure_time" text,
	"team_interests" text[] DEFAULT '{""}',
	"first_name" text DEFAULT '' NOT NULL,
	"last_name" text DEFAULT '' NOT NULL,
	"name" text GENERATED ALWAYS AS (
CASE
    WHEN (last_name = ''::text) THEN first_name
    ELSE ((first_name || ' '::text) || last_name)
END) STORED,
	"invited_at" timestamp with time zone,
	"directory_name_display" text DEFAULT 'name' NOT NULL,
	"departure_transport_mode" "transport_mode",
	"burner_bus_departure_date" date,
	"burner_bus_departure_time" time,
	"push_notification_prefs" jsonb DEFAULT '{"event_updates":true,"shift_reminders":true,"document_requests":true,"payment_reminders":true,"camp_announcements":true}'::jsonb,
	"burner_air_arrival_date" date,
	"burner_air_arrival_time" time,
	"burner_air_departure_date" date,
	"burner_air_departure_time" time,
	"private_plane_arrival_date" date,
	"private_plane_arrival_time" time,
	"private_plane_departure_date" date,
	"private_plane_departure_time" time,
	CONSTRAINT "profiles_referral_code_key" UNIQUE("referral_code"),
	CONSTRAINT "profiles_bike_type_preference_check" CHECK (bike_type_preference = ANY (ARRAY['ebike'::text, 'pedal'::text])),
	CONSTRAINT "profiles_cook_or_clean_preference_check" CHECK (cook_or_clean_preference = ANY (ARRAY['cook'::text, 'clean'::text, 'no_preference'::text])),
	CONSTRAINT "profiles_directory_name_display_check" CHECK (directory_name_display = ANY (ARRAY['name'::text, 'playa_name'::text, 'both'::text])),
	CONSTRAINT "profiles_role_check" CHECK (role = ANY (ARRAY['applicant'::text, 'member'::text, 'admin'::text, 'super_admin'::text])),
	CONSTRAINT "profiles_selected_dues_tier_check" CHECK (selected_dues_tier = ANY (ARRAY['base'::text, 'standard'::text, 'supporter'::text, 'patron'::text])),
	CONSTRAINT "profiles_status_check" CHECK (status = ANY (ARRAY['registered'::text, 'pending'::text, 'invite_sent'::text, 'interview_scheduled'::text, 'interviewed'::text, 'approved'::text, 'waitlisted'::text, 'active'::text, 'rejected'::text, 'inactive'::text]))
);
--> statement-breakpoint
ALTER TABLE "profiles" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "task_comments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"task_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"content" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
ALTER TABLE "task_comments" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "email_broadcast_recipients" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"broadcast_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"email" text NOT NULL,
	"sent_at" timestamp with time zone DEFAULT now(),
	"delivered_at" timestamp with time zone,
	"opened_at" timestamp with time zone,
	"clicked_at" timestamp with time zone,
	"bounced_at" timestamp with time zone,
	"error" text
);
--> statement-breakpoint
ALTER TABLE "email_broadcast_recipients" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "email_filter_presets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"filters" jsonb NOT NULL,
	"is_system" boolean DEFAULT false,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
ALTER TABLE "email_filter_presets" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "chat_groups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"platform" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"invite_link" text NOT NULL,
	"role_required" text,
	"status_required" text,
	"requires_build_crew" boolean DEFAULT false,
	"requires_attending" boolean DEFAULT false,
	"is_active" boolean DEFAULT true,
	"display_order" integer DEFAULT 0,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "chat_groups_platform_check" CHECK (platform = ANY (ARRAY['whatsapp'::text, 'telegram'::text, 'discord'::text, 'signal'::text]))
);
--> statement-breakpoint
ALTER TABLE "chat_groups" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "phone_verifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"phone_number" text NOT NULL,
	"country_code" text DEFAULT '+1',
	"otp_code" text,
	"otp_expires_at" timestamp with time zone,
	"verified_at" timestamp with time zone,
	"verification_attempts" integer DEFAULT 0,
	"created_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "phone_verifications_user_id_key" UNIQUE("user_id")
);
--> statement-breakpoint
ALTER TABLE "phone_verifications" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "chat_group_access_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"chat_group_id" uuid NOT NULL,
	"accessed_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
ALTER TABLE "chat_group_access_logs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "rideshare_offers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"driver_id" uuid NOT NULL,
	"year" integer DEFAULT EXTRACT(year FROM now()) NOT NULL,
	"departure_city" text NOT NULL,
	"departure_state" text,
	"departure_date" date NOT NULL,
	"departure_time" time,
	"destination" text DEFAULT 'Black Rock City' NOT NULL,
	"seats_available" integer NOT NULL,
	"seats_total" integer NOT NULL,
	"cargo_space" text,
	"vehicle_description" text,
	"has_vehicle_pass" boolean DEFAULT false,
	"notes" text,
	"is_active" boolean DEFAULT true,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now(),
	"will_call_stop" boolean DEFAULT false,
	CONSTRAINT "rideshare_offers_seats_available_check" CHECK (seats_available >= 0),
	CONSTRAINT "rideshare_offers_seats_total_check" CHECK (seats_total > 0)
);
--> statement-breakpoint
ALTER TABLE "rideshare_offers" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "meetings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"year" integer DEFAULT (EXTRACT(year FROM now())) NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"is_mandatory" boolean DEFAULT false NOT NULL,
	"target_group" text DEFAULT 'all_members' NOT NULL,
	"created_by" uuid,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "meetings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "meeting_date_options" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"meeting_id" uuid NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone,
	"location" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "meeting_date_options" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "meeting_rsvps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"meeting_id" uuid NOT NULL,
	"date_option_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "meeting_rsvps_meeting_id_user_id_key" UNIQUE("meeting_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "meeting_rsvps" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "sap_assignments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"year" integer DEFAULT EXTRACT(year FROM CURRENT_DATE) NOT NULL,
	"vehicle_description" text,
	"license_plate" text,
	"arrival_date" date,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now(),
	"sap_number" text,
	CONSTRAINT "sap_assignments_user_id_year_key" UNIQUE("user_id","year")
);
--> statement-breakpoint
ALTER TABLE "sap_assignments" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "rideshare_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"passenger_id" uuid NOT NULL,
	"year" integer DEFAULT EXTRACT(year FROM now()) NOT NULL,
	"pickup_city" text NOT NULL,
	"pickup_state" text,
	"preferred_date" date,
	"flexible_dates" boolean DEFAULT true,
	"passengers_count" integer DEFAULT 1,
	"cargo_needs" text,
	"notes" text,
	"is_active" boolean DEFAULT true,
	"matched_offer_id" uuid,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
ALTER TABLE "rideshare_requests" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "caravans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"year" integer DEFAULT EXTRACT(year FROM now()) NOT NULL,
	"departure_date" date NOT NULL,
	"departure_time" time,
	"meeting_point" text,
	"notes" text,
	"created_by" uuid,
	"is_active" boolean DEFAULT true,
	"created_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
ALTER TABLE "caravans" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "caravan_vehicles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"caravan_id" uuid NOT NULL,
	"rideshare_offer_id" uuid NOT NULL,
	"position" integer,
	"created_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "caravan_vehicles_caravan_id_rideshare_offer_id_key" UNIQUE("caravan_id","rideshare_offer_id")
);
--> statement-breakpoint
ALTER TABLE "caravan_vehicles" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "rideshare_passengers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"offer_id" uuid NOT NULL,
	"passenger_id" uuid NOT NULL,
	"status" text DEFAULT 'pending',
	"confirmed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "rideshare_passengers_offer_id_passenger_id_key" UNIQUE("offer_id","passenger_id"),
	CONSTRAINT "rideshare_passengers_status_check" CHECK (status = ANY (ARRAY['pending'::text, 'confirmed'::text, 'cancelled'::text]))
);
--> statement-breakpoint
ALTER TABLE "rideshare_passengers" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "sap_day_allocations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"year" integer DEFAULT EXTRACT(year FROM CURRENT_DATE) NOT NULL,
	"access_date" date NOT NULL,
	"slots_available" integer DEFAULT 0 NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "sap_day_allocations_year_access_date_key" UNIQUE("year","access_date")
);
--> statement-breakpoint
ALTER TABLE "sap_day_allocations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "device_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"token" text NOT NULL,
	"platform" text DEFAULT 'ios' NOT NULL,
	"environment" text DEFAULT 'production' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "device_tokens_user_token_unique" UNIQUE("user_id","token")
);
--> statement-breakpoint
ALTER TABLE "device_tokens" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "bike_inventory" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"bike_id" text NOT NULL,
	"type_id" uuid NOT NULL,
	"status" text DEFAULT 'available' NOT NULL,
	"current_renter_id" uuid,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now(),
	"ownership_type" "bike_ownership" DEFAULT 'camp_owned',
	"owner_id" uuid,
	CONSTRAINT "bike_inventory_bike_id_key" UNIQUE("bike_id"),
	CONSTRAINT "bike_inventory_status_check" CHECK (status = ANY (ARRAY['available'::text, 'rented'::text, 'maintenance'::text, 'retired'::text]))
);
--> statement-breakpoint
ALTER TABLE "bike_inventory" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "bike_types" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"daily_rate" numeric(10, 2) DEFAULT '0' NOT NULL,
	"deposit_amount" numeric(10, 2) DEFAULT '50.00' NOT NULL,
	"is_active" boolean DEFAULT true,
	"created_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "bike_types_name_key" UNIQUE("name")
);
--> statement-breakpoint
ALTER TABLE "bike_types" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "bike_rentals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"member_id" uuid NOT NULL,
	"bike_id" uuid,
	"type_id" uuid NOT NULL,
	"year" integer DEFAULT EXTRACT(year FROM now()) NOT NULL,
	"status" text DEFAULT 'pending_waiver' NOT NULL,
	"waiver_signed_at" timestamp with time zone,
	"waiver_document_id" uuid,
	"payment_transaction_id" text,
	"deposit_paid" boolean DEFAULT false,
	"deposit_amount" numeric(10, 2),
	"checked_out_at" timestamp with time zone,
	"checked_out_by" uuid,
	"returned_at" timestamp with time zone,
	"returned_to" uuid,
	"deposit_status" text,
	"damage_notes" text,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "bike_rentals_deposit_status_check" CHECK (deposit_status = ANY (ARRAY['pending'::text, 'refunded'::text, 'forfeited'::text])),
	CONSTRAINT "bike_rentals_status_check" CHECK (status = ANY (ARRAY['pending_waiver'::text, 'pending_payment'::text, 'reserved'::text, 'checked_out'::text, 'returned'::text, 'cancelled'::text]))
);
--> statement-breakpoint
ALTER TABLE "bike_rentals" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "shift_signups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"shift_id" uuid NOT NULL,
	"status" text DEFAULT 'signed_up',
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now(),
	"user_id" uuid NOT NULL,
	"signed_up_by_user_id" uuid,
	"role" text DEFAULT 'volunteer',
	"force_assigned" boolean DEFAULT false,
	CONSTRAINT "shift_signups_shift_id_user_id_key" UNIQUE("shift_id","user_id"),
	CONSTRAINT "shift_signups_role_check" CHECK (role = ANY (ARRAY['lead'::text, 'grill_master'::text, 'batter_maker'::text, 'fluffer'::text, 'volunteer'::text, 'water'::text, 'pump_trucks'::text, 'placement'::text, 'power_hookup'::text, 'burn_barrel'::text, 'compost_recycling'::text])),
	CONSTRAINT "shift_signups_status_check" CHECK (status = ANY (ARRAY['signed_up'::text, 'confirmed'::text, 'completed'::text, 'no_show'::text]))
);
--> statement-breakpoint
ALTER TABLE "shift_signups" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "inventory_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"category" "inventory_category" DEFAULT 'other' NOT NULL,
	"quantity_on_hand" integer DEFAULT 0 NOT NULL,
	"quantity_needed" integer DEFAULT 0,
	"location" "inventory_location" DEFAULT 'unknown' NOT NULL,
	"unit_cost" numeric(10, 2),
	"purchase_url" text,
	"notes" text,
	"year" integer DEFAULT EXTRACT(year FROM CURRENT_DATE),
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now(),
	"condition_status" "inventory_condition" DEFAULT 'functional',
	"packing_priority" integer DEFAULT 50,
	"load_last" boolean DEFAULT false,
	"usage_category" "inventory_usage_category" DEFAULT 'general',
	"audited_by" uuid
);
--> statement-breakpoint
ALTER TABLE "inventory_items" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "menu_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"year" integer DEFAULT EXTRACT(year FROM now()) NOT NULL,
	"date" date NOT NULL,
	"meal_type" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"is_vegan" boolean DEFAULT false,
	"is_vegetarian" boolean DEFAULT false,
	"is_gluten_free" boolean DEFAULT false,
	"created_by" uuid,
	"is_active" boolean DEFAULT true,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now(),
	"per_capita_quantity" numeric(8, 3),
	"station_assignment" text,
	"lead_assignment" text,
	"prep_notes" text,
	CONSTRAINT "menu_items_meal_type_check" CHECK (meal_type = ANY (ARRAY['breakfast'::text, 'lunch'::text, 'dinner'::text, 'snack'::text]))
);
--> statement-breakpoint
ALTER TABLE "menu_items" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "summer_camp_tasks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"category" text,
	"max_signups" integer,
	"required_skills" text[],
	"estimated_hours" numeric(4, 2),
	"is_active" boolean DEFAULT true,
	"created_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
ALTER TABLE "summer_camp_tasks" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "summer_camp_task_signups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"task_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"status" text DEFAULT 'signed_up' NOT NULL,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "summer_camp_task_signups_task_id_user_id_key" UNIQUE("task_id","user_id"),
	CONSTRAINT "summer_camp_task_signups_status_check" CHECK (status = ANY (ARRAY['signed_up'::text, 'completed'::text, 'no_show'::text]))
);
--> statement-breakpoint
ALTER TABLE "summer_camp_task_signups" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "menu_ingredients" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"menu_item_id" uuid NOT NULL,
	"ingredient" text NOT NULL,
	"quantity_per_person" numeric(10, 2),
	"unit" text,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
ALTER TABLE "menu_ingredients" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "kitchen_daily_notes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"year" integer DEFAULT EXTRACT(year FROM now()) NOT NULL,
	"date" date NOT NULL,
	"headcount_estimate" integer,
	"vegan_count" integer,
	"vegetarian_count" integer,
	"gluten_free_count" integer,
	"notes" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "kitchen_daily_notes_year_date_key" UNIQUE("year","date")
);
--> statement-breakpoint
ALTER TABLE "kitchen_daily_notes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "tasks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"phase" "task_phase" DEFAULT 'build_week' NOT NULL,
	"priority" "task_priority" DEFAULT 'medium' NOT NULL,
	"status" "task_status" DEFAULT 'not_started' NOT NULL,
	"team" "task_team" DEFAULT 'general' NOT NULL,
	"estimated_duration_hours" numeric(4, 1),
	"due_date" date,
	"assignee_id" uuid,
	"completed_at" timestamp with time zone,
	"completed_by" uuid,
	"dependencies" uuid[],
	"notes" text,
	"year" integer DEFAULT EXTRACT(year FROM CURRENT_DATE) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now(),
	"min_people_required" integer DEFAULT 1,
	"is_safety_critical" boolean DEFAULT false,
	"needs_followup" boolean DEFAULT false NOT NULL,
	"resolution" text,
	"sort_order" integer DEFAULT 0,
	"parent_task_id" uuid,
	CONSTRAINT "tasks_no_self_parent" CHECK ((parent_task_id IS NULL) OR (parent_task_id <> id))
);
--> statement-breakpoint
ALTER TABLE "tasks" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "waffolympics_teams" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"year" integer DEFAULT EXTRACT(year FROM now()) NOT NULL,
	"name" text NOT NULL,
	"color" text,
	"mascot" text,
	"is_active" boolean DEFAULT true,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "waffolympics_teams_year_name_key" UNIQUE("year","name")
);
--> statement-breakpoint
ALTER TABLE "waffolympics_teams" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "waffolympics_team_members" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"team_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role" text DEFAULT 'participant',
	"created_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "waffolympics_team_members_team_id_user_id_key" UNIQUE("team_id","user_id"),
	CONSTRAINT "waffolympics_team_members_role_check" CHECK (role = ANY (ARRAY['captain'::text, 'participant'::text]))
);
--> statement-breakpoint
ALTER TABLE "waffolympics_team_members" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "waffolympics_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"year" integer DEFAULT EXTRACT(year FROM now()) NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"scoring_type" text DEFAULT 'points',
	"max_score" integer,
	"scheduled_time" timestamp with time zone,
	"location" text,
	"is_active" boolean DEFAULT true,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "waffolympics_events_scoring_type_check" CHECK (scoring_type = ANY (ARRAY['points'::text, 'time'::text, 'distance'::text, 'ranked'::text]))
);
--> statement-breakpoint
ALTER TABLE "waffolympics_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "waffolympics_medals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"year" integer DEFAULT EXTRACT(year FROM now()) NOT NULL,
	"medal_type" text NOT NULL,
	"quantity_ordered" integer DEFAULT 0,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "waffolympics_medals_year_medal_type_key" UNIQUE("year","medal_type"),
	CONSTRAINT "waffolympics_medals_medal_type_check" CHECK (medal_type = ANY (ARRAY['gold'::text, 'silver'::text, 'bronze'::text]))
);
--> statement-breakpoint
ALTER TABLE "waffolympics_medals" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "waffolympics_roles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid,
	"role_type" text NOT NULL,
	"user_id" uuid,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "waffolympics_roles_event_id_role_type_user_id_key" UNIQUE("event_id","role_type","user_id"),
	CONSTRAINT "waffolympics_roles_role_type_check" CHECK (role_type = ANY (ARRAY['referee'::text, 'mc'::text, 'scorekeeper'::text, 'photographer'::text]))
);
--> statement-breakpoint
ALTER TABLE "waffolympics_roles" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "interviewers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"google_calendar_id" text DEFAULT 'primary',
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"external_scheduling_url" text,
	"scheduling_type" text DEFAULT 'google',
	CONSTRAINT "interviewers_user_id_unique" UNIQUE("user_id"),
	CONSTRAINT "interviewers_scheduling_type_check" CHECK (scheduling_type = ANY (ARRAY['google'::text, 'external'::text, 'manual'::text]))
);
--> statement-breakpoint
ALTER TABLE "interviewers" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "interviewer_availability" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"interviewer_id" uuid NOT NULL,
	"day_of_week" smallint NOT NULL,
	"start_time" time NOT NULL,
	"end_time" time NOT NULL,
	"timezone" text DEFAULT 'America/Los_Angeles' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "availability_time_order" CHECK (start_time < end_time),
	CONSTRAINT "interviewer_availability_day_of_week_check" CHECK ((day_of_week >= 0) AND (day_of_week <= 6))
);
--> statement-breakpoint
ALTER TABLE "interviewer_availability" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "availability_overrides" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"interviewer_id" uuid NOT NULL,
	"override_date" date NOT NULL,
	"override_type" text NOT NULL,
	"start_time" time,
	"end_time" time,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "availability_overrides_override_type_check" CHECK (override_type = ANY (ARRAY['block'::text, 'available'::text])),
	CONSTRAINT "override_time_order" CHECK ((override_type = 'block'::text) OR ((start_time IS NOT NULL) AND (end_time IS NOT NULL) AND (start_time < end_time)))
);
--> statement-breakpoint
ALTER TABLE "availability_overrides" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "booking_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"title" text DEFAULT 'Interview' NOT NULL,
	"description" text,
	"duration_minutes" integer DEFAULT 45 NOT NULL,
	"buffer_before_minutes" integer DEFAULT 0 NOT NULL,
	"buffer_after_minutes" integer DEFAULT 15 NOT NULL,
	"min_notice_hours" integer DEFAULT 24 NOT NULL,
	"max_days_ahead" integer DEFAULT 30 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "booking_links_slug_key" UNIQUE("slug")
);
--> statement-breakpoint
ALTER TABLE "booking_links" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "interview_bookings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"booking_link_id" uuid NOT NULL,
	"application_id" uuid NOT NULL,
	"interviewer_id" uuid NOT NULL,
	"candidate_name" text NOT NULL,
	"candidate_email" text NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"candidate_timezone" text NOT NULL,
	"google_event_id" text,
	"status" text DEFAULT 'confirmed' NOT NULL,
	"cancelled_at" timestamp with time zone,
	"cancelled_by" text,
	"cancellation_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "booking_time_order" CHECK (starts_at < ends_at),
	CONSTRAINT "interview_bookings_status_check" CHECK (status = ANY (ARRAY['confirmed'::text, 'cancelled'::text, 'completed'::text, 'no_show'::text, 'expired'::text]))
);
--> statement-breakpoint
ALTER TABLE "interview_bookings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "notification_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_ids" uuid[] NOT NULL,
	"category" text NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"data" jsonb DEFAULT '{}'::jsonb,
	"status" text DEFAULT 'pending',
	"sent_at" timestamp with time zone,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "notification_log" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "chat_group_invitations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"chat_group_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"invited_by_user_id" uuid,
	"invited_at" timestamp with time zone DEFAULT now(),
	"notification_sent_email" boolean DEFAULT false,
	"notification_sent_push" boolean DEFAULT false,
	"joined_at" timestamp with time zone,
	CONSTRAINT "chat_group_invitations_chat_group_id_user_id_key" UNIQUE("chat_group_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "chat_group_invitations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "packing_list_categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"sort_order" integer DEFAULT 0,
	"created_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
ALTER TABLE "packing_list_categories" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "packing_list_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"category_id" uuid NOT NULL,
	"name" text NOT NULL,
	"priority" text DEFAULT 'nice',
	"notes" text,
	"sort_order" integer DEFAULT 0,
	"created_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "packing_list_items_priority_check" CHECK (priority = ANY (ARRAY['must'::text, 'nice'::text, 'optional'::text, 'na'::text]))
);
--> statement-breakpoint
ALTER TABLE "packing_list_items" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "member_packing_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"status" text DEFAULT 'review' NOT NULL,
	"member_notes" text,
	"year" integer NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now(),
	"created_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "member_packing_items_user_id_item_id_year_key" UNIQUE("user_id","item_id","year"),
	CONSTRAINT "member_packing_items_status_check" CHECK (status = ANY (ARRAY['review'::text, 'camp_has'::text, 'have'::text, 'need'::text, 'packed'::text]))
);
--> statement-breakpoint
ALTER TABLE "member_packing_items" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "member_custom_packing_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"category_id" uuid NOT NULL,
	"name" text NOT NULL,
	"priority" text DEFAULT 'nice',
	"status" text DEFAULT 'need' NOT NULL,
	"notes" text,
	"year" integer NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now(),
	"created_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "member_custom_packing_items_priority_check" CHECK (priority = ANY (ARRAY['must'::text, 'nice'::text, 'optional'::text, 'na'::text])),
	CONSTRAINT "member_custom_packing_items_status_check" CHECK (status = ANY (ARRAY['review'::text, 'camp_has'::text, 'have'::text, 'need'::text, 'packed'::text]))
);
--> statement-breakpoint
ALTER TABLE "member_custom_packing_items" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "inventory_audit_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"item_id" uuid NOT NULL,
	"quantity_on_hand" integer NOT NULL,
	"quantity_damaged" integer DEFAULT 0 NOT NULL,
	"quantity_missing" integer DEFAULT 0 NOT NULL,
	"notes" text,
	"audited_by" uuid,
	"audited_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "inventory_audit_logs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "member_tags" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"color" text DEFAULT 'neutral',
	"created_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "member_tags_name_key" UNIQUE("name")
);
--> statement-breakpoint
ALTER TABLE "member_tags" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "member_tag_assignments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"tag_id" uuid NOT NULL,
	"assigned_by" uuid,
	"assigned_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "member_tag_assignments_user_id_tag_id_key" UNIQUE("user_id","tag_id")
);
--> statement-breakpoint
ALTER TABLE "member_tag_assignments" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "listing_images" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"listing_id" uuid NOT NULL,
	"storage_path" text NOT NULL,
	"position" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "listing_images_position_check" CHECK (("position" >= 1) AND ("position" <= 6))
);
--> statement-breakpoint
ALTER TABLE "listing_images" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "listing_replies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"listing_id" uuid NOT NULL,
	"from_user_id" uuid NOT NULL,
	"sent_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
ALTER TABLE "listing_replies" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "listing_flags" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"listing_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"reason" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "listing_flags_listing_id_user_id_key" UNIQUE("listing_id","user_id"),
	CONSTRAINT "listing_flags_reason_check" CHECK (reason = ANY (ARRAY['spam'::text, 'prohibited'::text, 'other'::text]))
);
--> statement-breakpoint
ALTER TABLE "listing_flags" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "listings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"category" text NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"price" integer,
	"location" text,
	"reply_email" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now(),
	"search_vector" "tsvector" GENERATED ALWAYS AS ((setweight(to_tsvector('english'::regconfig, COALESCE(title, ''::text)), 'A'::"char") || setweight(to_tsvector('english'::regconfig, COALESCE(body, ''::text)), 'B'::"char"))) STORED,
	"subcategory" text,
	CONSTRAINT "listings_body_check" CHECK (char_length(body) <= 5000),
	CONSTRAINT "listings_category_check" CHECK (category = ANY (ARRAY['for_sale'::text, 'free'::text, 'wanted'::text, 'services'::text, 'gigs'::text, 'housing'::text, 'lost_found'::text, 'rides'::text, 'community'::text, 'missed_connections'::text])),
	CONSTRAINT "listings_status_check" CHECK (status = ANY (ARRAY['active'::text, 'removed'::text])),
	CONSTRAINT "listings_title_check" CHECK (char_length(title) <= 100)
);
--> statement-breakpoint
ALTER TABLE "listings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "applications" ADD CONSTRAINT "applications_assigned_interviewer_id_fkey" FOREIGN KEY ("assigned_interviewer_id") REFERENCES "public"."profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "applications" ADD CONSTRAINT "applications_decision_made_by_user_id_fkey" FOREIGN KEY ("decision_made_by_user_id") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "applications" ADD CONSTRAINT "applications_referred_by_user_id_fkey" FOREIGN KEY ("referred_by_user_id") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "applications" ADD CONSTRAINT "applications_reviewed_by_user_id_fkey" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "applications" ADD CONSTRAINT "applications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "camp_settings" ADD CONSTRAINT "camp_settings_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "auth"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "summer_camp_rsvps" ADD CONSTRAINT "summer_camp_rsvps_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "public"."summer_camp_events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "summer_camp_rsvps" ADD CONSTRAINT "summer_camp_rsvps_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shelter_assignments" ADD CONSTRAINT "shelter_assignments_invited_by_fkey" FOREIGN KEY ("invited_by") REFERENCES "auth"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shelter_assignments" ADD CONSTRAINT "shelter_assignments_shelter_id_fkey" FOREIGN KEY ("shelter_id") REFERENCES "public"."shelters"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shelter_assignments" ADD CONSTRAINT "shelter_assignments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scholarships" ADD CONSTRAINT "scholarships_discount_code_id_fkey" FOREIGN KEY ("discount_code_id") REFERENCES "public"."discount_codes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scholarships" ADD CONSTRAINT "scholarships_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "camp_years" ADD CONSTRAINT "camp_years_rolled_from_year_fkey" FOREIGN KEY ("rolled_from_year") REFERENCES "public"."camp_years"("year") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendor_quotes" ADD CONSTRAINT "vendor_quotes_vendor_id_fkey" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "checkin_log" ADD CONSTRAINT "checkin_log_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "admin_team_members" ADD CONSTRAINT "admin_team_members_team_id_fkey" FOREIGN KEY ("team_id") REFERENCES "public"."admin_teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "admin_team_members" ADD CONSTRAINT "admin_team_members_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shelters" ADD CONSTRAINT "shelters_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pricing_windows" ADD CONSTRAINT "pricing_windows_fee_tier_id_fkey" FOREIGN KEY ("fee_tier_id") REFERENCES "public"."fee_tiers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "members_backup" ADD CONSTRAINT "members_auth_user_id_fkey" FOREIGN KEY ("auth_user_id") REFERENCES "auth"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "members_backup" ADD CONSTRAINT "members_discount_code_id_fkey" FOREIGN KEY ("discount_code_id") REFERENCES "public"."discount_codes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "members_backup" ADD CONSTRAINT "members_fee_tier_id_fkey" FOREIGN KEY ("fee_tier_id") REFERENCES "public"."fee_tiers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "profile_edit_logs" ADD CONSTRAINT "profile_edit_logs_editor_user_id_fkey" FOREIGN KEY ("editor_user_id") REFERENCES "auth"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "profile_edit_logs" ADD CONSTRAINT "profile_edit_logs_profile_id_fkey" FOREIGN KEY ("profile_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_signatures" ADD CONSTRAINT "document_signatures_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_signatures" ADD CONSTRAINT "document_signatures_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shifts" ADD CONSTRAINT "shifts_shift_type_id_fkey" FOREIGN KEY ("shift_type_id") REFERENCES "public"."shift_types"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_reminders" ADD CONSTRAINT "document_reminders_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_reminders" ADD CONSTRAINT "document_reminders_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_assignments" ADD CONSTRAINT "fee_assignments_assigned_by_fkey" FOREIGN KEY ("assigned_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_assignments" ADD CONSTRAINT "fee_assignments_fee_tier_id_fkey" FOREIGN KEY ("fee_tier_id") REFERENCES "public"."fee_tiers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_assignments" ADD CONSTRAINT "fee_assignments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discounts_applied" ADD CONSTRAINT "discounts_applied_applied_by_fkey" FOREIGN KEY ("applied_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discounts_applied" ADD CONSTRAINT "discounts_applied_discount_code_id_fkey" FOREIGN KEY ("discount_code_id") REFERENCES "public"."discount_codes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discounts_applied" ADD CONSTRAINT "discounts_applied_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "email_broadcasts" ADD CONSTRAINT "email_broadcasts_sent_by_fkey" FOREIGN KEY ("sent_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "email_logs" ADD CONSTRAINT "email_logs_broadcast_id_fkey" FOREIGN KEY ("broadcast_id") REFERENCES "public"."email_broadcasts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "email_logs" ADD CONSTRAINT "email_logs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "camp_history" ADD CONSTRAINT "camp_history_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "admin_google_tokens" ADD CONSTRAINT "admin_google_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dues_payments" ADD CONSTRAINT "dues_payments_paid_by_user_id_fkey" FOREIGN KEY ("paid_by_user_id") REFERENCES "public"."profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dues_payments" ADD CONSTRAINT "payment_line_items_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "public"."payments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dues_payments" ADD CONSTRAINT "payment_line_items_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_audit_logs" ADD CONSTRAINT "application_audit_logs_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "auth"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_audit_logs" ADD CONSTRAINT "application_audit_logs_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_messages" ADD CONSTRAINT "application_messages_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_messages" ADD CONSTRAINT "application_messages_sender_user_id_fkey" FOREIGN KEY ("sender_user_id") REFERENCES "auth"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendor_payments" ADD CONSTRAINT "vendor_payments_vendor_id_fkey" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "budget_items" ADD CONSTRAINT "budget_items_vendor_id_fkey" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_transactions" ADD CONSTRAINT "inventory_transactions_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "public"."inventory_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_transactions" ADD CONSTRAINT "inventory_transactions_performed_by_fkey" FOREIGN KEY ("performed_by") REFERENCES "public"."profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "profiles" ADD CONSTRAINT "profiles_id_fkey" FOREIGN KEY ("id") REFERENCES "auth"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "profiles" ADD CONSTRAINT "profiles_referred_by_user_id_fkey" FOREIGN KEY ("referred_by_user_id") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_comments" ADD CONSTRAINT "task_comments_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "public"."tasks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_comments" ADD CONSTRAINT "task_comments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "email_broadcast_recipients" ADD CONSTRAINT "email_broadcast_recipients_broadcast_id_fkey" FOREIGN KEY ("broadcast_id") REFERENCES "public"."email_broadcasts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "email_broadcast_recipients" ADD CONSTRAINT "email_broadcast_recipients_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "email_filter_presets" ADD CONSTRAINT "email_filter_presets_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "phone_verifications" ADD CONSTRAINT "phone_verifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_group_access_logs" ADD CONSTRAINT "chat_group_access_logs_chat_group_id_fkey" FOREIGN KEY ("chat_group_id") REFERENCES "public"."chat_groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_group_access_logs" ADD CONSTRAINT "chat_group_access_logs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rideshare_offers" ADD CONSTRAINT "rideshare_offers_driver_id_fkey" FOREIGN KEY ("driver_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meetings" ADD CONSTRAINT "meetings_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meeting_date_options" ADD CONSTRAINT "meeting_date_options_meeting_id_fkey" FOREIGN KEY ("meeting_id") REFERENCES "public"."meetings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meeting_rsvps" ADD CONSTRAINT "meeting_rsvps_date_option_id_fkey" FOREIGN KEY ("date_option_id") REFERENCES "public"."meeting_date_options"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meeting_rsvps" ADD CONSTRAINT "meeting_rsvps_meeting_id_fkey" FOREIGN KEY ("meeting_id") REFERENCES "public"."meetings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meeting_rsvps" ADD CONSTRAINT "meeting_rsvps_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sap_assignments" ADD CONSTRAINT "sap_assignments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rideshare_requests" ADD CONSTRAINT "rideshare_requests_matched_offer_id_fkey" FOREIGN KEY ("matched_offer_id") REFERENCES "public"."rideshare_offers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rideshare_requests" ADD CONSTRAINT "rideshare_requests_passenger_id_fkey" FOREIGN KEY ("passenger_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "caravans" ADD CONSTRAINT "caravans_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "caravan_vehicles" ADD CONSTRAINT "caravan_vehicles_caravan_id_fkey" FOREIGN KEY ("caravan_id") REFERENCES "public"."caravans"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "caravan_vehicles" ADD CONSTRAINT "caravan_vehicles_rideshare_offer_id_fkey" FOREIGN KEY ("rideshare_offer_id") REFERENCES "public"."rideshare_offers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rideshare_passengers" ADD CONSTRAINT "rideshare_passengers_offer_id_fkey" FOREIGN KEY ("offer_id") REFERENCES "public"."rideshare_offers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rideshare_passengers" ADD CONSTRAINT "rideshare_passengers_passenger_id_fkey" FOREIGN KEY ("passenger_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "device_tokens" ADD CONSTRAINT "device_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bike_inventory" ADD CONSTRAINT "bike_inventory_current_renter_id_fkey" FOREIGN KEY ("current_renter_id") REFERENCES "public"."profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bike_inventory" ADD CONSTRAINT "bike_inventory_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "public"."profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bike_inventory" ADD CONSTRAINT "bike_inventory_type_id_fkey" FOREIGN KEY ("type_id") REFERENCES "public"."bike_types"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bike_rentals" ADD CONSTRAINT "bike_rentals_bike_id_fkey" FOREIGN KEY ("bike_id") REFERENCES "public"."bike_inventory"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bike_rentals" ADD CONSTRAINT "bike_rentals_checked_out_by_fkey" FOREIGN KEY ("checked_out_by") REFERENCES "public"."profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bike_rentals" ADD CONSTRAINT "bike_rentals_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bike_rentals" ADD CONSTRAINT "bike_rentals_returned_to_fkey" FOREIGN KEY ("returned_to") REFERENCES "public"."profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bike_rentals" ADD CONSTRAINT "bike_rentals_type_id_fkey" FOREIGN KEY ("type_id") REFERENCES "public"."bike_types"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bike_rentals" ADD CONSTRAINT "bike_rentals_waiver_document_id_fkey" FOREIGN KEY ("waiver_document_id") REFERENCES "public"."documents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shift_signups" ADD CONSTRAINT "shift_signups_shift_id_fkey" FOREIGN KEY ("shift_id") REFERENCES "public"."shifts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shift_signups" ADD CONSTRAINT "shift_signups_signed_up_by_user_id_fkey" FOREIGN KEY ("signed_up_by_user_id") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shift_signups" ADD CONSTRAINT "shift_signups_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_items" ADD CONSTRAINT "inventory_items_audited_by_fkey" FOREIGN KEY ("audited_by") REFERENCES "public"."profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "menu_items" ADD CONSTRAINT "menu_items_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "summer_camp_tasks" ADD CONSTRAINT "summer_camp_tasks_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "public"."summer_camp_events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "summer_camp_task_signups" ADD CONSTRAINT "summer_camp_task_signups_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "public"."summer_camp_tasks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "summer_camp_task_signups" ADD CONSTRAINT "summer_camp_task_signups_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "menu_ingredients" ADD CONSTRAINT "menu_ingredients_menu_item_id_fkey" FOREIGN KEY ("menu_item_id") REFERENCES "public"."menu_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kitchen_daily_notes" ADD CONSTRAINT "kitchen_daily_notes_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_assignee_id_fkey" FOREIGN KEY ("assignee_id") REFERENCES "public"."profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_completed_by_fkey" FOREIGN KEY ("completed_by") REFERENCES "public"."profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_parent_task_id_fkey" FOREIGN KEY ("parent_task_id") REFERENCES "public"."tasks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "waffolympics_team_members" ADD CONSTRAINT "waffolympics_team_members_team_id_fkey" FOREIGN KEY ("team_id") REFERENCES "public"."waffolympics_teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "waffolympics_team_members" ADD CONSTRAINT "waffolympics_team_members_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "waffolympics_roles" ADD CONSTRAINT "waffolympics_roles_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "public"."waffolympics_events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "waffolympics_roles" ADD CONSTRAINT "waffolympics_roles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "interviewers" ADD CONSTRAINT "interviewers_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "interviewer_availability" ADD CONSTRAINT "interviewer_availability_interviewer_id_fkey" FOREIGN KEY ("interviewer_id") REFERENCES "public"."interviewers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "availability_overrides" ADD CONSTRAINT "availability_overrides_interviewer_id_fkey" FOREIGN KEY ("interviewer_id") REFERENCES "public"."interviewers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "interview_bookings" ADD CONSTRAINT "interview_bookings_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "interview_bookings" ADD CONSTRAINT "interview_bookings_booking_link_id_fkey" FOREIGN KEY ("booking_link_id") REFERENCES "public"."booking_links"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "interview_bookings" ADD CONSTRAINT "interview_bookings_interviewer_id_fkey" FOREIGN KEY ("interviewer_id") REFERENCES "public"."interviewers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_group_invitations" ADD CONSTRAINT "chat_group_invitations_chat_group_id_fkey" FOREIGN KEY ("chat_group_id") REFERENCES "public"."chat_groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_group_invitations" ADD CONSTRAINT "chat_group_invitations_invited_by_user_id_fkey" FOREIGN KEY ("invited_by_user_id") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_group_invitations" ADD CONSTRAINT "chat_group_invitations_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "packing_list_items" ADD CONSTRAINT "packing_list_items_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "public"."packing_list_categories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member_packing_items" ADD CONSTRAINT "member_packing_items_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "public"."packing_list_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member_packing_items" ADD CONSTRAINT "member_packing_items_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member_custom_packing_items" ADD CONSTRAINT "member_custom_packing_items_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "public"."packing_list_categories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member_custom_packing_items" ADD CONSTRAINT "member_custom_packing_items_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_audit_logs" ADD CONSTRAINT "inventory_audit_logs_audited_by_fkey" FOREIGN KEY ("audited_by") REFERENCES "public"."profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_audit_logs" ADD CONSTRAINT "inventory_audit_logs_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "public"."inventory_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member_tag_assignments" ADD CONSTRAINT "member_tag_assignments_assigned_by_fkey" FOREIGN KEY ("assigned_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member_tag_assignments" ADD CONSTRAINT "member_tag_assignments_tag_id_fkey" FOREIGN KEY ("tag_id") REFERENCES "public"."member_tags"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member_tag_assignments" ADD CONSTRAINT "member_tag_assignments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "listing_images" ADD CONSTRAINT "listing_images_listing_id_fkey" FOREIGN KEY ("listing_id") REFERENCES "public"."listings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "listing_replies" ADD CONSTRAINT "listing_replies_from_user_id_fkey" FOREIGN KEY ("from_user_id") REFERENCES "auth"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "listing_replies" ADD CONSTRAINT "listing_replies_listing_id_fkey" FOREIGN KEY ("listing_id") REFERENCES "public"."listings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "listing_flags" ADD CONSTRAINT "listing_flags_listing_id_fkey" FOREIGN KEY ("listing_id") REFERENCES "public"."listings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "listing_flags" ADD CONSTRAINT "listing_flags_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "listings" ADD CONSTRAINT "listings_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_applications_assigned_interviewer" ON "applications" USING btree ("assigned_interviewer_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_applications_draft" ON "applications" USING btree ("user_id" uuid_ops) WHERE (status = 'draft'::text);--> statement-breakpoint
CREATE INDEX "idx_applications_referred_by" ON "applications" USING btree ("referred_by_user_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_applications_user" ON "applications" USING btree ("user_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_applications_year_status" ON "applications" USING btree ("year" text_ops,"status" text_ops);--> statement-breakpoint
CREATE INDEX "idx_givebutter_widgets_lookup" ON "givebutter_widgets" USING btree ("category" int4_ops,"tier_key" int4_ops,"year" int4_ops) WHERE (is_active = true);--> statement-breakpoint
CREATE INDEX "idx_summer_camp_events_year" ON "summer_camp_events" USING btree ("year" int4_ops);--> statement-breakpoint
CREATE INDEX "idx_summer_camp_rsvps_event" ON "summer_camp_rsvps" USING btree ("event_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_summer_camp_rsvps_user" ON "summer_camp_rsvps" USING btree ("user_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_shelter_assignments_shelter" ON "shelter_assignments" USING btree ("shelter_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_shelter_assignments_user" ON "shelter_assignments" USING btree ("user_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_scholarships_discount_code" ON "scholarships" USING btree ("discount_code_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_scholarships_promo_code" ON "scholarships" USING btree ("promo_code" text_ops);--> statement-breakpoint
CREATE INDEX "idx_scholarships_status" ON "scholarships" USING btree ("status" enum_ops);--> statement-breakpoint
CREATE INDEX "idx_scholarships_user" ON "scholarships" USING btree ("user_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_scholarships_year" ON "scholarships" USING btree ("year" int4_ops);--> statement-breakpoint
CREATE INDEX "idx_vendor_quotes_vendor_id" ON "vendor_quotes" USING btree ("vendor_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_vendor_quotes_year" ON "vendor_quotes" USING btree ("year" int4_ops);--> statement-breakpoint
CREATE INDEX "idx_checkin_log_checked_in_at" ON "checkin_log" USING btree ("checked_in_at" timestamptz_ops);--> statement-breakpoint
CREATE INDEX "idx_checkin_log_presence" ON "checkin_log" USING btree ("checked_in_at" timestamptz_ops) WHERE (checked_out_at IS NULL);--> statement-breakpoint
CREATE INDEX "idx_checkin_log_user_id" ON "checkin_log" USING btree ("user_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_admin_teams_year" ON "admin_teams" USING btree ("year" int4_ops);--> statement-breakpoint
CREATE INDEX "idx_admin_team_members_team_id" ON "admin_team_members" USING btree ("team_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_admin_team_members_user_id" ON "admin_team_members" USING btree ("user_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_shelters_owner" ON "shelters" USING btree ("owner_user_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_shelters_year" ON "shelters" USING btree ("year" int4_ops);--> statement-breakpoint
CREATE INDEX "idx_pricing_windows_dates" ON "pricing_windows" USING btree ("year" timestamptz_ops,"starts_at" int4_ops,"ends_at" timestamptz_ops);--> statement-breakpoint
CREATE INDEX "idx_discount_codes_code" ON "discount_codes" USING btree ("code" text_ops) WHERE (is_active = true);--> statement-breakpoint
CREATE INDEX "idx_profile_edit_logs_editor" ON "profile_edit_logs" USING btree ("editor_user_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_profile_edit_logs_profile" ON "profile_edit_logs" USING btree ("profile_id" timestamptz_ops,"created_at" timestamptz_ops);--> statement-breakpoint
CREATE INDEX "idx_documents_type" ON "documents" USING btree ("document_type" text_ops);--> statement-breakpoint
CREATE INDEX "idx_documents_year" ON "documents" USING btree ("year" int4_ops);--> statement-breakpoint
CREATE INDEX "idx_document_signatures_document" ON "document_signatures" USING btree ("document_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_document_signatures_user" ON "document_signatures" USING btree ("user_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_shifts_date" ON "shifts" USING btree ("shift_date" date_ops);--> statement-breakpoint
CREATE INDEX "idx_shifts_published" ON "shifts" USING btree ("is_published" bool_ops) WHERE (is_published = true);--> statement-breakpoint
CREATE INDEX "idx_shifts_year" ON "shifts" USING btree ("year" int4_ops);--> statement-breakpoint
CREATE INDEX "idx_document_reminders_document" ON "document_reminders" USING btree ("document_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_document_reminders_user" ON "document_reminders" USING btree ("user_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_important_dates_date" ON "important_dates" USING btree ("date" date_ops);--> statement-breakpoint
CREATE INDEX "idx_important_dates_year" ON "important_dates" USING btree ("year" int4_ops);--> statement-breakpoint
CREATE INDEX "idx_fee_assignments_user_year" ON "fee_assignments" USING btree ("user_id" int4_ops,"year" int4_ops);--> statement-breakpoint
CREATE INDEX "idx_fee_assignments_year" ON "fee_assignments" USING btree ("year" int4_ops);--> statement-breakpoint
CREATE INDEX "idx_discounts_applied_user_year" ON "discounts_applied" USING btree ("user_id" int4_ops,"year" int4_ops);--> statement-breakpoint
CREATE INDEX "idx_discounts_applied_year" ON "discounts_applied" USING btree ("year" int4_ops);--> statement-breakpoint
CREATE INDEX "idx_email_broadcasts_sent_at" ON "email_broadcasts" USING btree ("sent_at" timestamptz_ops);--> statement-breakpoint
CREATE INDEX "idx_email_broadcasts_year" ON "email_broadcasts" USING btree ("year" int4_ops);--> statement-breakpoint
CREATE INDEX "idx_email_logs_sent_at" ON "email_logs" USING btree ("sent_at" timestamptz_ops);--> statement-breakpoint
CREATE INDEX "idx_email_logs_type" ON "email_logs" USING btree ("email_type" text_ops);--> statement-breakpoint
CREATE INDEX "idx_email_logs_user" ON "email_logs" USING btree ("user_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_camp_history_user" ON "camp_history" USING btree ("user_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_admin_google_tokens_user_id" ON "admin_google_tokens" USING btree ("user_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_webhook_logs_created" ON "webhook_logs" USING btree ("created_at" timestamptz_ops);--> statement-breakpoint
CREATE INDEX "idx_webhook_logs_provider" ON "webhook_logs" USING btree ("provider" text_ops);--> statement-breakpoint
CREATE INDEX "idx_webhook_logs_status" ON "webhook_logs" USING btree ("processing_status" text_ops);--> statement-breakpoint
CREATE INDEX "idx_payments_date" ON "payments" USING btree ("payment_date" timestamptz_ops);--> statement-breakpoint
CREATE INDEX "idx_payments_refunded_at" ON "payments" USING btree ("refunded_at" timestamptz_ops) WHERE (refunded_at IS NOT NULL);--> statement-breakpoint
CREATE INDEX "idx_payments_transaction" ON "payments" USING btree ("givebutter_transaction_id" text_ops);--> statement-breakpoint
CREATE INDEX "idx_payments_user" ON "payments" USING btree ("user_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_dues_payments_category" ON "dues_payments" USING btree ("category" text_ops);--> statement-breakpoint
CREATE INDEX "idx_dues_payments_payment" ON "dues_payments" USING btree ("payment_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_dues_payments_refunded" ON "dues_payments" USING btree ("refunded" bool_ops) WHERE (refunded = true);--> statement-breakpoint
CREATE INDEX "idx_dues_payments_user" ON "dues_payments" USING btree ("user_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_application_audit_logs_actor" ON "application_audit_logs" USING btree ("actor_user_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_application_audit_logs_application" ON "application_audit_logs" USING btree ("application_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_application_audit_logs_created" ON "application_audit_logs" USING btree ("created_at" timestamptz_ops);--> statement-breakpoint
CREATE INDEX "idx_application_messages_application" ON "application_messages" USING btree ("application_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_application_messages_created" ON "application_messages" USING btree ("created_at" timestamptz_ops);--> statement-breakpoint
CREATE INDEX "idx_application_messages_direction" ON "application_messages" USING btree ("direction" text_ops);--> statement-breakpoint
CREATE INDEX "idx_application_messages_resend_id" ON "application_messages" USING btree ("resend_id" text_ops);--> statement-breakpoint
CREATE INDEX "idx_vendor_payments_due_date" ON "vendor_payments" USING btree ("due_date" date_ops);--> statement-breakpoint
CREATE INDEX "idx_vendor_payments_status" ON "vendor_payments" USING btree ("status" enum_ops);--> statement-breakpoint
CREATE INDEX "idx_vendor_payments_vendor_id" ON "vendor_payments" USING btree ("vendor_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_budget_items_category" ON "budget_items" USING btree ("category" enum_ops);--> statement-breakpoint
CREATE INDEX "idx_budget_items_year" ON "budget_items" USING btree ("year" int4_ops);--> statement-breakpoint
CREATE INDEX "idx_vendors_service_type" ON "vendors" USING btree ("service_type" enum_ops);--> statement-breakpoint
CREATE INDEX "idx_vendors_year" ON "vendors" USING btree ("year" int4_ops);--> statement-breakpoint
CREATE INDEX "idx_inventory_transactions_item" ON "inventory_transactions" USING btree ("item_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_profiles_admin_roles" ON "profiles" USING gin ("admin_roles" array_ops);--> statement-breakpoint
CREATE INDEX "idx_profiles_email" ON "profiles" USING btree ("email" text_ops);--> statement-breakpoint
CREATE INDEX "idx_profiles_first_name" ON "profiles" USING btree ("first_name" text_ops);--> statement-breakpoint
CREATE INDEX "idx_profiles_is_developer" ON "profiles" USING btree ("is_developer" bool_ops) WHERE (is_developer = true);--> statement-breakpoint
CREATE INDEX "idx_profiles_last_name" ON "profiles" USING btree ("last_name" text_ops);--> statement-breakpoint
CREATE INDEX "idx_profiles_onesignal_id" ON "profiles" USING btree ("onesignal_subscription_id" text_ops) WHERE (onesignal_subscription_id IS NOT NULL);--> statement-breakpoint
CREATE INDEX "idx_profiles_referral_code" ON "profiles" USING btree ("referral_code" text_ops);--> statement-breakpoint
CREATE INDEX "idx_profiles_referred_by" ON "profiles" USING btree ("referred_by_user_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_profiles_role" ON "profiles" USING btree ("role" text_ops);--> statement-breakpoint
CREATE INDEX "idx_profiles_shift_capabilities" ON "profiles" USING gin ("shift_capabilities" array_ops);--> statement-breakpoint
CREATE INDEX "idx_profiles_status" ON "profiles" USING btree ("status" text_ops);--> statement-breakpoint
CREATE INDEX "idx_profiles_ticket_status" ON "profiles" USING btree ("ticket_status" enum_ops);--> statement-breakpoint
CREATE INDEX "idx_profiles_transport" ON "profiles" USING btree ("transport_mode" enum_ops);--> statement-breakpoint
CREATE INDEX "idx_task_comments_task" ON "task_comments" USING btree ("task_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_email_broadcast_recipients_broadcast" ON "email_broadcast_recipients" USING btree ("broadcast_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_email_broadcast_recipients_user" ON "email_broadcast_recipients" USING btree ("user_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_email_filter_presets_system" ON "email_filter_presets" USING btree ("is_system" bool_ops);--> statement-breakpoint
CREATE INDEX "idx_chat_groups_active" ON "chat_groups" USING btree ("is_active" bool_ops);--> statement-breakpoint
CREATE INDEX "idx_chat_groups_platform" ON "chat_groups" USING btree ("platform" text_ops);--> statement-breakpoint
CREATE INDEX "idx_phone_verifications_phone" ON "phone_verifications" USING btree ("phone_number" text_ops);--> statement-breakpoint
CREATE INDEX "idx_phone_verifications_user" ON "phone_verifications" USING btree ("user_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_chat_access_logs_group" ON "chat_group_access_logs" USING btree ("chat_group_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_chat_access_logs_user" ON "chat_group_access_logs" USING btree ("user_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_rideshare_offers_date" ON "rideshare_offers" USING btree ("departure_date" date_ops);--> statement-breakpoint
CREATE INDEX "idx_rideshare_offers_driver" ON "rideshare_offers" USING btree ("driver_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_rideshare_offers_year" ON "rideshare_offers" USING btree ("year" int4_ops);--> statement-breakpoint
CREATE INDEX "idx_rideshare_will_call" ON "rideshare_offers" USING btree ("will_call_stop" bool_ops) WHERE (will_call_stop = true);--> statement-breakpoint
CREATE INDEX "idx_meetings_year" ON "meetings" USING btree ("year" int4_ops);--> statement-breakpoint
CREATE INDEX "idx_meeting_date_options_meeting" ON "meeting_date_options" USING btree ("meeting_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_meeting_rsvps_meeting" ON "meeting_rsvps" USING btree ("meeting_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_meeting_rsvps_user" ON "meeting_rsvps" USING btree ("user_id" uuid_ops);--> statement-breakpoint
CREATE UNIQUE INDEX "idx_sap_assignments_sap_number" ON "sap_assignments" USING btree ("sap_number" text_ops) WHERE (sap_number IS NOT NULL);--> statement-breakpoint
CREATE INDEX "idx_sap_assignments_user" ON "sap_assignments" USING btree ("user_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_sap_assignments_year" ON "sap_assignments" USING btree ("year" int4_ops);--> statement-breakpoint
CREATE INDEX "idx_rideshare_requests_passenger" ON "rideshare_requests" USING btree ("passenger_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_rideshare_requests_year" ON "rideshare_requests" USING btree ("year" int4_ops);--> statement-breakpoint
CREATE INDEX "idx_caravans_year" ON "caravans" USING btree ("year" int4_ops);--> statement-breakpoint
CREATE INDEX "idx_caravan_vehicles_caravan" ON "caravan_vehicles" USING btree ("caravan_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_rideshare_passengers_offer" ON "rideshare_passengers" USING btree ("offer_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_sap_day_allocations_year" ON "sap_day_allocations" USING btree ("year" int4_ops);--> statement-breakpoint
CREATE INDEX "idx_device_tokens_active" ON "device_tokens" USING btree ("is_active" bool_ops) WHERE (is_active = true);--> statement-breakpoint
CREATE INDEX "idx_device_tokens_platform" ON "device_tokens" USING btree ("platform" text_ops);--> statement-breakpoint
CREATE INDEX "idx_device_tokens_user_id" ON "device_tokens" USING btree ("user_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_bike_inventory_status" ON "bike_inventory" USING btree ("status" text_ops);--> statement-breakpoint
CREATE INDEX "idx_bike_inventory_type" ON "bike_inventory" USING btree ("type_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_bike_ownership" ON "bike_inventory" USING btree ("ownership_type" enum_ops);--> statement-breakpoint
CREATE INDEX "idx_bike_rentals_member" ON "bike_rentals" USING btree ("member_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_bike_rentals_status" ON "bike_rentals" USING btree ("status" text_ops);--> statement-breakpoint
CREATE INDEX "idx_bike_rentals_year" ON "bike_rentals" USING btree ("year" int4_ops);--> statement-breakpoint
CREATE INDEX "idx_shift_signups_role" ON "shift_signups" USING btree ("role" text_ops);--> statement-breakpoint
CREATE INDEX "idx_shift_signups_shift" ON "shift_signups" USING btree ("shift_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_shift_signups_user" ON "shift_signups" USING btree ("user_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_inventory_condition" ON "inventory_items" USING btree ("condition_status" enum_ops);--> statement-breakpoint
CREATE INDEX "idx_inventory_items_category" ON "inventory_items" USING btree ("category" enum_ops);--> statement-breakpoint
CREATE INDEX "idx_inventory_items_location" ON "inventory_items" USING btree ("location" enum_ops);--> statement-breakpoint
CREATE INDEX "idx_inventory_items_year" ON "inventory_items" USING btree ("year" int4_ops);--> statement-breakpoint
CREATE INDEX "idx_inventory_load_order" ON "inventory_items" USING btree ("location" enum_ops,"packing_priority" enum_ops);--> statement-breakpoint
CREATE INDEX "idx_menu_items_meal" ON "menu_items" USING btree ("meal_type" text_ops);--> statement-breakpoint
CREATE INDEX "idx_menu_items_year_date" ON "menu_items" USING btree ("year" int4_ops,"date" int4_ops);--> statement-breakpoint
CREATE INDEX "idx_summer_camp_tasks_event" ON "summer_camp_tasks" USING btree ("event_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_summer_camp_task_signups_task" ON "summer_camp_task_signups" USING btree ("task_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_summer_camp_task_signups_user" ON "summer_camp_task_signups" USING btree ("user_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_menu_ingredients_item" ON "menu_ingredients" USING btree ("menu_item_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_kitchen_daily_notes_date" ON "kitchen_daily_notes" USING btree ("year" int4_ops,"date" date_ops);--> statement-breakpoint
CREATE INDEX "idx_tasks_assignee" ON "tasks" USING btree ("assignee_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_tasks_due_date" ON "tasks" USING btree ("due_date" date_ops);--> statement-breakpoint
CREATE INDEX "idx_tasks_min_people" ON "tasks" USING btree ("min_people_required" int4_ops) WHERE (min_people_required > 1);--> statement-breakpoint
CREATE INDEX "idx_tasks_parent" ON "tasks" USING btree ("parent_task_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_tasks_phase" ON "tasks" USING btree ("phase" enum_ops);--> statement-breakpoint
CREATE INDEX "idx_tasks_status" ON "tasks" USING btree ("status" enum_ops);--> statement-breakpoint
CREATE INDEX "idx_tasks_team" ON "tasks" USING btree ("team" enum_ops);--> statement-breakpoint
CREATE INDEX "idx_tasks_year" ON "tasks" USING btree ("year" int4_ops);--> statement-breakpoint
CREATE INDEX "idx_waffolympics_teams_year" ON "waffolympics_teams" USING btree ("year" int4_ops);--> statement-breakpoint
CREATE INDEX "idx_waffolympics_team_members_team" ON "waffolympics_team_members" USING btree ("team_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_waffolympics_team_members_user" ON "waffolympics_team_members" USING btree ("user_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_waffolympics_events_year" ON "waffolympics_events" USING btree ("year" int4_ops);--> statement-breakpoint
CREATE INDEX "idx_waffolympics_medals_year" ON "waffolympics_medals" USING btree ("year" int4_ops);--> statement-breakpoint
CREATE INDEX "idx_waffolympics_roles_event" ON "waffolympics_roles" USING btree ("event_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_interviewers_active" ON "interviewers" USING btree ("is_active" bool_ops) WHERE (is_active = true);--> statement-breakpoint
CREATE INDEX "idx_availability_interviewer" ON "interviewer_availability" USING btree ("interviewer_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_overrides_date" ON "availability_overrides" USING btree ("interviewer_id" date_ops,"override_date" date_ops);--> statement-breakpoint
CREATE INDEX "idx_bookings_application" ON "interview_bookings" USING btree ("application_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_bookings_interviewer_time" ON "interview_bookings" USING btree ("interviewer_id" timestamptz_ops,"starts_at" timestamptz_ops) WHERE (status = 'confirmed'::text);--> statement-breakpoint
CREATE INDEX "idx_bookings_status" ON "interview_bookings" USING btree ("status" timestamptz_ops,"starts_at" timestamptz_ops);--> statement-breakpoint
CREATE INDEX "idx_notification_log_status" ON "notification_log" USING btree ("status" text_ops,"created_at" text_ops) WHERE (status = 'pending'::text);--> statement-breakpoint
CREATE INDEX "idx_chat_group_invitations_chat_group_id" ON "chat_group_invitations" USING btree ("chat_group_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_chat_group_invitations_joined_at" ON "chat_group_invitations" USING btree ("joined_at" timestamptz_ops) WHERE (joined_at IS NULL);--> statement-breakpoint
CREATE INDEX "idx_chat_group_invitations_user_id" ON "chat_group_invitations" USING btree ("user_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_member_packing_items_user_year" ON "member_packing_items" USING btree ("user_id" int4_ops,"year" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_member_custom_packing_items_user_year" ON "member_custom_packing_items" USING btree ("user_id" int4_ops,"year" int4_ops);--> statement-breakpoint
CREATE INDEX "idx_audit_logs_audited_at" ON "inventory_audit_logs" USING btree ("audited_at" timestamptz_ops);--> statement-breakpoint
CREATE INDEX "idx_audit_logs_item" ON "inventory_audit_logs" USING btree ("item_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_member_tag_assignments_tag" ON "member_tag_assignments" USING btree ("tag_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_member_tag_assignments_user" ON "member_tag_assignments" USING btree ("user_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "listing_images_listing_id_idx" ON "listing_images" USING btree ("listing_id" uuid_ops);--> statement-breakpoint
CREATE INDEX "idx_listings_category_subcategory" ON "listings" USING btree ("category" text_ops,"subcategory" text_ops);--> statement-breakpoint
CREATE INDEX "idx_listings_subcategory" ON "listings" USING btree ("subcategory" text_ops) WHERE (subcategory IS NOT NULL);--> statement-breakpoint
CREATE INDEX "listings_category_idx" ON "listings" USING btree ("category" text_ops);--> statement-breakpoint
CREATE INDEX "listings_created_at_idx" ON "listings" USING btree ("created_at" timestamptz_ops);--> statement-breakpoint
CREATE INDEX "listings_search_idx" ON "listings" USING gin ("search_vector" tsvector_ops);--> statement-breakpoint
CREATE INDEX "listings_status_idx" ON "listings" USING btree ("status" text_ops);--> statement-breakpoint
CREATE INDEX "listings_user_id_idx" ON "listings" USING btree ("user_id" uuid_ops);--> statement-breakpoint
CREATE VIEW "public"."user_payment_status" AS (SELECT id AS user_id, name, email, EXTRACT(year FROM now())::integer AS year, get_amount_owed(id, EXTRACT(year FROM now())::integer) AS amount_owed, get_amount_paid(id, EXTRACT(year FROM now())::integer) AS amount_paid, COALESCE(get_amount_owed(id, EXTRACT(year FROM now())::integer), 0::numeric) - COALESCE(get_amount_paid(id, EXTRACT(year FROM now())::integer), 0::numeric) AS balance, get_payment_status(id, EXTRACT(year FROM now())::integer) AS payment_status FROM profiles p);--> statement-breakpoint
CREATE VIEW "public"."shelter_occupancy" AS (SELECT s.id AS shelter_id, s.name AS shelter_name, s.shelter_type, s.rv_amperage, s.max_occupants, owner.name AS owner_name, owner.id AS owner_id, array_agg(DISTINCT member.name ORDER BY member.name) FILTER (WHERE member.name IS NOT NULL) AS members, count(DISTINCT sa.user_id) AS occupant_count FROM shelters s LEFT JOIN profiles owner ON s.owner_user_id = owner.id LEFT JOIN shelter_assignments sa ON s.id = sa.shelter_id LEFT JOIN profiles member ON sa.user_id = member.id GROUP BY s.id, s.name, s.shelter_type, s.rv_amperage, s.max_occupants, owner.name, owner.id ORDER BY s.name);--> statement-breakpoint
CREATE VIEW "public"."shift_eligibility_pool" AS (SELECT s.id AS shift_id, s.shift_date, st.name AS shift_type, p.id AS profile_id, p.name AS member_name, CASE WHEN p.arrival_date IS NULL OR p.departure_date IS NULL THEN false WHEN s.shift_date >= p.arrival_date AND s.shift_date <= p.departure_date THEN true ELSE false END AS is_eligible FROM shifts s JOIN shift_types st ON s.shift_type_id = st.id CROSS JOIN profiles p WHERE (p.role = ANY (ARRAY['member'::text, 'admin'::text])) AND p.is_attending_this_year = true ORDER BY s.shift_date, st.name, p.name);--> statement-breakpoint
CREATE VIEW "public"."ticket_gaps" AS (SELECT p.id AS user_id, p.name, p.email, p.ticket_status, p.status AS member_status, a.status AS application_status FROM profiles p LEFT JOIN applications a ON a.user_id = p.id AND a.year::numeric = EXTRACT(year FROM CURRENT_DATE) WHERE p.ticket_status = 'need_ticket'::ticket_status AND (p.status = 'active'::text OR a.status = 'approved'::text) ORDER BY p.name);--> statement-breakpoint
CREATE VIEW "public"."sap_summary" AS (SELECT sa.year, alloc.total_allocated, count(sa.id) AS assigned_count, alloc.total_allocated - count(sa.id) AS remaining, array_agg(jsonb_build_object('user_id', sa.user_id, 'name', p.name, 'vehicle', sa.vehicle_description)) AS assignments FROM sap_allocations alloc LEFT JOIN sap_assignments sa ON sa.year = alloc.year LEFT JOIN profiles p ON p.id = sa.user_id GROUP BY sa.year, alloc.total_allocated, alloc.year);--> statement-breakpoint
CREATE VIEW "public"."overdue_tasks" AS (SELECT t.id, t.title, t.description, t.phase, t.priority, t.status, t.team, t.estimated_duration_hours, t.due_date, t.assignee_id, t.completed_at, t.completed_by, t.dependencies, t.notes, t.year, t.created_at, t.updated_at, t.min_people_required, t.is_safety_critical, p.name AS assignee_name FROM tasks t LEFT JOIN profiles p ON p.id = t.assignee_id WHERE t.due_date < CURRENT_DATE AND (t.status <> ALL (ARRAY['completed'::task_status, 'cancelled'::task_status])) AND t.year::numeric = EXTRACT(year FROM CURRENT_DATE) ORDER BY t.due_date, t.priority DESC);--> statement-breakpoint
CREATE VIEW "public"."interviewer_workload" AS (SELECT p.id AS interviewer_id, p.name AS interviewer_name, count(a.id) FILTER (WHERE a.status = ANY (ARRAY['invite_sent'::text, 'interview_scheduled'::text])) AS pending_interviews, count(a.id) FILTER (WHERE a.status = 'interviewed'::text) AS completed_interviews, count(a.id) AS total_assigned, max(a.reviewed_at) AS last_assigned_at FROM profiles p LEFT JOIN applications a ON a.assigned_interviewer_id = p.id AND a.year::numeric = EXTRACT(year FROM CURRENT_DATE) WHERE p.role = 'admin'::text GROUP BY p.id, p.name ORDER BY (count(a.id) FILTER (WHERE a.status = ANY (ARRAY['invite_sent'::text, 'interview_scheduled'::text]))), (max(a.reviewed_at)) NULLS FIRST);--> statement-breakpoint
CREATE VIEW "public"."mob_required_tasks" AS (SELECT t.id, t.title, t.description, t.phase, t.priority, t.status, t.team, t.estimated_duration_hours, t.due_date, t.assignee_id, t.completed_at, t.completed_by, t.dependencies, t.notes, t.year, t.created_at, t.updated_at, t.min_people_required, t.is_safety_critical, p.name AS assignee_name, CASE WHEN t.min_people_required >= 8 THEN 'Full Camp Rally'::text WHEN t.min_people_required >= 4 THEN 'Mob Required'::text ELSE 'Standard'::text END AS coordination_level FROM tasks t LEFT JOIN profiles p ON p.id = t.assignee_id WHERE t.min_people_required > 1 AND (t.status <> ALL (ARRAY['completed'::task_status, 'cancelled'::task_status])) AND t.year::numeric = EXTRACT(year FROM CURRENT_DATE) ORDER BY t.min_people_required DESC, t.priority DESC);--> statement-breakpoint
CREATE VIEW "public"."will_call_rides" AS (SELECT ro.id AS offer_id, ro.departure_city, ro.departure_date, ro.departure_time, ro.seats_available, d.name AS driver_name, ro.will_call_stop FROM rideshare_offers ro JOIN profiles d ON d.id = ro.driver_id WHERE ro.will_call_stop = true AND ro.is_active = true AND ro.year::numeric = EXTRACT(year FROM CURRENT_DATE) ORDER BY ro.departure_date, ro.departure_time);--> statement-breakpoint
CREATE VIEW "public"."member_stored_bikes" AS (SELECT bi.id, bi.bike_id, bt.name AS bike_type, p.name AS owner_name, bi.notes FROM bike_inventory bi JOIN bike_types bt ON bt.id = bi.type_id LEFT JOIN profiles p ON p.id = bi.owner_id WHERE bi.ownership_type = 'member_stored'::bike_ownership ORDER BY p.name, bi.bike_id);--> statement-breakpoint
CREATE VIEW "public"."user_payment_breakdown" AS (SELECT id AS user_id, name, email, EXTRACT(year FROM now())::integer AS year, COALESCE(( SELECT sum(ft.amount) AS sum FROM fee_assignments fa JOIN fee_tiers ft ON ft.id = fa.fee_tier_id WHERE fa.user_id = p.id AND fa.year = EXTRACT(year FROM now())::integer AND fa.fee_type = 'base'::text), 0::numeric) AS base_dues_owed, COALESCE(( SELECT sum(ft.amount) AS sum FROM fee_assignments fa JOIN fee_tiers ft ON ft.id = fa.fee_tier_id WHERE fa.user_id = p.id AND fa.year = EXTRACT(year FROM now())::integer AND fa.fee_type = 'addon'::text), 0::numeric) AS addon_dues_owed, COALESCE(( SELECT sum(dp.total) AS sum FROM dues_payments dp JOIN payments pay ON pay.id = dp.payment_id WHERE dp.user_id = p.id AND dp.dues_type = 'base_dues'::dues_type AND pay.payment_status = 'succeeded'::text AND dp.year = EXTRACT(year FROM now())::integer), 0::numeric) AS base_dues_paid, COALESCE(( SELECT sum(dp.total) AS sum FROM dues_payments dp JOIN payments pay ON pay.id = dp.payment_id WHERE dp.user_id = p.id AND (dp.dues_type = ANY (ARRAY['rv_30amp'::dues_type, 'rv_50amp'::dues_type])) AND pay.payment_status = 'succeeded'::text AND dp.year = EXTRACT(year FROM now())::integer), 0::numeric) AS rv_dues_paid, COALESCE(( SELECT sum(dp.total) AS sum FROM dues_payments dp JOIN payments pay ON pay.id = dp.payment_id WHERE dp.user_id = p.id AND dp.dues_type = 'donation'::dues_type AND pay.payment_status = 'succeeded'::text AND dp.year = EXTRACT(year FROM now())::integer), 0::numeric) AS donations_paid FROM profiles p);--> statement-breakpoint
CREATE VIEW "public"."liability_alerts" AS (SELECT id AS user_id, name, email, phone, arrival_date, arrival_date - CURRENT_DATE AS days_until_arrival, CASE WHEN arrival_date = CURRENT_DATE THEN 'arriving_today'::text WHEN arrival_date = (CURRENT_DATE + 1) THEN 'arriving_tomorrow'::text ELSE 'arriving_soon'::text END AS urgency, COALESCE(( SELECT array_agg(d.name ORDER BY d.name) AS array_agg FROM documents d WHERE d.document_type = 'required'::text AND d.is_active = true AND d.year::numeric = EXTRACT(year FROM CURRENT_DATE) AND NOT (EXISTS ( SELECT 1 FROM document_signatures ds WHERE ds.document_id = d.id AND ds.user_id = p.id))), ARRAY[]::text[]) AS unsigned_documents FROM profiles p WHERE (role = ANY (ARRAY['member'::text, 'admin'::text])) AND is_attending_this_year = true AND arrival_date IS NOT NULL AND arrival_date <= (CURRENT_DATE + '2 days'::interval) AND arrival_date >= CURRENT_DATE AND (EXISTS ( SELECT 1 FROM documents d WHERE d.document_type = 'required'::text AND d.is_active = true AND d.year::numeric = EXTRACT(year FROM CURRENT_DATE) AND NOT (EXISTS ( SELECT 1 FROM document_signatures ds WHERE ds.document_id = d.id AND ds.user_id = p.id)))) ORDER BY arrival_date, name);--> statement-breakpoint
CREATE VIEW "public"."shift_gap_members" AS (SELECT id AS user_id, name, email, phone, arrival_date, departure_date, departure_date - arrival_date AS days_attending, ( SELECT count(*) AS count FROM shift_signups ss WHERE ss.user_id = p.id AND ss.status <> 'cancelled'::text) AS shift_count FROM profiles p WHERE (role = ANY (ARRAY['member'::text, 'admin'::text])) AND is_attending_this_year = true AND status = 'active'::text AND arrival_date IS NOT NULL AND departure_date IS NOT NULL AND NOT (EXISTS ( SELECT 1 FROM shift_signups ss WHERE ss.user_id = p.id AND ss.status <> 'cancelled'::text)) ORDER BY name);--> statement-breakpoint
CREATE VIEW "public"."vendor_payment_summary" AS (SELECT v.id AS vendor_id, v.name AS vendor_name, v.service_type, v.vendor_type, v.year, count(vp.id) AS total_payments, sum( CASE WHEN vp.status = 'paid'::payment_status THEN 1 ELSE 0 END) AS paid_count, sum( CASE WHEN vp.status = 'pending'::payment_status THEN 1 ELSE 0 END) AS pending_count, sum( CASE WHEN vp.status = 'overdue'::payment_status THEN 1 ELSE 0 END) AS overdue_count, sum(vp.amount) AS total_amount, sum( CASE WHEN vp.status = 'paid'::payment_status THEN vp.amount ELSE 0::numeric END) AS paid_amount, sum( CASE WHEN vp.status = ANY (ARRAY['pending'::payment_status, 'overdue'::payment_status]) THEN vp.amount ELSE 0::numeric END) AS outstanding_amount FROM vendors v LEFT JOIN vendor_payments vp ON vp.vendor_id = v.id GROUP BY v.id, v.name, v.service_type, v.vendor_type, v.year);--> statement-breakpoint
CREATE VIEW "public"."member_dues_status" AS (SELECT id AS user_id, name, email, status AS member_status, EXTRACT(year FROM now())::integer AS year, (EXISTS ( SELECT 1 FROM dues_payments dp JOIN payments pay ON pay.id = dp.payment_id WHERE dp.user_id = p.id AND (dp.dues_type = ANY (ARRAY['base_dues'::dues_type, 'standard_dues'::dues_type, 'supporter_dues'::dues_type, 'patron_dues'::dues_type])) AND pay.payment_status = 'succeeded'::text AND dp.year = EXTRACT(year FROM now())::integer)) AS has_paid_base_dues, (EXISTS ( SELECT 1 FROM dues_payments dp JOIN payments pay ON pay.id = dp.payment_id WHERE dp.user_id = p.id AND (dp.dues_type = ANY (ARRAY['rv_30amp'::dues_type, 'rv_50amp'::dues_type])) AND pay.payment_status = 'succeeded'::text AND dp.year = EXTRACT(year FROM now())::integer)) AS has_paid_rv_dues, ( SELECT dp.dues_type::text AS dues_type FROM dues_payments dp JOIN payments pay ON pay.id = dp.payment_id WHERE dp.user_id = p.id AND (dp.dues_type = ANY (ARRAY['rv_30amp'::dues_type, 'rv_50amp'::dues_type])) AND pay.payment_status = 'succeeded'::text AND dp.year = EXTRACT(year FROM now())::integer LIMIT 1) AS rv_type, COALESCE(( SELECT sum(dp.total) AS sum FROM dues_payments dp JOIN payments pay ON pay.id = dp.payment_id WHERE dp.user_id = p.id AND pay.payment_status = 'succeeded'::text AND dp.year = EXTRACT(year FROM now())::integer AND (dp.dues_type = ANY (ARRAY['base_dues'::dues_type, 'standard_dues'::dues_type, 'supporter_dues'::dues_type, 'patron_dues'::dues_type, 'rv_30amp'::dues_type, 'rv_50amp'::dues_type]))), 0::numeric) AS total_paid, COALESCE(( SELECT sum(dp.total) AS sum FROM dues_payments dp JOIN payments pay ON pay.id = dp.payment_id WHERE dp.user_id = p.id AND pay.payment_status = 'succeeded'::text AND dp.year = EXTRACT(year FROM now())::integer AND dp.dues_type = 'donation'::dues_type), 0::numeric) AS total_donations, (EXISTS ( SELECT 1 FROM shelters s WHERE s.owner_user_id = p.id AND (s.shelter_type = ANY (ARRAY['rv'::text, 'trailer'::text])) AND s.year = EXTRACT(year FROM now())::integer)) AS owns_rv_shelter, ( SELECT s.rv_amperage FROM shelters s WHERE s.owner_user_id = p.id AND (s.shelter_type = ANY (ARRAY['rv'::text, 'trailer'::text])) AND s.year = EXTRACT(year FROM now())::integer LIMIT 1) AS rv_amperage FROM profiles p WHERE (status = ANY (ARRAY['approved'::text, 'active'::text])) OR (role = ANY (ARRAY['admin'::text, 'super_admin'::text])) ORDER BY name);--> statement-breakpoint
CREATE VIEW "public"."dues_summary" AS (SELECT ft.year, CASE ft.name WHEN 'base'::text THEN 'base_dues'::text WHEN 'standard'::text THEN 'standard_dues'::text WHEN 'supporter'::text THEN 'supporter_dues'::text WHEN 'patron'::text THEN 'patron_dues'::text ELSE ft.name END AS dues_type, ft.display_name, ft.amount AS tier_price, count(DISTINCT dp.user_id) AS member_count, COALESCE(sum(dp.total), 0::numeric) AS total_collected, count(dp.id) AS payment_count FROM fee_tiers ft LEFT JOIN dues_payments dp ON dp.dues_type::text = CASE ft.name WHEN 'base'::text THEN 'base_dues'::text WHEN 'standard'::text THEN 'standard_dues'::text WHEN 'supporter'::text THEN 'supporter_dues'::text WHEN 'patron'::text THEN 'patron_dues'::text ELSE ft.name END AND dp.year = ft.year LEFT JOIN payments pay ON pay.id = dp.payment_id AND pay.payment_status = 'succeeded'::text WHERE ft.is_active = true GROUP BY ft.year, ft.name, ft.display_name, ft.amount UNION ALL SELECT dp.year, dp.dues_type::text AS dues_type, 'Donations'::text AS display_name, NULL::numeric AS tier_price, count(DISTINCT dp.user_id) AS member_count, COALESCE(sum(dp.total), 0::numeric) AS total_collected, count(dp.id) AS payment_count FROM dues_payments dp JOIN payments pay ON pay.id = dp.payment_id AND pay.payment_status = 'succeeded'::text WHERE dp.dues_type = 'donation'::dues_type GROUP BY dp.year, dp.dues_type UNION ALL SELECT dp.year, dp.dues_type::text AS dues_type, 'Other'::text AS display_name, NULL::numeric AS tier_price, count(DISTINCT dp.user_id) AS member_count, COALESCE(sum(dp.total), 0::numeric) AS total_collected, count(dp.id) AS payment_count FROM dues_payments dp JOIN payments pay ON pay.id = dp.payment_id AND pay.payment_status = 'succeeded'::text WHERE dp.dues_type = 'other'::dues_type GROUP BY dp.year, dp.dues_type ORDER BY 1 DESC, 2);--> statement-breakpoint
CREATE VIEW "public"."shift_details" AS (SELECT s.id, s.shift_date, s.start_time, s.end_time, s.max_slots, s.notes, s.year, st.id AS shift_type_id, st.name AS shift_type_name, st.description AS shift_type_description, st.duration_hours, count(ss.id) FILTER (WHERE ss.status <> 'cancelled'::text) AS current_signups, s.max_slots - count(ss.id) FILTER (WHERE ss.status <> 'cancelled'::text) AS available_slots FROM shifts s JOIN shift_types st ON s.shift_type_id = st.id LEFT JOIN shift_signups ss ON s.id = ss.shift_id GROUP BY s.id, st.id);--> statement-breakpoint
CREATE VIEW "public"."user_shift_eligibility" AS (SELECT p.id AS user_id, s.id AS shift_id, s.shift_date, CASE WHEN p.arrival_date IS NULL OR p.departure_date IS NULL THEN false WHEN s.shift_date >= p.arrival_date AND s.shift_date <= p.departure_date THEN true ELSE false END AS is_eligible, CASE WHEN p.is_build_week = true AND s.shift_date < '2026-08-25'::date THEN true ELSE false END AS is_build_week_shift FROM profiles p CROSS JOIN shifts s WHERE p.status = 'active'::text);--> statement-breakpoint
CREATE VIEW "public"."daily_headcount" AS (SELECT d.date_value, count(DISTINCT p.id) AS total_present, count(DISTINCT CASE WHEN 'vegan'::text = ANY (p.dietary_restrictions) THEN p.id ELSE NULL::uuid END) AS vegans, count(DISTINCT CASE WHEN 'vegetarian'::text = ANY (p.dietary_restrictions) THEN p.id ELSE NULL::uuid END) AS vegetarians, count(DISTINCT CASE WHEN 'gluten-free'::text = ANY (p.dietary_restrictions) THEN p.id ELSE NULL::uuid END) AS gluten_free, count(DISTINCT CASE WHEN 'dairy-free'::text = ANY (p.dietary_restrictions) THEN p.id ELSE NULL::uuid END) AS dairy_free, count(DISTINCT CASE WHEN 'nut-allergy'::text = ANY (p.dietary_restrictions) THEN p.id ELSE NULL::uuid END) AS nut_allergies FROM ( SELECT generate_series('2025-08-20'::date::timestamp with time zone, '2025-09-08'::date::timestamp with time zone, '1 day'::interval)::date AS date_value) d CROSS JOIN profiles p WHERE (p.role = ANY (ARRAY['member'::text, 'admin'::text])) AND p.is_attending_this_year = true AND (p.arrival_date IS NULL OR p.arrival_date <= d.date_value) AND (p.departure_date IS NULL OR p.departure_date >= d.date_value) GROUP BY d.date_value ORDER BY d.date_value);--> statement-breakpoint
CREATE VIEW "public"."rv_amperage_totals" AS (SELECT COALESCE(rv_amperage::text, 'Unknown'::text) AS amperage, count(*) AS rv_count, COALESCE(sum(rv_length_ft), 0::bigint) AS total_length_ft FROM shelters s WHERE shelter_type = 'rv'::text GROUP BY rv_amperage ORDER BY rv_amperage);--> statement-breakpoint
CREATE VIEW "public"."shelter_type_distribution" AS (SELECT s.shelter_type, count(*) AS shelter_count, COALESCE(sum(s.max_occupants), 0::bigint) AS total_capacity, count(DISTINCT sa.user_id) AS current_occupants FROM shelters s LEFT JOIN shelter_assignments sa ON s.id = sa.shelter_id GROUP BY s.shelter_type ORDER BY (count(*)) DESC);--> statement-breakpoint
CREATE VIEW "public"."build_week_headcount" AS (SELECT count(DISTINCT id) AS sap_count, count(DISTINCT CASE WHEN is_build_week = true THEN id ELSE NULL::uuid END) AS confirmed_build_week, count(DISTINCT CASE WHEN build_arrival_date IS NOT NULL THEN id ELSE NULL::uuid END) AS has_build_arrival FROM profiles p WHERE (role = ANY (ARRAY['member'::text, 'admin'::text])) AND is_attending_this_year = true AND (is_build_week = true OR arrival_date < '2025-08-25'::date));--> statement-breakpoint
CREATE VIEW "public"."strike_crew_headcount" AS (SELECT count(DISTINCT id) AS strike_crew_count FROM profiles p WHERE (role = ANY (ARRAY['member'::text, 'admin'::text])) AND is_attending_this_year = true AND (is_strike = true OR departure_date > '2025-09-01'::date));--> statement-breakpoint
CREATE VIEW "public"."tshirt_size_totals" AS (SELECT COALESCE(tshirt_size, 'Not specified'::text) AS size, count(*) AS count FROM profiles p WHERE (role = ANY (ARRAY['member'::text, 'admin'::text])) AND is_attending_this_year = true GROUP BY tshirt_size ORDER BY ( CASE tshirt_size WHEN 'XS'::text THEN 1 WHEN 'S'::text THEN 2 WHEN 'M'::text THEN 3 WHEN 'L'::text THEN 4 WHEN 'XL'::text THEN 5 WHEN '2XL'::text THEN 6 WHEN '3XL'::text THEN 7 ELSE 8 END));--> statement-breakpoint
CREATE VIEW "public"."budget_summary" AS (SELECT year, category, sum(estimated_amount) AS total_estimated, sum(COALESCE(actual_amount, 0::numeric)) AS total_actual, sum(estimated_amount) - sum(COALESCE(actual_amount, 0::numeric)) AS variance FROM budget_items GROUP BY year, category ORDER BY year DESC, category);--> statement-breakpoint
CREATE VIEW "public"."budget_totals" AS (SELECT year, sum(estimated_amount) AS total_budget, sum(COALESCE(actual_amount, 0::numeric)) AS total_spent, sum(estimated_amount) - sum(COALESCE(actual_amount, 0::numeric)) AS remaining FROM budget_items GROUP BY year ORDER BY year DESC);--> statement-breakpoint
CREATE VIEW "public"."email_broadcast_stats" AS (SELECT eb.id, eb.subject, eb.sent_at, eb.recipient_count, count(ebr.id) AS total_sent, count(ebr.delivered_at) AS delivered, count(ebr.opened_at) AS opened, count(ebr.clicked_at) AS clicked, count(ebr.bounced_at) AS bounced, CASE WHEN COALESCE(eb.recipient_count, 0) > 0 THEN round(count(ebr.opened_at)::numeric / eb.recipient_count::numeric * 100::numeric, 1) ELSE 0::numeric END AS open_rate, CASE WHEN count(ebr.opened_at) > 0 THEN round(count(ebr.clicked_at)::numeric / count(ebr.opened_at)::numeric * 100::numeric, 1) ELSE 0::numeric END AS click_rate FROM email_broadcasts eb LEFT JOIN email_broadcast_recipients ebr ON ebr.broadcast_id = eb.id GROUP BY eb.id, eb.subject, eb.sent_at, eb.recipient_count ORDER BY eb.sent_at DESC NULLS LAST);--> statement-breakpoint
CREATE VIEW "public"."kitchen_allergy_alerts" AS (SELECT p.arrival_date AS date, EXTRACT(year FROM p.arrival_date) AS year, array_agg(DISTINCT restriction.restriction) FILTER (WHERE restriction.restriction IS NOT NULL) AS dietary_restrictions, count(DISTINCT p.id) FILTER (WHERE p.has_epipen = true) AS epipen_count, count(DISTINCT p.id) AS total_with_restrictions FROM profiles p CROSS JOIN LATERAL unnest(p.dietary_restrictions) restriction(restriction) WHERE p.arrival_date IS NOT NULL AND p.dietary_restrictions IS NOT NULL AND array_length(p.dietary_restrictions, 1) > 0 GROUP BY p.arrival_date, (EXTRACT(year FROM p.arrival_date)));--> statement-breakpoint
CREATE VIEW "public"."inventory_by_location" AS (SELECT location, count(*) AS item_count, sum(quantity_on_hand) AS total_items, sum(quantity_on_hand::numeric * COALESCE(unit_cost, 0::numeric)) AS total_value FROM inventory_items GROUP BY location ORDER BY location);--> statement-breakpoint
CREATE VIEW "public"."build_week_tasks_by_day" AS (SELECT t.due_date, to_char(t.due_date::timestamp with time zone, 'Day'::text) AS day_name, t.due_date - (( SELECT min(tasks.due_date) AS min FROM tasks WHERE tasks.phase = 'build_week'::task_phase AND tasks.year = t.year)) + 1 AS build_day_number, t.id, t.title, t.description, t.team, t.priority, t.status, t.sort_order, t.assignee_id, t.min_people_required, t.is_safety_critical, t.needs_followup, t.notes, p.name AS assignee_name FROM tasks t LEFT JOIN profiles p ON p.id = t.assignee_id WHERE (t.phase = ANY (ARRAY['pre_event'::task_phase, 'build_week'::task_phase])) AND t.year::numeric = EXTRACT(year FROM CURRENT_DATE) ORDER BY t.due_date, t.sort_order, t.priority DESC);--> statement-breakpoint
CREATE VIEW "public"."tasks_by_phase" AS (SELECT phase, status, count(*) AS task_count, count(*) FILTER (WHERE status = 'completed'::task_status) AS completed_count, sum(estimated_duration_hours) AS total_hours, sum(estimated_duration_hours) FILTER (WHERE status = 'completed'::task_status) AS completed_hours FROM tasks GROUP BY phase, status ORDER BY phase, status);--> statement-breakpoint
CREATE VIEW "public"."tasks_by_team" AS (SELECT team, count(*) AS total_tasks, count(*) FILTER (WHERE status = 'not_started'::task_status) AS not_started, count(*) FILTER (WHERE status = 'in_progress'::task_status) AS in_progress, count(*) FILTER (WHERE status = 'completed'::task_status) AS completed, count(*) FILTER (WHERE status = 'blocked'::task_status) AS blocked, sum(estimated_duration_hours) AS total_hours FROM tasks GROUP BY team ORDER BY team);--> statement-breakpoint
CREATE VIEW "public"."task_tree" AS (WITH RECURSIVE tree AS ( SELECT tasks.id, tasks.title, tasks.parent_task_id, tasks.team, tasks.phase, tasks.status, tasks.priority, tasks.due_date, tasks.sort_order, tasks.needs_followup, tasks.year, 0 AS depth, ARRAY[tasks.id] AS path FROM tasks WHERE tasks.parent_task_id IS NULL UNION ALL SELECT t.id, t.title, t.parent_task_id, t.team, t.phase, t.status, t.priority, t.due_date, t.sort_order, t.needs_followup, t.year, tree_1.depth + 1, tree_1.path || t.id FROM tasks t JOIN tree tree_1 ON t.parent_task_id = tree_1.id WHERE NOT (t.id = ANY (tree_1.path)) ) SELECT tree.id, tree.title, tree.parent_task_id, tree.team, tree.phase, tree.status, tree.priority, tree.due_date, tree.sort_order, tree.needs_followup, tree.year, tree.depth, tree.path, parent.title AS parent_title, ( SELECT count(*) AS count FROM tasks c WHERE c.parent_task_id = tree.id) AS child_count, ( SELECT count(*) AS count FROM tasks c WHERE c.parent_task_id = tree.id AND c.status = 'completed'::task_status) AS completed_child_count FROM tree LEFT JOIN tasks parent ON parent.id = tree.parent_task_id ORDER BY tree.path, tree.sort_order);--> statement-breakpoint
CREATE VIEW "public"."container_manifest" AS (SELECT id, name, location, quantity_on_hand, condition_status, packing_priority, load_last, usage_category, CASE WHEN load_last = true THEN 'LOAD LAST - Keep Accessible'::text WHEN packing_priority < 25 THEN 'Load First'::text WHEN packing_priority < 75 THEN 'Normal'::text ELSE 'Load Near End'::text END AS load_instruction FROM inventory_items WHERE year::numeric = EXTRACT(year FROM CURRENT_DATE) AND location <> 'unknown'::inventory_location ORDER BY location, packing_priority, name);--> statement-breakpoint
CREATE VIEW "public"."kitchen_ingredient_needs" AS (SELECT m.name AS menu_item, m.meal_type, m.date, h.total_present AS headcount, m.per_capita_quantity, ceiling(h.total_present::numeric * COALESCE(m.per_capita_quantity, 1::numeric)) AS quantity_needed, m.description FROM menu_items m LEFT JOIN daily_headcount h ON h.date_value = m.date WHERE m.year::numeric = EXTRACT(year FROM CURRENT_DATE) ORDER BY m.date, m.meal_type);--> statement-breakpoint
CREATE VIEW "public"."bike_fleet_availability" AS (SELECT bt.id AS type_id, bt.name AS type_name, bt.daily_rate, bt.deposit_amount, count(bi.id) FILTER (WHERE bi.status = 'available'::text AND bi.ownership_type = 'camp_owned'::bike_ownership) AS available_count, count(bi.id) FILTER (WHERE bi.ownership_type = 'camp_owned'::bike_ownership) AS fleet_count, count(bi.id) FILTER (WHERE bi.ownership_type = 'member_stored'::bike_ownership) AS member_stored_count FROM bike_types bt LEFT JOIN bike_inventory bi ON bi.type_id = bt.id WHERE bt.is_active = true GROUP BY bt.id, bt.name, bt.daily_rate, bt.deposit_amount);--> statement-breakpoint
CREATE VIEW "public"."inventory_shopping_list" AS (SELECT i.id, i.name, i.category, i.quantity_on_hand, i.quantity_needed, GREATEST(0, i.quantity_needed - i.quantity_on_hand) AS quantity_to_buy, i.unit_cost, GREATEST(0, i.quantity_needed - i.quantity_on_hand)::numeric * COALESCE(i.unit_cost, 0::numeric) AS estimated_cost, i.purchase_url, i.notes, i.location, al.audited_at AS last_audited_at, al.audited_by AS last_audited_by FROM inventory_items i LEFT JOIN LATERAL ( SELECT inventory_audit_logs.audited_at, inventory_audit_logs.audited_by FROM inventory_audit_logs WHERE inventory_audit_logs.item_id = i.id ORDER BY inventory_audit_logs.audited_at DESC LIMIT 1) al ON true WHERE i.quantity_on_hand < i.quantity_needed ORDER BY i.category, i.name);--> statement-breakpoint
CREATE VIEW "public"."inventory_by_category" AS (SELECT category, count(*) AS item_count, sum(quantity_on_hand) AS total_items, sum( CASE WHEN quantity_on_hand < quantity_needed THEN 1 ELSE 0 END) AS items_to_purchase FROM inventory_items GROUP BY category ORDER BY category);--> statement-breakpoint
CREATE POLICY "applications_read_own" ON "applications" AS PERMISSIVE FOR SELECT TO public USING (((user_id = auth.uid()) OR is_admin()));--> statement-breakpoint
CREATE POLICY "applications_insert_own" ON "applications" AS PERMISSIVE FOR INSERT TO public;--> statement-breakpoint
CREATE POLICY "applications_update_own" ON "applications" AS PERMISSIVE FOR UPDATE TO public;--> statement-breakpoint
CREATE POLICY "applications_admin" ON "applications" AS PERMISSIVE FOR ALL TO public;--> statement-breakpoint
CREATE POLICY "Camp settings are readable by everyone" ON "camp_settings" AS PERMISSIVE FOR SELECT TO public USING (true);--> statement-breakpoint
CREATE POLICY "Admins can update camp settings" ON "camp_settings" AS PERMISSIVE FOR UPDATE TO public;--> statement-breakpoint
CREATE POLICY "Admins can insert camp settings" ON "camp_settings" AS PERMISSIVE FOR INSERT TO public;--> statement-breakpoint
CREATE POLICY "Admins can manage givebutter widgets" ON "givebutter_widgets" AS PERMISSIVE FOR ALL TO public USING ((EXISTS ( SELECT 1
   FROM profiles
  WHERE ((profiles.id = auth.uid()) AND (profiles.role = ANY (ARRAY['admin'::text, 'super_admin'::text]))))));--> statement-breakpoint
CREATE POLICY "Authenticated users can read active widgets" ON "givebutter_widgets" AS PERMISSIVE FOR SELECT TO public;--> statement-breakpoint
CREATE POLICY "Summer camp events visible to authenticated" ON "summer_camp_events" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((is_active = true));--> statement-breakpoint
CREATE POLICY "Admins can manage summer camp events" ON "summer_camp_events" AS PERMISSIVE FOR ALL TO "authenticated";--> statement-breakpoint
CREATE POLICY "Users can view own summer camp rsvp" ON "summer_camp_rsvps" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((user_id = auth.uid()));--> statement-breakpoint
CREATE POLICY "Users can manage own summer camp rsvp" ON "summer_camp_rsvps" AS PERMISSIVE FOR ALL TO "authenticated";--> statement-breakpoint
CREATE POLICY "Admins can manage all summer camp rsvps" ON "summer_camp_rsvps" AS PERMISSIVE FOR ALL TO "authenticated";--> statement-breakpoint
CREATE POLICY "shelter_assignments_read" ON "shelter_assignments" AS PERMISSIVE FOR SELECT TO public USING ((auth.uid() IS NOT NULL));--> statement-breakpoint
CREATE POLICY "shelter_assignments_admin" ON "shelter_assignments" AS PERMISSIVE FOR ALL TO public;--> statement-breakpoint
CREATE POLICY "shelter_assignments_owner_invite" ON "shelter_assignments" AS PERMISSIVE FOR INSERT TO "authenticated";--> statement-breakpoint
CREATE POLICY "shelter_assignments_invitee_respond" ON "shelter_assignments" AS PERMISSIVE FOR UPDATE TO "authenticated";--> statement-breakpoint
CREATE POLICY "Admin full access" ON "scholarships" AS PERMISSIVE FOR ALL TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM profiles
  WHERE ((profiles.id = auth.uid()) AND ((profiles.role = ANY (ARRAY['admin'::text, 'super_admin'::text])) OR ('finance'::text = ANY (profiles.admin_roles))))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM profiles
  WHERE ((profiles.id = auth.uid()) AND ((profiles.role = ANY (ARRAY['admin'::text, 'super_admin'::text])) OR ('finance'::text = ANY (profiles.admin_roles)))))));--> statement-breakpoint
CREATE POLICY "Members can view own scholarships" ON "scholarships" AS PERMISSIVE FOR SELECT TO "authenticated";--> statement-breakpoint
CREATE POLICY "Service role full access" ON "scholarships" AS PERMISSIVE FOR ALL TO "service_role";--> statement-breakpoint
CREATE POLICY "Admins can manage camp years" ON "camp_years" AS PERMISSIVE FOR ALL TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM profiles
  WHERE ((profiles.id = auth.uid()) AND (profiles.role = ANY (ARRAY['admin'::text, 'super_admin'::text]))))));--> statement-breakpoint
CREATE POLICY "Members can view camp years" ON "camp_years" AS PERMISSIVE FOR SELECT TO "authenticated";--> statement-breakpoint
CREATE POLICY "Admins can manage vendor quotes" ON "vendor_quotes" AS PERMISSIVE FOR ALL TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM profiles
  WHERE ((profiles.id = auth.uid()) AND (profiles.role = ANY (ARRAY['admin'::text, 'super_admin'::text]))))));--> statement-breakpoint
CREATE POLICY "Admins can manage checkin log" ON "checkin_log" AS PERMISSIVE FOR ALL TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM profiles
  WHERE ((profiles.id = auth.uid()) AND (profiles.role = ANY (ARRAY['admin'::text, 'super_admin'::text]))))));--> statement-breakpoint
CREATE POLICY "Members can view their own checkins" ON "checkin_log" AS PERMISSIVE FOR SELECT TO "authenticated";--> statement-breakpoint
CREATE POLICY "Admins can manage admin teams" ON "admin_teams" AS PERMISSIVE FOR ALL TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM profiles
  WHERE ((profiles.id = auth.uid()) AND (profiles.role = ANY (ARRAY['admin'::text, 'super_admin'::text]))))));--> statement-breakpoint
CREATE POLICY "Members can view admin teams" ON "admin_teams" AS PERMISSIVE FOR SELECT TO "authenticated";--> statement-breakpoint
CREATE POLICY "Admins can manage team members" ON "admin_team_members" AS PERMISSIVE FOR ALL TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM profiles
  WHERE ((profiles.id = auth.uid()) AND (profiles.role = ANY (ARRAY['admin'::text, 'super_admin'::text]))))));--> statement-breakpoint
CREATE POLICY "Members can view team members" ON "admin_team_members" AS PERMISSIVE FOR SELECT TO "authenticated";--> statement-breakpoint
CREATE POLICY "shelters_read" ON "shelters" AS PERMISSIVE FOR SELECT TO public USING ((auth.uid() IS NOT NULL));--> statement-breakpoint
CREATE POLICY "shelters_owner" ON "shelters" AS PERMISSIVE FOR UPDATE TO public;--> statement-breakpoint
CREATE POLICY "shelters_insert" ON "shelters" AS PERMISSIVE FOR INSERT TO public;--> statement-breakpoint
CREATE POLICY "shelters_admin" ON "shelters" AS PERMISSIVE FOR ALL TO public;--> statement-breakpoint
CREATE POLICY "shelters_owner_delete" ON "shelters" AS PERMISSIVE FOR DELETE TO public;--> statement-breakpoint
CREATE POLICY "fee_tiers_read" ON "fee_tiers" AS PERMISSIVE FOR SELECT TO public USING (true);--> statement-breakpoint
CREATE POLICY "fee_tiers_admin" ON "fee_tiers" AS PERMISSIVE FOR ALL TO public;--> statement-breakpoint
CREATE POLICY "pricing_windows_read" ON "pricing_windows" AS PERMISSIVE FOR SELECT TO public USING (true);--> statement-breakpoint
CREATE POLICY "pricing_windows_admin" ON "pricing_windows" AS PERMISSIVE FOR ALL TO public;--> statement-breakpoint
CREATE POLICY "discount_codes_admin" ON "discount_codes" AS PERMISSIVE FOR ALL TO public USING (is_admin());--> statement-breakpoint
CREATE POLICY "Finance admins can view discount codes" ON "discount_codes" AS PERMISSIVE FOR SELECT TO "authenticated";--> statement-breakpoint
CREATE POLICY "Finance admins can manage discount codes" ON "discount_codes" AS PERMISSIVE FOR ALL TO "authenticated";--> statement-breakpoint
CREATE POLICY "Service role full access on discount_codes" ON "discount_codes" AS PERMISSIVE FOR ALL TO "service_role";--> statement-breakpoint
CREATE POLICY "Service role can manage edit logs" ON "profile_edit_logs" AS PERMISSIVE FOR ALL TO public USING ((auth.role() = 'service_role'::text)) WITH CHECK ((auth.role() = 'service_role'::text));--> statement-breakpoint
CREATE POLICY "Admins can view edit logs" ON "profile_edit_logs" AS PERMISSIVE FOR SELECT TO public;--> statement-breakpoint
CREATE POLICY "documents_read" ON "documents" AS PERMISSIVE FOR SELECT TO public USING ((auth.uid() IS NOT NULL));--> statement-breakpoint
CREATE POLICY "documents_admin" ON "documents" AS PERMISSIVE FOR ALL TO public;--> statement-breakpoint
CREATE POLICY "document_signatures_read" ON "document_signatures" AS PERMISSIVE FOR SELECT TO public USING (((user_id = auth.uid()) OR is_admin()));--> statement-breakpoint
CREATE POLICY "document_signatures_insert" ON "document_signatures" AS PERMISSIVE FOR INSERT TO public;--> statement-breakpoint
CREATE POLICY "document_signatures_admin" ON "document_signatures" AS PERMISSIVE FOR ALL TO public;--> statement-breakpoint
CREATE POLICY "shift_types_read" ON "shift_types" AS PERMISSIVE FOR SELECT TO public USING (true);--> statement-breakpoint
CREATE POLICY "shift_types_admin" ON "shift_types" AS PERMISSIVE FOR ALL TO public;--> statement-breakpoint
CREATE POLICY "shifts_read" ON "shifts" AS PERMISSIVE FOR SELECT TO public USING ((auth.uid() IS NOT NULL));--> statement-breakpoint
CREATE POLICY "shifts_admin" ON "shifts" AS PERMISSIVE FOR ALL TO public;--> statement-breakpoint
CREATE POLICY "important_dates_read" ON "important_dates" AS PERMISSIVE FOR SELECT TO public USING (((auth.uid() IS NOT NULL) AND (is_visible = true)));--> statement-breakpoint
CREATE POLICY "important_dates_admin" ON "important_dates" AS PERMISSIVE FOR ALL TO public;--> statement-breakpoint
CREATE POLICY "fee_assignments_read_own" ON "fee_assignments" AS PERMISSIVE FOR SELECT TO public USING (((user_id = auth.uid()) OR is_admin()));--> statement-breakpoint
CREATE POLICY "fee_assignments_admin" ON "fee_assignments" AS PERMISSIVE FOR ALL TO public;--> statement-breakpoint
CREATE POLICY "discounts_applied_read_own" ON "discounts_applied" AS PERMISSIVE FOR SELECT TO public USING (((user_id = auth.uid()) OR is_admin()));--> statement-breakpoint
CREATE POLICY "discounts_applied_admin" ON "discounts_applied" AS PERMISSIVE FOR ALL TO public;--> statement-breakpoint
CREATE POLICY "Users can see their own discounts" ON "discounts_applied" AS PERMISSIVE FOR SELECT TO "authenticated";--> statement-breakpoint
CREATE POLICY "Finance admins can view all discounts" ON "discounts_applied" AS PERMISSIVE FOR SELECT TO "authenticated";--> statement-breakpoint
CREATE POLICY "Finance admins can manage discounts" ON "discounts_applied" AS PERMISSIVE FOR ALL TO "authenticated";--> statement-breakpoint
CREATE POLICY "Service role full access on discounts_applied" ON "discounts_applied" AS PERMISSIVE FOR ALL TO "service_role";--> statement-breakpoint
CREATE POLICY "email_broadcasts_admin" ON "email_broadcasts" AS PERMISSIVE FOR ALL TO public USING (is_admin());--> statement-breakpoint
CREATE POLICY "email_logs_read_own" ON "email_logs" AS PERMISSIVE FOR SELECT TO public USING (((user_id = auth.uid()) OR is_admin()));--> statement-breakpoint
CREATE POLICY "email_logs_admin" ON "email_logs" AS PERMISSIVE FOR ALL TO public;--> statement-breakpoint
CREATE POLICY "camp_history_read" ON "camp_history" AS PERMISSIVE FOR SELECT TO public USING (((user_id = auth.uid()) OR is_admin()));--> statement-breakpoint
CREATE POLICY "camp_history_own" ON "camp_history" AS PERMISSIVE FOR ALL TO public;--> statement-breakpoint
CREATE POLICY "camp_history_admin" ON "camp_history" AS PERMISSIVE FOR ALL TO public;--> statement-breakpoint
CREATE POLICY "Admins can read own tokens" ON "admin_google_tokens" AS PERMISSIVE FOR SELECT TO public USING (((auth.uid() = user_id) AND (EXISTS ( SELECT 1
   FROM profiles
  WHERE ((profiles.id = auth.uid()) AND (profiles.role = ANY (ARRAY['admin'::text, 'super_admin'::text])))))));--> statement-breakpoint
CREATE POLICY "Admins can insert own tokens" ON "admin_google_tokens" AS PERMISSIVE FOR INSERT TO public;--> statement-breakpoint
CREATE POLICY "Admins can update own tokens" ON "admin_google_tokens" AS PERMISSIVE FOR UPDATE TO public;--> statement-breakpoint
CREATE POLICY "Admins can delete own tokens" ON "admin_google_tokens" AS PERMISSIVE FOR DELETE TO public;--> statement-breakpoint
CREATE POLICY "webhook_logs_admin" ON "webhook_logs" AS PERMISSIVE FOR ALL TO public USING (is_admin());--> statement-breakpoint
CREATE POLICY "payments_read_own" ON "payments" AS PERMISSIVE FOR SELECT TO public USING (((user_id = auth.uid()) OR is_admin()));--> statement-breakpoint
CREATE POLICY "payments_admin" ON "payments" AS PERMISSIVE FOR ALL TO public;--> statement-breakpoint
CREATE POLICY "Finance admins can view all payments" ON "payments" AS PERMISSIVE FOR SELECT TO "authenticated";--> statement-breakpoint
CREATE POLICY "Service role full access" ON "dues_payments" AS PERMISSIVE FOR ALL TO "service_role" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "Admins can manage dues" ON "dues_payments" AS PERMISSIVE FOR ALL TO "authenticated";--> statement-breakpoint
CREATE POLICY "Members can view own dues" ON "dues_payments" AS PERMISSIVE FOR SELECT TO "authenticated";--> statement-breakpoint
CREATE POLICY "Admins can view application audit logs" ON "application_audit_logs" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM profiles
  WHERE ((profiles.id = auth.uid()) AND (profiles.role = ANY (ARRAY['admin'::text, 'super_admin'::text]))))));--> statement-breakpoint
CREATE POLICY "Admins can insert application audit logs" ON "application_audit_logs" AS PERMISSIVE FOR INSERT TO "authenticated";--> statement-breakpoint
CREATE POLICY "Service role full access to audit logs" ON "application_audit_logs" AS PERMISSIVE FOR ALL TO "service_role";--> statement-breakpoint
CREATE POLICY "Admins can view application messages" ON "application_messages" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM profiles
  WHERE ((profiles.id = auth.uid()) AND (profiles.role = ANY (ARRAY['admin'::text, 'super_admin'::text]))))));--> statement-breakpoint
CREATE POLICY "Admins can insert application messages" ON "application_messages" AS PERMISSIVE FOR INSERT TO "authenticated";--> statement-breakpoint
CREATE POLICY "Service role full access to messages" ON "application_messages" AS PERMISSIVE FOR ALL TO "service_role";--> statement-breakpoint
CREATE POLICY "Admins can manage SAP allocations" ON "sap_allocations" AS PERMISSIVE FOR ALL TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM profiles
  WHERE ((profiles.id = auth.uid()) AND (profiles.role = ANY (ARRAY['admin'::text, 'super_admin'::text])))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM profiles
  WHERE ((profiles.id = auth.uid()) AND (profiles.role = ANY (ARRAY['admin'::text, 'super_admin'::text]))))));--> statement-breakpoint
CREATE POLICY "Admins can manage vendor payments" ON "vendor_payments" AS PERMISSIVE FOR ALL TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM profiles
  WHERE ((profiles.id = auth.uid()) AND (profiles.role = ANY (ARRAY['admin'::text, 'super_admin'::text])))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM profiles
  WHERE ((profiles.id = auth.uid()) AND (profiles.role = ANY (ARRAY['admin'::text, 'super_admin'::text]))))));--> statement-breakpoint
CREATE POLICY "Admins can manage budget items" ON "budget_items" AS PERMISSIVE FOR ALL TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM profiles
  WHERE ((profiles.id = auth.uid()) AND (profiles.role = ANY (ARRAY['admin'::text, 'super_admin'::text])))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM profiles
  WHERE ((profiles.id = auth.uid()) AND (profiles.role = ANY (ARRAY['admin'::text, 'super_admin'::text]))))));--> statement-breakpoint
CREATE POLICY "Admins can manage vendors" ON "vendors" AS PERMISSIVE FOR ALL TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM profiles
  WHERE ((profiles.id = auth.uid()) AND (profiles.role = ANY (ARRAY['admin'::text, 'super_admin'::text])))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM profiles
  WHERE ((profiles.id = auth.uid()) AND (profiles.role = ANY (ARRAY['admin'::text, 'super_admin'::text]))))));--> statement-breakpoint
CREATE POLICY "Admins can manage inventory transactions" ON "inventory_transactions" AS PERMISSIVE FOR ALL TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM profiles
  WHERE ((profiles.id = auth.uid()) AND (profiles.role = ANY (ARRAY['admin'::text, 'super_admin'::text])))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM profiles
  WHERE ((profiles.id = auth.uid()) AND (profiles.role = ANY (ARRAY['admin'::text, 'super_admin'::text]))))));--> statement-breakpoint
CREATE POLICY "profiles_read_own" ON "profiles" AS PERMISSIVE FOR SELECT TO public USING (((id = auth.uid()) OR is_admin()));--> statement-breakpoint
CREATE POLICY "profiles_update_own" ON "profiles" AS PERMISSIVE FOR UPDATE TO public;--> statement-breakpoint
CREATE POLICY "profiles_admin" ON "profiles" AS PERMISSIVE FOR ALL TO public;--> statement-breakpoint
CREATE POLICY "profiles_insert_self" ON "profiles" AS PERMISSIVE FOR INSERT TO public;--> statement-breakpoint
CREATE POLICY "profiles_read_directory" ON "profiles" AS PERMISSIVE FOR SELECT TO public;--> statement-breakpoint
CREATE POLICY "Authenticated users can manage task comments" ON "task_comments" AS PERMISSIVE FOR ALL TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM profiles
  WHERE (profiles.id = auth.uid()))));--> statement-breakpoint
CREATE POLICY "Admins can manage broadcast recipients" ON "email_broadcast_recipients" AS PERMISSIVE FOR ALL TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM profiles
  WHERE ((profiles.id = auth.uid()) AND (profiles.role = ANY (ARRAY['admin'::text, 'super_admin'::text])))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM profiles
  WHERE ((profiles.id = auth.uid()) AND (profiles.role = ANY (ARRAY['admin'::text, 'super_admin'::text]))))));--> statement-breakpoint
CREATE POLICY "Filter presets access" ON "email_filter_presets" AS PERMISSIVE FOR ALL TO "authenticated" USING (((is_system = true) OR (EXISTS ( SELECT 1
   FROM profiles
  WHERE ((profiles.id = auth.uid()) AND (profiles.role = ANY (ARRAY['admin'::text, 'super_admin'::text]))))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM profiles
  WHERE ((profiles.id = auth.uid()) AND (profiles.role = ANY (ARRAY['admin'::text, 'super_admin'::text]))))));--> statement-breakpoint
CREATE POLICY "Chat groups visible to authenticated" ON "chat_groups" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((is_active = true));--> statement-breakpoint
CREATE POLICY "Admins can manage chat groups" ON "chat_groups" AS PERMISSIVE FOR ALL TO "authenticated";--> statement-breakpoint
CREATE POLICY "Users can manage own phone verification" ON "phone_verifications" AS PERMISSIVE FOR ALL TO "authenticated" USING ((user_id = auth.uid()));--> statement-breakpoint
CREATE POLICY "Admins can view phone verifications" ON "phone_verifications" AS PERMISSIVE FOR SELECT TO "authenticated";--> statement-breakpoint
CREATE POLICY "Users can log chat access" ON "chat_group_access_logs" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK ((user_id = auth.uid()));--> statement-breakpoint
CREATE POLICY "Admins can view access logs" ON "chat_group_access_logs" AS PERMISSIVE FOR SELECT TO "authenticated";--> statement-breakpoint
CREATE POLICY "Users can manage own rideshare offers" ON "rideshare_offers" AS PERMISSIVE FOR ALL TO "authenticated" USING ((driver_id = auth.uid())) WITH CHECK ((driver_id = auth.uid()));--> statement-breakpoint
CREATE POLICY "Rideshare offers visible to ticket holders" ON "rideshare_offers" AS PERMISSIVE FOR SELECT TO "authenticated";--> statement-breakpoint
CREATE POLICY "Authenticated users can view meetings" ON "meetings" AS PERMISSIVE FOR SELECT TO "authenticated" USING (true);--> statement-breakpoint
CREATE POLICY "Admins can insert meetings" ON "meetings" AS PERMISSIVE FOR INSERT TO "authenticated";--> statement-breakpoint
CREATE POLICY "Admins can update meetings" ON "meetings" AS PERMISSIVE FOR UPDATE TO "authenticated";--> statement-breakpoint
CREATE POLICY "Admins can delete meetings" ON "meetings" AS PERMISSIVE FOR DELETE TO "authenticated";--> statement-breakpoint
CREATE POLICY "Authenticated users can view date options" ON "meeting_date_options" AS PERMISSIVE FOR SELECT TO "authenticated" USING (true);--> statement-breakpoint
CREATE POLICY "Admins can insert date options" ON "meeting_date_options" AS PERMISSIVE FOR INSERT TO "authenticated";--> statement-breakpoint
CREATE POLICY "Admins can update date options" ON "meeting_date_options" AS PERMISSIVE FOR UPDATE TO "authenticated";--> statement-breakpoint
CREATE POLICY "Admins can delete date options" ON "meeting_date_options" AS PERMISSIVE FOR DELETE TO "authenticated";--> statement-breakpoint
CREATE POLICY "Authenticated users can view RSVPs" ON "meeting_rsvps" AS PERMISSIVE FOR SELECT TO "authenticated" USING (true);--> statement-breakpoint
CREATE POLICY "Users can insert own RSVPs" ON "meeting_rsvps" AS PERMISSIVE FOR INSERT TO "authenticated";--> statement-breakpoint
CREATE POLICY "Users can update own RSVPs" ON "meeting_rsvps" AS PERMISSIVE FOR UPDATE TO "authenticated";--> statement-breakpoint
CREATE POLICY "Users can delete own RSVPs" ON "meeting_rsvps" AS PERMISSIVE FOR DELETE TO "authenticated";--> statement-breakpoint
CREATE POLICY "Admins can manage all RSVPs" ON "meeting_rsvps" AS PERMISSIVE FOR ALL TO "authenticated";--> statement-breakpoint
CREATE POLICY "Members can view own SAP assignment" ON "sap_assignments" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((user_id = auth.uid()));--> statement-breakpoint
CREATE POLICY "Admins can manage SAP assignments" ON "sap_assignments" AS PERMISSIVE FOR ALL TO "authenticated";--> statement-breakpoint
CREATE POLICY "Rideshare requests visible to ticket holders" ON "rideshare_requests" AS PERMISSIVE FOR SELECT TO "authenticated" USING (((EXISTS ( SELECT 1
   FROM profiles
  WHERE ((profiles.id = auth.uid()) AND (profiles.ticket_status = 'have_ticket'::ticket_status)))) OR (passenger_id = auth.uid())));--> statement-breakpoint
CREATE POLICY "Users can manage own rideshare requests" ON "rideshare_requests" AS PERMISSIVE FOR ALL TO "authenticated";--> statement-breakpoint
CREATE POLICY "Caravans visible to authenticated" ON "caravans" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((is_active = true));--> statement-breakpoint
CREATE POLICY "Admins can manage caravans" ON "caravans" AS PERMISSIVE FOR ALL TO "authenticated";--> statement-breakpoint
CREATE POLICY "Caravan vehicles visible" ON "caravan_vehicles" AS PERMISSIVE FOR SELECT TO "authenticated" USING (true);--> statement-breakpoint
CREATE POLICY "Admins can manage caravan vehicles" ON "caravan_vehicles" AS PERMISSIVE FOR ALL TO "authenticated";--> statement-breakpoint
CREATE POLICY "Rideshare passengers policy" ON "rideshare_passengers" AS PERMISSIVE FOR ALL TO "authenticated" USING (((passenger_id = auth.uid()) OR (EXISTS ( SELECT 1
   FROM rideshare_offers
  WHERE ((rideshare_offers.id = rideshare_passengers.offer_id) AND (rideshare_offers.driver_id = auth.uid()))))));--> statement-breakpoint
CREATE POLICY "Admins can manage SAP day allocations" ON "sap_day_allocations" AS PERMISSIVE FOR ALL TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM profiles
  WHERE ((profiles.id = auth.uid()) AND (profiles.role = ANY (ARRAY['admin'::text, 'super_admin'::text])))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM profiles
  WHERE ((profiles.id = auth.uid()) AND (profiles.role = ANY (ARRAY['admin'::text, 'super_admin'::text]))))));--> statement-breakpoint
CREATE POLICY "Users can update own device tokens" ON "device_tokens" AS PERMISSIVE FOR UPDATE TO "authenticated" USING ((user_id = auth.uid())) WITH CHECK ((user_id = auth.uid()));--> statement-breakpoint
CREATE POLICY "Users can view own device tokens" ON "device_tokens" AS PERMISSIVE FOR SELECT TO "authenticated";--> statement-breakpoint
CREATE POLICY "Users can insert own device tokens" ON "device_tokens" AS PERMISSIVE FOR INSERT TO "authenticated";--> statement-breakpoint
CREATE POLICY "Users can delete own device tokens" ON "device_tokens" AS PERMISSIVE FOR DELETE TO "authenticated";--> statement-breakpoint
CREATE POLICY "Admins can view all device tokens" ON "device_tokens" AS PERMISSIVE FOR SELECT TO "authenticated";--> statement-breakpoint
CREATE POLICY "Service role has full access" ON "device_tokens" AS PERMISSIVE FOR ALL TO "service_role";--> statement-breakpoint
CREATE POLICY "Users can manage own tokens" ON "device_tokens" AS PERMISSIVE FOR ALL TO public;--> statement-breakpoint
CREATE POLICY "Bike inventory visible to admins" ON "bike_inventory" AS PERMISSIVE FOR ALL TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM profiles
  WHERE ((profiles.id = auth.uid()) AND (profiles.role = ANY (ARRAY['admin'::text, 'super_admin'::text]))))));--> statement-breakpoint
CREATE POLICY "Members can see available bikes" ON "bike_inventory" AS PERMISSIVE FOR SELECT TO "authenticated";--> statement-breakpoint
CREATE POLICY "Bike types visible to authenticated" ON "bike_types" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((is_active = true));--> statement-breakpoint
CREATE POLICY "Admins can manage bike types" ON "bike_types" AS PERMISSIVE FOR ALL TO "authenticated";--> statement-breakpoint
CREATE POLICY "Users can view own rentals" ON "bike_rentals" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((member_id = auth.uid()));--> statement-breakpoint
CREATE POLICY "Users can create own rentals" ON "bike_rentals" AS PERMISSIVE FOR INSERT TO "authenticated";--> statement-breakpoint
CREATE POLICY "Admins can manage all rentals" ON "bike_rentals" AS PERMISSIVE FOR ALL TO "authenticated";--> statement-breakpoint
CREATE POLICY "shift_signups_read" ON "shift_signups" AS PERMISSIVE FOR SELECT TO public USING ((auth.uid() IS NOT NULL));--> statement-breakpoint
CREATE POLICY "shift_signups_own" ON "shift_signups" AS PERMISSIVE FOR INSERT TO public;--> statement-breakpoint
CREATE POLICY "shift_signups_delete_own" ON "shift_signups" AS PERMISSIVE FOR DELETE TO public;--> statement-breakpoint
CREATE POLICY "shift_signups_admin" ON "shift_signups" AS PERMISSIVE FOR ALL TO public;--> statement-breakpoint
CREATE POLICY "shift_signups_no_anonymous" ON "shift_signups" AS PERMISSIVE FOR INSERT TO public;--> statement-breakpoint
CREATE POLICY "Members can view inventory" ON "inventory_items" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM profiles
  WHERE ((profiles.id = auth.uid()) AND (profiles.role = ANY (ARRAY['member'::text, 'admin'::text, 'super_admin'::text]))))));--> statement-breakpoint
CREATE POLICY "Admins can manage inventory" ON "inventory_items" AS PERMISSIVE FOR ALL TO "authenticated";--> statement-breakpoint
CREATE POLICY "Menu items visible to authenticated" ON "menu_items" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((is_active = true));--> statement-breakpoint
CREATE POLICY "Admins can manage menu items" ON "menu_items" AS PERMISSIVE FOR ALL TO "authenticated";--> statement-breakpoint
CREATE POLICY "Summer camp tasks visible to authenticated" ON "summer_camp_tasks" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((is_active = true));--> statement-breakpoint
CREATE POLICY "Admins can manage summer camp tasks" ON "summer_camp_tasks" AS PERMISSIVE FOR ALL TO "authenticated";--> statement-breakpoint
CREATE POLICY "Users can view own task signups" ON "summer_camp_task_signups" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((user_id = auth.uid()));--> statement-breakpoint
CREATE POLICY "Users can manage own task signups" ON "summer_camp_task_signups" AS PERMISSIVE FOR ALL TO "authenticated";--> statement-breakpoint
CREATE POLICY "Admins can manage all task signups" ON "summer_camp_task_signups" AS PERMISSIVE FOR ALL TO "authenticated";--> statement-breakpoint
CREATE POLICY "Menu ingredients visible to authenticated" ON "menu_ingredients" AS PERMISSIVE FOR SELECT TO "authenticated" USING (true);--> statement-breakpoint
CREATE POLICY "Admins can manage menu ingredients" ON "menu_ingredients" AS PERMISSIVE FOR ALL TO "authenticated";--> statement-breakpoint
CREATE POLICY "Admins can manage kitchen notes" ON "kitchen_daily_notes" AS PERMISSIVE FOR ALL TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM profiles
  WHERE ((profiles.id = auth.uid()) AND (profiles.role = ANY (ARRAY['admin'::text, 'super_admin'::text]))))));--> statement-breakpoint
CREATE POLICY "Members can view tasks" ON "tasks" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM profiles
  WHERE ((profiles.id = auth.uid()) AND (profiles.role = ANY (ARRAY['member'::text, 'admin'::text]))))));--> statement-breakpoint
CREATE POLICY "Assignees can update own tasks" ON "tasks" AS PERMISSIVE FOR UPDATE TO "authenticated";--> statement-breakpoint
CREATE POLICY "Admins can manage tasks" ON "tasks" AS PERMISSIVE FOR ALL TO "authenticated";--> statement-breakpoint
CREATE POLICY "WaffOlympics teams visible to authenticated" ON "waffolympics_teams" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((is_active = true));--> statement-breakpoint
CREATE POLICY "Admins can manage waffolympics teams" ON "waffolympics_teams" AS PERMISSIVE FOR ALL TO "authenticated";--> statement-breakpoint
CREATE POLICY "WaffOlympics team members visible to authenticated" ON "waffolympics_team_members" AS PERMISSIVE FOR SELECT TO "authenticated" USING (true);--> statement-breakpoint
CREATE POLICY "Admins can manage waffolympics team members" ON "waffolympics_team_members" AS PERMISSIVE FOR ALL TO "authenticated";--> statement-breakpoint
CREATE POLICY "WaffOlympics events visible to authenticated" ON "waffolympics_events" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((is_active = true));--> statement-breakpoint
CREATE POLICY "Admins can manage waffolympics events" ON "waffolympics_events" AS PERMISSIVE FOR ALL TO "authenticated";--> statement-breakpoint
CREATE POLICY "Admins can view waffolympics medals" ON "waffolympics_medals" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM profiles
  WHERE ((profiles.id = auth.uid()) AND (profiles.role = ANY (ARRAY['admin'::text, 'super_admin'::text]))))));--> statement-breakpoint
CREATE POLICY "Admins can manage waffolympics medals" ON "waffolympics_medals" AS PERMISSIVE FOR ALL TO "authenticated";--> statement-breakpoint
CREATE POLICY "WaffOlympics roles visible to authenticated" ON "waffolympics_roles" AS PERMISSIVE FOR SELECT TO "authenticated" USING (true);--> statement-breakpoint
CREATE POLICY "Admins can manage waffolympics roles" ON "waffolympics_roles" AS PERMISSIVE FOR ALL TO "authenticated";--> statement-breakpoint
CREATE POLICY "Admins can manage interviewers" ON "interviewers" AS PERMISSIVE FOR ALL TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM profiles
  WHERE ((profiles.id = auth.uid()) AND (profiles.role = ANY (ARRAY['admin'::text, 'super_admin'::text]))))));--> statement-breakpoint
CREATE POLICY "Users can view their own interviewer record" ON "interviewers" AS PERMISSIVE FOR SELECT TO "authenticated";--> statement-breakpoint
CREATE POLICY "Admins can manage availability" ON "interviewer_availability" AS PERMISSIVE FOR ALL TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM profiles
  WHERE ((profiles.id = auth.uid()) AND (profiles.role = ANY (ARRAY['admin'::text, 'super_admin'::text]))))));--> statement-breakpoint
CREATE POLICY "Interviewers can manage own availability" ON "interviewer_availability" AS PERMISSIVE FOR ALL TO "authenticated";--> statement-breakpoint
CREATE POLICY "Interviewers can manage own overrides" ON "availability_overrides" AS PERMISSIVE FOR ALL TO "authenticated" USING ((interviewer_id IN ( SELECT interviewers.id
   FROM interviewers
  WHERE (interviewers.user_id = auth.uid()))));--> statement-breakpoint
CREATE POLICY "Admins can manage overrides" ON "availability_overrides" AS PERMISSIVE FOR ALL TO "authenticated";--> statement-breakpoint
CREATE POLICY "Anyone can view active booking links" ON "booking_links" AS PERMISSIVE FOR SELECT TO "anon", "authenticated" USING ((is_active = true));--> statement-breakpoint
CREATE POLICY "Admins can manage booking links" ON "booking_links" AS PERMISSIVE FOR ALL TO "authenticated";--> statement-breakpoint
CREATE POLICY "Admins can manage all bookings" ON "interview_bookings" AS PERMISSIVE FOR ALL TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM profiles
  WHERE ((profiles.id = auth.uid()) AND (profiles.role = ANY (ARRAY['admin'::text, 'super_admin'::text]))))));--> statement-breakpoint
CREATE POLICY "Users can view their own bookings" ON "interview_bookings" AS PERMISSIVE FOR SELECT TO "authenticated";--> statement-breakpoint
CREATE POLICY "Service role can manage notification log" ON "notification_log" AS PERMISSIVE FOR ALL TO "service_role" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "Admins can view notification log" ON "notification_log" AS PERMISSIVE FOR SELECT TO "authenticated";--> statement-breakpoint
CREATE POLICY "users_view_own_invitations" ON "chat_group_invitations" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((user_id = auth.uid()));--> statement-breakpoint
CREATE POLICY "admins_manage_invitations" ON "chat_group_invitations" AS PERMISSIVE FOR ALL TO "authenticated";--> statement-breakpoint
CREATE POLICY "Authenticated users can read categories" ON "packing_list_categories" AS PERMISSIVE FOR SELECT TO public USING ((auth.uid() IS NOT NULL));--> statement-breakpoint
CREATE POLICY "Admins can manage categories" ON "packing_list_categories" AS PERMISSIVE FOR ALL TO public;--> statement-breakpoint
CREATE POLICY "Authenticated users can read items" ON "packing_list_items" AS PERMISSIVE FOR SELECT TO public USING ((auth.uid() IS NOT NULL));--> statement-breakpoint
CREATE POLICY "Admins can manage items" ON "packing_list_items" AS PERMISSIVE FOR ALL TO public;--> statement-breakpoint
CREATE POLICY "Members can manage own packing items" ON "member_packing_items" AS PERMISSIVE FOR ALL TO public USING ((auth.uid() = user_id));--> statement-breakpoint
CREATE POLICY "Members can manage own custom items" ON "member_custom_packing_items" AS PERMISSIVE FOR ALL TO public USING ((auth.uid() = user_id));--> statement-breakpoint
CREATE POLICY "Admins can manage audit logs" ON "inventory_audit_logs" AS PERMISSIVE FOR ALL TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM profiles
  WHERE ((profiles.id = auth.uid()) AND (profiles.role = 'admin'::text)))));--> statement-breakpoint
CREATE POLICY "Members can view audit logs" ON "inventory_audit_logs" AS PERMISSIVE FOR SELECT TO "authenticated";--> statement-breakpoint
CREATE POLICY "Authenticated users can view tags" ON "member_tags" AS PERMISSIVE FOR SELECT TO public USING ((auth.role() = 'authenticated'::text));--> statement-breakpoint
CREATE POLICY "Admins can manage tags" ON "member_tags" AS PERMISSIVE FOR ALL TO public;--> statement-breakpoint
CREATE POLICY "Authenticated users can view tag assignments" ON "member_tag_assignments" AS PERMISSIVE FOR SELECT TO public USING ((auth.role() = 'authenticated'::text));--> statement-breakpoint
CREATE POLICY "Admins can manage tag assignments" ON "member_tag_assignments" AS PERMISSIVE FOR ALL TO public;--> statement-breakpoint
CREATE POLICY "Anyone can read listing images" ON "listing_images" AS PERMISSIVE FOR SELECT TO public USING ((EXISTS ( SELECT 1
   FROM listings
  WHERE ((listings.id = listing_images.listing_id) AND ((listings.status = 'active'::text) OR (auth.uid() = listings.user_id))))));--> statement-breakpoint
CREATE POLICY "Users can insert images for own listings" ON "listing_images" AS PERMISSIVE FOR INSERT TO public;--> statement-breakpoint
CREATE POLICY "Users can delete images for own listings" ON "listing_images" AS PERMISSIVE FOR DELETE TO public;--> statement-breakpoint
CREATE POLICY "Users can read own replies" ON "listing_replies" AS PERMISSIVE FOR SELECT TO public USING ((auth.uid() = from_user_id));--> statement-breakpoint
CREATE POLICY "Users can read own flags" ON "listing_flags" AS PERMISSIVE FOR SELECT TO public USING (((auth.uid() = user_id) OR ((auth.jwt() ->> 'user_role'::text) = ANY (ARRAY['admin'::text, 'super_admin'::text]))));--> statement-breakpoint
CREATE POLICY "Users can insert flags" ON "listing_flags" AS PERMISSIVE FOR INSERT TO public;--> statement-breakpoint
CREATE POLICY "Anyone can read active listings" ON "listings" AS PERMISSIVE FOR SELECT TO public USING (((status = 'active'::text) OR (auth.uid() = user_id) OR ((auth.jwt() ->> 'user_role'::text) = ANY (ARRAY['admin'::text, 'super_admin'::text]))));--> statement-breakpoint
CREATE POLICY "Users can insert own listings" ON "listings" AS PERMISSIVE FOR INSERT TO public;--> statement-breakpoint
CREATE POLICY "Users can update own listings" ON "listings" AS PERMISSIVE FOR UPDATE TO public;--> statement-breakpoint
CREATE POLICY "Users can delete own listings" ON "listings" AS PERMISSIVE FOR DELETE TO public;
*/