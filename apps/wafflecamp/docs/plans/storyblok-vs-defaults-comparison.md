# Storyblok Published Content vs Code Defaults — Full Comparison

Generated: 2026-03-15

This report compares every field in the published Storyblok content dump (`storyblok-content-dump.json`) against the hardcoded defaults in the codebase. For each domain, it identifies whether values match, differ, or are empty in Storyblok (meaning the code defaults are always used at runtime).

---

## Legend

- **EMPTY** = Storyblok field is `""` or missing, so the code default is always used at runtime. No action needed.
- **MATCH** = Storyblok value equals the code default. Redundant but harmless.
- **DIFFERS** = Storyblok has a non-empty value that differs from the code default. The Storyblok value wins at runtime.

---

## 1. Landing Page (`landing`)

**Source:** `src/lib/storyblok/landing.ts` -> `LANDING_DEFAULTS`

All Storyblok fields are empty strings. The code defaults are used for everything.

| Field | Storyblok Value | Code Default | Status |
|-------|----------------|--------------|--------|
| `title` | `""` | `"Waffles & House"` | EMPTY |
| `subtitle` | `""` | `"A Burning Man Theme Camp"` | EMPTY |
| `description` | `""` | `"We're a ~100 person participatory community..."` | EMPTY |
| `perk_1` | `""` | `"Unlimited waffles + daily dinner service"` | EMPTY |
| `perk_2` | `""` | `"Power, water, showers & shade structures"` | EMPTY |
| `perk_3` | `""` | `"Dance floor with house music"` | EMPTY |
| `apply_button_text` | `""` | `"Apply to Join"` | EMPTY |
| `login_button_text` | `""` | `"Member Login"` | EMPTY |
| `status_text` | `""` | `"Already applied?"` | EMPTY |
| `status_link_text` | `""` | `"Check your application status"` | EMPTY |

**Summary:** All fields empty. Code defaults always used. No discrepancies.

---

## 2. Login Page (`login`)

**Source:** `src/lib/storyblok/login.ts` -> `LOGIN_DEFAULTS`

All Storyblok fields are empty strings.

| Field | Storyblok Value | Code Default | Status |
|-------|----------------|--------------|--------|
| `brand_title` | `""` | `"Waffles & House"` | EMPTY |
| `brand_heading` | `""` | `"Hello again"` | EMPTY |
| `brand_subtitle` | `""` | `"Sign in to your account to continue"` | EMPTY |
| `sign_in_title` | `""` | `"Sign in"` | EMPTY |
| `sign_in_subtitle` | `""` | `"Sign in to your account to continue."` | EMPTY |
| `google_button_text` | `""` | `"Continue with Google"` | EMPTY |
| `apple_button_text` | `""` | `"Sign in with Apple"` | EMPTY |
| `apple_note` | `""` | `""` | EMPTY |
| `magic_link_legend` | `""` | `"Email me a sign-in code"` | EMPTY |
| `magic_link_helper` | `""` | `"Enter your email and we'll send you a 6-digit code. No password needed."` | EMPTY |
| `magic_link_button` | `""` | `"Send code"` | EMPTY |
| `magic_link_sending` | `""` | `"Sending..."` | EMPTY |

Note: Storyblok does not have fields for `password_legend`, `password_button`, `password_signing_in`, or `forgot_password_link` (these were added later for password auth). Code defaults always used for those.

**Summary:** All fields empty. Code defaults always used. No discrepancies.

---

## 3. Verify Page (`verify`)

**Source:** `src/lib/storyblok/verify.ts` -> `VERIFY_DEFAULTS`

All Storyblok fields are empty strings.

| Field | Storyblok Value | Code Default | Status |
|-------|----------------|--------------|--------|
| `title` | `""` | `"Enter your code"` | EMPTY |
| `subtitle` | `""` | `"We sent a 6-digit code to {email}"` | EMPTY |
| `input_label` | `""` | `"Verification code"` | EMPTY |
| `verify_button` | `""` | `"Verify"` | EMPTY |
| `verifying_button` | `""` | `"Verifying..."` | EMPTY |
| `resent_message` | `""` | `"New code sent! Check your email."` | EMPTY |
| `no_code_text` | `""` | `"Didn't receive a code?"` | EMPTY |
| `resend_button` | `""` | `"Resend code"` | EMPTY |
| `resending_button` | `""` | `"Sending..."` | EMPTY |
| `back_link_text` | `""` | `"Back to sign in"` | EMPTY |
| `code_error` | `""` | `"Please enter the 6-digit code"` | EMPTY |

