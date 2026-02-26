# PRD: Configurable Custom Fields (JSONB)

**Status:** Draft  
**Created:** 2025-02-25  
**Context:** The app currently has many hardcoded columns on `profiles` and `applications` that are specific to one camp’s workflow (dietary, t‑shirt size, playa name, build availability, etc.). Moving as much of this into JSONB makes the product less tied to a single camp and allows each deployment to configure what data is collected and used.

---

## 1. Problem Statement

- **Profiles** and **applications** have dozens of dedicated columns (dietary_restrictions, tshirt_size, playa_name, shelter_type, build_skills, etc.) that are camp‑specific.
- Adding or changing “what we collect” requires schema migrations and code changes.
- Different camps would want different fields without forking the codebase.
- Directory, admin views, application form, and profile edit are all hardcoded to these columns.

---

## 2. Goals

1. **Store camp-specific / configurable data in JSONB** so new fields can be added without new columns.
2. **Define “what we collect” via config** (camp_settings or a dedicated definitions store) so the same codebase can render different forms and displays per deployment.
3. **Keep core identity and workflow columns as columns** (id, email, name, role, status, timestamps, FKs) for queries, RLS, and reporting.
4. **Optionally migrate** existing camp-specific columns into JSONB over time (read from JSONB when present, fall back to column during transition).

---

## 3. Non-Goals

- Multi-tenant SaaS (one DB, many camps in one instance). This PRD assumes **one camp per deployment**; custom field definitions are per deployment (env, camp_settings, or DB).
- Changing core workflows (application status, roles, payments). Only **which extra data we collect and show** is in scope.
- Replacing every column with JSONB; core columns stay for performance and simplicity.

---

## 4. Data Model

### 4.1 New columns

| Table         | Column          | Type   | Purpose |
|---------------|-----------------|--------|---------|
| `profiles`    | `custom_fields` | JSONB  | Key–value store for configurable profile data (dietary, t‑shirt, playa name, bio, etc.) |
| `applications`| `custom_fields` | JSONB  | Key–value store for configurable application form data (shelter, build skills, how heard, etc.) |

- Default: `'{}'::jsonb`.
- No strict schema inside JSONB; keys and value shapes are defined by **field definitions** (see below).

### 4.2 Field definitions (config)

So the app knows **what to collect and how to display**, we need a definition of “custom fields” per context:

- **Profile custom fields:** e.g. dietary, tshirt_size, playa_name, bio, home_city, emergency_contact_notes, team_interests, other_allergies.
- **Application custom fields:** e.g. why_join, burning_man_experience, how_heard, shelter_type, shelter_mates, build_availability, build_skills, build_arrival, strike_departure, strike_help, socials.

**Storage options:**

1. **camp_settings (recommended for v1):**  
   - Key `profile_custom_field_definitions` → value = JSON string of an array of field definitions.  
   - Key `application_custom_field_definitions` → value = JSON string of an array of field definitions.  
   - Admins (or deploy script) set these once; app reads and caches.

2. **Dedicated table (future):**  
   - e.g. `custom_field_definitions (scope, key, label, type, required, options, sort_order)`.  
   - Allows admin UI to add/reorder/remove fields without editing JSON.

**Field definition shape (per field):**

```ts
{
  key: string;           // e.g. "dietary_restrictions"
  label: string;        // e.g. "Dietary restrictions"
  type: "text" | "textarea" | "select" | "multiselect" | "boolean" | "date" | "url";
  required?: boolean;
  options?: { value: string; label: string }[];  // for select/multiselect
  placeholder?: string;
  help?: string;
  showInDirectory?: boolean;   // profile only
  showInApplicationReview?: boolean;  // application only
}
```

---

## 5. Which Existing Columns Are “Custom” (Candidates)

### 5.1 Profiles – candidates to move into `custom_fields` (over time)

- `dietary_restrictions`, `other_allergies`, `has_epipen`
- `tshirt_size`
- `bio`, `playa_name`, `home_city`
- `social_media`, `show_socials_in_directory`
- `directory_name_display` (or keep as column; it affects directory logic)
- `bike_rental_interest`, `selected_dues_tier`
- `team_interests`
- `burning_man_before`, `is_747_alumni`, `is_developer`
- `admin_title` (could stay for admin UX)
- `emergency_contact`, `emergency_contact_name`, `emergency_contact_relationship`, `emergency_contact_phone`
- `transport_mode`, `has_will_call_ticket` (if present on profiles; else member_camp_years)
- Onboarding/checklist-related: `whatsapp_joined_at`, `meownual_acknowledged_at` (could stay as columns for simple checks)