**Summary:** All fields empty. Code defaults always used. No discrepancies.

---

## 4. Apply Signup (`apply/apply-signup`)

**Source:** `src/lib/storyblok/apply-signup.ts` -> `APPLY_SIGNUP_DEFAULTS`

This is the most populated Storyblok story. All sections have content.

### Hero section (`apply_signup_hero`)

| Field | Storyblok Value | Code Default | Status |
|-------|----------------|--------------|--------|
| `title` | `"Camper Application"` | `"Camper Application"` | MATCH |
| `subtitle` | `"Join our community for Burning Man 2026"` | `"Join our community for Burning Man {currentYear}"` (dynamic) | MATCH (for 2026) |

Note: Code default uses `new Date().getFullYear()`. Currently evaluates to 2026, matching Storyblok. Will diverge in 2027 unless Storyblok is updated.

### Perks section (`apply_signup_perks`)

| Field | Storyblok Value | Code Default | Status |
|-------|----------------|--------------|--------|
| `footer` | `"Takes about 5 minutes to complete"` | `"Takes about 5 minutes to complete"` | MATCH |
| Perk 1 | `"Unlimited waffles + daily dinner service"` | `"Unlimited waffles + daily dinner service"` | MATCH |
| Perk 2 | `"Power, water, showers & shade structures"` | `"Power, water, showers & shade structures"` | MATCH |
| Perk 3 | `"Dance floor with house music"` | `"Dance floor with house music"` | MATCH |
| Perk 4 | `"~100 person participatory community"` | `"~100 person participatory community"` | MATCH |

### Camp Info section (`apply_signup_camp_info`)

| Field | Storyblok Value | Code Default | Status |
|-------|----------------|--------------|--------|
| `header_title` | `"What You're Signing Up For"` | `"What You're Signing Up For"` | MATCH |
| `header_subtitle` | `"Learn about camp life, expectations, and dues"` | `"Learn about camp life, expectations, and dues"` | MATCH |
| `overview_title` | `"Who We Are"` | `"Who We Are"` | MATCH |
| `events_title` | `"Key Events"` | `"Key Events"` | MATCH |
| `shifts_title` | `"What We Ask of You"` | `"What We Ask of You"` | MATCH |
| `amenities_title` | `"What We Provide"` | `"What We Provide"` | MATCH |
| `dues_title` | `"Camp Dues"` | `"Camp Dues"` | MATCH |
| `amenities_footer` | `"...and more! Full power grid, storage, refrigerated kitchen, etc."` | `"...and more! Full power grid, storage, refrigerated kitchen, etc."` | MATCH |

### Email Form section (`apply_signup_email_form`)

| Field | Storyblok Value | Code Default | Status |
|-------|----------------|--------------|--------|
| `title` | `"Let's Get Started"` | `"Let's Get Started"` | MATCH |
| `subtitle` | `"Enter your email to begin or continue your application"` | `"Enter your email to begin or continue your application"` | MATCH |
| `button_text` | `"Continue with Email"` | `"Continue with Email"` | MATCH |
| `opt_in_text` | `"Send me updates about Waffles & House events and community news"` | `"Send me updates about Waffles & House events and community news"` | MATCH |
| `footer_text` | `"We'll send you a secure link to access your application. No password needed."` | `"We'll send you a secure link to access your application. No password needed."` | MATCH |
| `success_title` | `"Check Your Email"` | `"Check Your Email"` | MATCH |

**Summary:** All fields match. Storyblok content is identical to code defaults. Note the year in `subtitle` will need annual updates.

---

## 5. Apply Status (`apply/apply-status`)

**Source:** `src/lib/storyblok/apply-status.ts` -> `APPLY_STATUS_DEFAULTS`

The Storyblok story has only a bare `apply_status_content` component with no fields populated.

All 17 status-specific fields (pending_title, pending_description, pending_badge, invite_sent_title, etc.) are absent from the Storyblok content, so code defaults are always used.

**Summary:** All fields empty/absent. Code defaults always used. No discrepancies.

---

## 6. Apply Step 0 (`apply/apply-step-0`)

**Source:** `src/lib/storyblok/apply-step0.ts` -> `APPLY_STEP0_DEFAULTS`

### Hero section (`apply_step0_hero`)

| Field | Storyblok Value | Code Default | Status |
|-------|----------------|--------------|--------|
| `title` | `""` | `"Before You Apply"` | EMPTY |
| `subtitle` | `""` | `"Please read and acknowledge the following expectations..."` | EMPTY |

### What We Do section (`apply_step0_what_we_do`)

| Field | Storyblok Value | Code Default | Status |
|-------|----------------|--------------|--------|
| `title` | `""` | `"What We Do"` | EMPTY |
| `body` | `""` | `"We make waffles, serve drinks, and throw epic morning dance parties!..."` | EMPTY |

### Commitments section (`apply_step0_commitments`)

| Field | Storyblok Value | Code Default | Status |
|-------|----------------|--------------|--------|
| `title` | `""` | `"Your Commitments"` | EMPTY |
| `summary` | `""` | (from `SHIFT_EXPECTATIONS.summary`) | EMPTY |
| `requirements` | `[]` (empty array) | (from `SHIFT_EXPECTATIONS.requirements`) | EMPTY (fallback to app constants) |

### Dues section (`apply_step0_dues`)

| Field | Storyblok Value | Code Default | Status |
|-------|----------------|--------------|--------|
| `title` | `""` | `"Camp Dues"` | EMPTY |
| `body` | `"They're sliding scale"` | `"Camp dues are sliding scale from $995 to $3,995 per person..."` | **DIFFERS** |
| `scholarship_note` | `""` | `"Pay what you honestly can — if everyone does, it evens out..."` | EMPTY |

### Warning section (`apply_step0_warning`)

| Field | Storyblok Value | Code Default | Status |
|-------|----------------|--------------|--------|
| `title` | `""` | `"Self-Reliance Expected"` | EMPTY |
| `body` | `""` | `"We are looking for self-reliant campers..."` | EMPTY |

### Acknowledgment section (`apply_step0_acknowledgment`)

| Field | Storyblok Value | Code Default | Status |
|-------|----------------|--------------|--------|
| `label` | `""` | `"I understand the expectations"` | EMPTY |
| `description` | `""` | `"I have read and understand the shift requirements..."` | EMPTY |
| `ready_message` | `""` | `"Ready to continue to the application!"` | EMPTY |

**Summary:** One field differs: **`dues.body`** in Storyblok is `"They're sliding scale"` vs the much longer code default. This is likely a test/placeholder value in Storyblok that is overriding the better code default. All other fields empty.

---

## 7. Apply Step 1 (`apply/apply-step-1`)

**Source:** `src/lib/storyblok/apply-step1.ts` -> `APPLY_STEP1_DEFAULTS`

All fields are populated in Storyblok and match the code defaults exactly.

| Field | Storyblok Value | Code Default | Status |
|-------|----------------|--------------|--------|
| `header_emoji` | `"📋"` | `"📋"` | MATCH |
| `title` | `"Let's start with your info"` | `"Let's start with your info"` | MATCH |
| `subtitle` | `"We just need a few basics to get started"` | `"We just need a few basics to get started"` | MATCH |
| `first_name_label` | `"First Name"` | `"First Name"` | MATCH |
| `last_name_label` | `"Last Name"` | `"Last Name"` | MATCH |
| `email_label` | `"Email"` | `"Email"` | MATCH |
| `email_helper` | `"This is the email you used to sign in"` | `"This is the email you used to sign in"` | MATCH |
| `phone_label` | `"Phone"` | `"Phone"` | MATCH |
| `phone_placeholder` | `"(555) 123-4567"` | `"(555) 123-4567"` | MATCH |
| `birthday_label` | `"Birthday"` | `"Birthday"` | MATCH |
| `birthday_helper` | `"So we can give you a birthday shout-out!"` | `"So we can give you a birthday shout-out!"` | MATCH |
| `hometown_label` | `"Where are you from?"` | `"Where are you from?"` | MATCH |
| `hometown_placeholder` | `"e.g., Los Angeles, CA"` | `"e.g., Los Angeles, CA"` | MATCH |
| `socials_label` | `"Social Media"` | `"Social Media"` | MATCH |
| `socials_placeholder` | `"Instagram, Twitter/X, TikTok, etc."` | `"Instagram, Twitter/X, TikTok, etc."` | MATCH |