**Keep as columns (core):** id, email, phone, first_name, last_name, name (generated), role, status, referral_code, referred_by_user_id, created_at, updated_at, invited_at, profile_photo_path, year_joined, shift_capabilities, admin_roles, push_notification_prefs, admin_notification_prefs, email_marketing_opt_in, sms_opt_in, whatsapp_opt_in, marketing_opt_in_at, marketing_opt_out_at, onesignal_subscription_id.

### 5.2 Applications – candidates to move into `custom_fields` (over time)

- `why_join`, `burning_man_experience`, `how_heard`
- `shelter_type`, `shelter_mates`
- `ticket_status`, `build_availability`, `post_burn_availability`
- `build_available`, `strike_available`, `build_skills`, `build_arrival`, `strike_departure`, `strike_help`
- `socials`
- `agrees_to_principles`, `acknowledged_expectations` (could stay for workflow)

**Keep as columns (core):** id, year, status, submitted_at, reviewed_at, interview_scheduled_at, interviewer_notes, decision, decision_made_at, rejection_reason, created_at, updated_at, draft_step, user_id, referred_by_user_id, reviewed_by_user_id, decision_made_by_user_id, assigned_interviewer_id, interviewed_at, interview_red_flags.

---

## 6. Usage in the App

1. **Application form (public apply):**  
   - Load `application_custom_field_definitions` from camp_settings (or env/config).  
   - Render dynamic fields; on submit, write answers into `applications.custom_fields` (and optionally keep writing to legacy columns during transition).

2. **Profile edit (member):**  
   - Load `profile_custom_field_definitions`; render dynamic fields; save to `profiles.custom_fields`.

3. **Admin – application review:**  
   - Display application: core columns + `applications.custom_fields` keys that have `showInApplicationReview` (or all keys from definitions).

4. **Member directory:**  
   - For each profile, show core columns + keys from `custom_fields` that are marked `showInDirectory` in profile field definitions.

5. **Exports / reports:**  
   - Include `custom_fields` in CSV/Sheets exports (e.g. as extra columns or a single JSON column). Optionally flatten known keys to columns.

6. **Filters / segments:**  
   - Email segments and campaign rules could support “custom field key equals value” by querying `custom_fields->>'key'` or `custom_fields @> '{"key": "value"}'`.

---

## 7. Migration Strategy

**Phase 1 (this PRD + migration):**  
- Add `profiles.custom_fields` and `applications.custom_fields` (JSONB, default `'{}'`).  
- Document the field-definition convention and camp_settings keys.  
- No removal of existing columns; app continues to use existing columns.  
- Optional: add a single camp_settings row with example `profile_custom_field_definitions` / `application_custom_field_definitions` so a future UI can consume them.

**Phase 2 (later):**  
- Introduce reading/writing configurable fields from `custom_fields` in apply form and profile edit, driven by definitions.  
- Dual-write: when user submits a “custom” field, write to both the legacy column (if it exists) and `custom_fields` for backward compatibility.

**Phase 3 (optional):**  
- Backfill: copy existing column values into `custom_fields` for known keys.  
- Switch UI and exports to read from `custom_fields` (with fallback to column).  
- Deprecate legacy columns in a later migration (drop column) once all consumers use JSONB.

---

## 8. Acceptance Criteria (Phase 1)

- [ ] **AC1:** Migration adds `profiles.custom_fields` and `applications.custom_fields` (JSONB, default `'{}'`) without removing any existing columns.
- [ ] **AC2:** Drizzle schema includes these columns; TypeScript types allow `Record<string, unknown>` or a typed shape for known keys.
- [ ] **AC3:** PRD documents (1) the JSONB convention, (2) the field-definition shape and where it lives (camp_settings keys), and (3) which existing columns are candidates for future migration into custom_fields.

---

## 9. Open Questions

1. **member_camp_years:** Year-scoped data (arrival_day, ticket_status, transport_mode, etc.) lives here. Should we add `member_camp_years.custom_fields` as well for year-scoped configurable data?
2. **Validation:** Validate `custom_fields` in app logic only, or add a DB constraint (e.g. CHECK that top-level keys are from an allowlist)? App-only is simpler; allowlist constraint requires a function or enum.
3. **Admin UI:** When should we add an admin screen to edit field definitions (vs. editing camp_settings JSON by hand)?