**Summary:** All fields match. No discrepancies.

---

## 8. Apply Step 2 (`apply/apply-step-2`)

**Source:** `src/lib/storyblok/apply-step2.ts` -> `APPLY_STEP2_DEFAULTS`

The Storyblok story has only a bare `apply_step2_connection` component with no fields populated.

All fields (header_emoji, title, subtitle, how_heard_label, burning_man_before_label, etc.) are absent, so code defaults are always used.

**Summary:** All fields empty/absent. Code defaults always used. No discrepancies.

---

## 9. Apply Step 3 (`apply/apply-step-3`)

**Source:** `src/lib/storyblok/apply-step3.ts` -> `APPLY_STEP3_DEFAULTS`

The Storyblok story has only a bare `apply_step3_logistics` component with no fields populated.

All fields (header_emoji, title, subtitle, shelter_type_label, ticket_status_label, etc.) are absent, so code defaults are always used.

**Summary:** All fields empty/absent. Code defaults always used. No discrepancies.

---

## 10. Apply Step 4 (`apply/apply-step-4`)

**Source:** `src/lib/storyblok/apply-step4.ts` -> `APPLY_STEP4_DEFAULTS`

The Storyblok story has only a bare `apply_step4_participation` component with no fields populated.

All fields (header_emoji, title, subtitle, build_label, strike_label, etc.) are absent, so code defaults are always used.

**Summary:** All fields empty/absent. Code defaults always used. No discrepancies.

---

## 11. Apply Step 5 (`apply/apply-step-5`)

**Source:** `src/lib/storyblok/apply-step5.ts` -> `APPLY_STEP5_DEFAULTS`

The Storyblok story has only a bare `apply_step5_about` component with no fields populated.

All fields (header_emoji, title, subtitle, why_bm_label, what_bring_label, etc.) are absent, so code defaults are always used.

**Summary:** All fields empty/absent. Code defaults always used. No discrepancies.

---

## 12. Pay Dues Page (`members/pay-dues-page`)

**Sources:** `src/lib/storyblok/pay-dues.ts` + various block component files in `src/app/(portal)/member/pay-dues/blocks/`

This is the most complex page with many block-based sections. Defaults are spread across individual component files.

### Hero section (`pay_dues_hero`)

| Field | Storyblok Value | Code Default | Status |
|-------|----------------|--------------|--------|
| `title` | `"Pay Your Dues"` | `"Pay Camp Dues"` | **DIFFERS** |
| `subtitle` | `"Secure your spot in camp! Pay MEOW!"` | `"Complete your payment to secure your spot at Waffles & House."` | **DIFFERS** |

### Dues Cover section (`pay_dues_dues_cover`)

| Field | Storyblok Value | Code Default | Status |
|-------|----------------|--------------|--------|
| `title` | `"Why are our dues offered in tiers? What do they cover?"` | `"What Your Dues Cover"` | **DIFFERS** |
| `intro` | (richtext: "We want Burning Man to be more accessible!...") | `"Your contribution makes camp possible. Here's what we provide:"` | **DIFFERS** |
| `items` | 11 items with icons (Full Power Grid, Private Showers, Private Porta Potties, Camp Meals, Sound System, W&H Swag, Waffle Supplies, Shade Structures, Our Walk in Fridge, Storage & Transport, Scholarship Fund) | 10 items without icons (Full Power Grid, Heated Showers, Porta Potties, Camp Meals, Waffle Supplies, Sound System, Chilly Kitchen, Shade Structures, W&H Swag, Storage & Transport) | **DIFFERS** |

Item-by-item differences:
- Storyblok: "Private Showers" vs Code: "Heated Showers"
- Storyblok: "Private Porta Potties" vs Code: "Porta Potties"
- Storyblok: "Our Walk in Fridge" vs Code: "Chilly Kitchen"
- Storyblok adds "Scholarship Fund" (11th item, not in code defaults)
- Different ordering in some items
- Storyblok items include icon keys (battery_charging, shower_head, etc.); code defaults have no icons

### Scholarship Banner section (`pay_dues_scholarship_banner`)

| Field | Storyblok Value | Code Default | Status |
|-------|----------------|--------------|--------|
| `title` | `""` | `"Scholarship Applied!"` | EMPTY |
| `body` | `""` | `"You have a ${{amount}} scholarship. Use the promo code below at checkout."` | EMPTY |

### Choose Tier section (`pay_dues_choose_tier`)

| Field | Storyblok Value | Code Default | Status |
|-------|----------------|--------------|--------|
| `choose_tier_title` | `"Step 1: What tier is right for you?"` | `"Choose Your Tier"` | **DIFFERS** |
| `choose_tier_intro` | (richtext: "Please honestly reflect on how you adventure...DONATION INFO...") | `"Dues are sliding scale -- pay what you honestly can..."` | **DIFFERS** |
| `min_tier_reason` | `""` | `"Your transport mode (air travel) requires a minimum Supporter tier."` | EMPTY |
| `tier_base_title` | `"The Classic Golden Waffle"` | (none, uses content.ts tier name) | **DIFFERS** (overrides app tier name) |
| `tier_base_subtitle` | `"(W&H's Base Dues)"` | (none) | **DIFFERS** (adds guideline override) |
| `tier_base_body` | (richtext: "When you travel, do you fly Coach?...") | (none) | **DIFFERS** (adds description override) |
| `tier_standard_title` | `"The Whipped Cream Dream"` | (none) | **DIFFERS** |
| `tier_standard_subtitle` | `"(W&H's Base Dues + a sweet donation...)"` | (none) | **DIFFERS** |
| `tier_standard_body` | (richtext: "Do you occasionally fly Premium Economy?...") | (none) | **DIFFERS** |
| `tier_supporter_title` | `"The Smothered and Covered"` | (none) | **DIFFERS** |
| `tier_supporter_subtitle` | `"(W&H Base Dues + a donation dripping in generosity...)"` | (none) | **DIFFERS** |
| `tier_supporter_body` | `"Do you fly Business Class?..."` | (none) | **DIFFERS** |
| `tier_patron_title` | `"The ALL- STAR Special"` | (none) | **DIFFERS** |
| `tier_patron_subtitle` | `"(W&H's Base Dues + an ALL-STAR sized donation...)"` | (none) | **DIFFERS** |
| `tier_patron_body` | `"Do you fly First Class or Private?..."` | (none) | **DIFFERS** |

### Financial Assistance section (`pay_dues_financial_assistance`)

| Field | Storyblok Value | Code Default | Status |
|-------|----------------|--------------|--------|
| `title` | `"Needing a Scholarship to Help Pay Your Dues?"` | `"Need Financial Assistance?"` | **DIFFERS** |
| `body` | (richtext: "Can't cover camp's Base Dues of $995- email us at: treasurer@example.org...") | `"If the minimum amount is out of reach...treasurer@example.org."` | **DIFFERS** |

### Partner section (`pay_dues_partner`)

| Field | Storyblok Value | Code Default | Status |
|-------|----------------|--------------|--------|
| `title` | `"Paying dues for multiple people?"` | `"Paying for Your Partner?"` | **DIFFERS** |
| `body` | (richtext: "Simply increase the number of 'tickets'...") | `"Select 2 tickets in the checkout form below..."` | **DIFFERS** |

### Checkout Help section (`pay_dues_checkout_help`)

| Field | Storyblok Value | Code Default | Status |
|-------|----------------|--------------|--------|
| `title` | `"READ BEFORE YOU PAY!!!! Read how to pay WITHOUT added fees!!"` | `"Before You Pay: Understanding Your Checkout"` | **DIFFERS** |
| `steps` | (richtext: ordered list with detailed fee-avoidance instructions) | (from `GIVEBUTTER_CHECKOUT_HELP.steps`) | **DIFFERS** |
| `scholarship_reminder` | `"Do you need a scholarship to help pay dues?"` | `"Don't forget to enter your promo code at checkout."` | **DIFFERS** |

### Complete Payment section (`pay_dues_complete_payment`)

| Field | Storyblok Value | Code Default | Status |
|-------|----------------|--------------|--------|
| `complete_payment_title` | `""` | `"Complete Payment"` | EMPTY |
| `nonprofit_note` | `""` | `""` | EMPTY |

### Paid Message section (`pay_dues_paid_message`)

| Field | Storyblok Value | Code Default | Status |
|-------|----------------|--------------|--------|
| `prefix` | `""` | `"Your camp dues are paid"` | EMPTY |
| `suffix` | `""` | `". Thank you!"` | EMPTY |

### RV section (`pay_dues_rv`)

| Field | Storyblok Value | Code Default | Status |
|-------|----------------|--------------|--------|
| `title` | `""` | `"Have an RV?"` | EMPTY |
| `body` | (not set) | `'RV placement fees are now paid separately. <a href="/member/pay-rv-fees">Pay your RV placement fee</a>'` | EMPTY |

**Summary:** The Pay Dues page is the most divergent. Many sections have Storyblok content that differs significantly from code defaults, reflecting the admin's preferred tone and wording. The Storyblok content is more casual and camp-specific, while code defaults are more generic/formal.

---

## 13. Email Base (`emails/base`)

**Source:** `src/lib/storyblok/email-content.ts` -> `EMAIL_BASE_DEFAULTS`

| Field | Storyblok Value | Code Default | Status |
|-------|----------------|--------------|--------|
| `logo_text` | `"🧇 Waffles & House"` | `"🧇 Waffles & House"` | MATCH |
| `logo_image` | `"https://a.storyblok.com/f/290481813731719/1500x432/11b514a0af/wafflecamp-logo.png"` | `""` (empty) | **DIFFERS** (Storyblok adds logo image) |
| `footer_text` | `"Waffles & House Theme Camp • Burning Man"` | `"Waffles & House Theme Camp • Burning Man"` | MATCH |
| `footer_url` | `"https://wafflecamp.com"` | `"https://wafflecamp.com"` | MATCH |
| `footer_url_text` | `"wafflecamp.com"` | `"wafflecamp.com"` | MATCH |
| `noreply_text` | `"This email was sent from a no-reply address. Please do not reply directly to this message. If you have questions, reach out to info@wafflecamp.com."` | `"This email was sent from a no-reply address. Please do not reply directly to this message. If you have questions, reach out to info@wafflecamp.com."` | MATCH |
| `contact_email` | `"info@wafflecamp.com"` | `"info@wafflecamp.com"` | MATCH |

**Summary:** Only one difference: Storyblok provides a `logo_image` URL while the code default is empty (text-only fallback). All other fields match.

---

## Overall Summary

### Pages where Storyblok content is all empty (code defaults always used)
- Landing Page
- Login Page
- Verify Page
- Apply Status
- Apply Step 2 (Connection)
- Apply Step 3 (Logistics)
- Apply Step 4 (Build & Strike)
- Apply Step 5 (About You)

### Pages where Storyblok content matches code defaults exactly
- Apply Signup (all fields match)
- Apply Step 1 (all fields match)

### Pages with differences (Storyblok content overrides code defaults)

| Domain | # Differing Fields | Severity |
|--------|-------------------|----------|
| **Pay Dues Page** | ~20+ fields | High — extensively customized in Storyblok |
| **Apply Step 0** | 1 field (`dues.body`) | Low — likely a test/placeholder value (`"They're sliding scale"`) |
| **Email Base** | 1 field (`logo_image`) | Low — intentional addition of logo image |

### Key Findings

1. **Pay Dues is the only page with significant Storyblok customization.** The admin has actively edited tier names (e.g., "The Classic Golden Waffle", "The Whipped Cream Dream"), section titles, intro copy, item lists, financial assistance wording, and checkout help instructions. These Storyblok values represent the admin's preferred tone and should be preserved.

2. **Apply Step 0 has one likely-accidental override.** The `dues.body` field contains `"They're sliding scale"` — a terse placeholder that replaces the much more informative code default. This may need to be cleared in Storyblok or replaced with proper content.

3. **Email Base adds a logo image.** The code default has no image (falls back to text). Storyblok provides the actual camp logo. This is intentional.

4. **Most pages are "scaffolded but empty."** The Storyblok stories exist with correct component structures, but fields are empty, so code defaults are used. This is the expected pattern for pages not yet edited in the CMS.

5. **Apply Signup and Step 1 are fully populated but redundant.** Their Storyblok content exactly mirrors the code defaults. These were likely seeded by the content seeding script and never modified.
