# Spike: Evaluate Loops as a Complement to Resend for Segmented/Broadcast Email

## Context

Wafflecamp currently uses **Resend** for all email: transactional (magic links, interview invites, meeting notifications) and marketing (broadcasts to audiences/segments). The question is whether **Loops** (loops.so) would add value for more advanced segmented and automated email workflows — drip campaigns, onboarding sequences, dues reminders, event countdowns — that Resend's broadcast feature doesn't natively support.

### Current Resend Integration

| Capability | Implementation |
|------------|---------------|
| Transactional email | `src/lib/email/client.ts` — `sendEmail()` with React templates |
| Bulk transactional | `sendBulkEmails()` — parallel `sendEmail()` via `Promise.allSettled` |
| Broadcast (audience) | `src/lib/email/resend-broadcasts.ts` — create audience, add contacts, send |
| Broadcast (segment) | `admin/email/actions.ts` — `sendSegmentBroadcast()` targeting configured segments |
| Contact sync | `src/lib/email/resend-contacts.ts` — sync profiles with properties and segment membership |
| Segments | 3 configured: Unpaid Dues, RV Fees Owed, Admins |
| Contact properties | 7 synced: has_paid_base_dues, has_paid_rv_dues, owns_rv_shelter, shelter_type, member_status, role, is_attending |
| Template override | Resend-hosted templates with `{{variable}}` merge tags |

## Options Evaluated

### Option A: Stay with Resend Only

**What it does**: Keep the current setup. Resend handles transactional and broadcast email. Any automation (drip campaigns, scheduled reminders) would be built in-app using cron jobs or Supabase Edge Functions.

**Pros:**
- Zero migration effort — already fully integrated
- Single vendor, single bill, single API key
- React email templates (code-controlled, version-controlled)
- Cheaper at our scale: free tier (1,000 contacts) or $40/mo for 5,000 contacts with unlimited broadcasts
- Extensive SDK support (Node, Python, PHP, Go, Ruby, Java, .NET)

**Cons:**
- No built-in automation/drip sequences — must build in-app
- No visual email editor for non-technical admins (broadcasts use code templates)
- Segment management is manual (code-defined segments, not UI-managed)
- No event-triggered automation (e.g., "send reminder 3 days before arrival")

**Effort:** None (status quo)

### Option B: Add Loops for Marketing, Keep Resend for Transactional

**What it does**: Use Loops for all marketing/broadcast email (drip campaigns, newsletters, event reminders) and keep Resend for transactional email (magic links, interview invites, payment receipts).

**Pros:**
- Automated email sequences ("Loops") — onboarding drips, dues reminders, event countdowns
- Event-driven triggers — send emails when user properties change (e.g., `is_attending` flips to true)
- WYSIWYG email editor — non-technical admins can create and edit campaigns
- Mailing lists — self-serve subscription management
- Built-in Supabase integration — webhook syncs auth.users automatically
- Contact properties and segmentation in a UI dashboard

**Cons:**
- Two email vendors to manage (Resend + Loops)
- Loops' Supabase integration only syncs `auth.users` — our custom profile data (dues status, shelter type, attendance) would need API-based sync via the Loops JS SDK
- $49/month minimum (Starter plan for 5,000 contacts) on top of Resend costs
- Duplicate contact management — must keep both Resend contacts and Loops contacts in sync
- Loops' JS SDK is less mature than Resend's (fewer methods, 10 req/sec rate limit)
- Must migrate or duplicate existing broadcast templates
- Another API key / secret to manage

**Effort:** Medium (2-3 days)
- Install `loops` npm package
- Create `src/lib/loops/client.ts` with contact sync
- Add Supabase webhook for auth.users → Loops
- Build custom sync for profile properties (similar to existing Resend contact sync)
- Migrate or recreate broadcast templates in Loops editor
- Update admin email UI to send via Loops instead of Resend broadcasts

### Option C: Replace Resend Entirely with Loops

**What it does**: Move all email (transactional + marketing) to Loops.

**Pros:**
- Single vendor for all email
- Full automation suite
- Simplified architecture

**Cons:**
- Loops' transactional API is less feature-rich than Resend's
- No React email template support — must rebuild all templates in Loops' editor
- Loss of code-controlled templates (currently 15+ React email components)
- Loops doesn't support SMTP relay or attachments in the same way
- Higher risk — ripping out a working system
- Loops SDK doesn't have `sendBulkEmails` equivalent

**Effort:** High (5-7 days) — full migration of 15+ templates, all send paths, contact sync

## Pricing Comparison (Wafflecamp Scale: ~150 members)

| | Resend | Loops | Both |
|--|--------|-------|------|
| Free tier | 1,000 contacts / unlimited broadcasts | 4,000 sends/mo | Both free tiers |
| Paid tier | $40/mo (5,000 contacts) | $49/mo (5,000 contacts) | $89/mo |
| Email volume | Unlimited sends | Unlimited sends (paid) | Split across both |
| Our likely cost | **$0** (under 1,000 contacts) | **$0** (under 4,000 sends/mo) | **$0** |

At ~150 members, we fit comfortably in both free tiers. Cost is not a differentiator.

## Recommendation: Option A — Stay with Resend Only (for now)

**Rationale:**

1. **We don't have automation needs yet.** Our current broadcasts are admin-triggered, not automated. We don't have onboarding drip sequences, and dues reminders are sent manually. Adding Loops solves a problem we don't currently have.

2. **Resend's broadcast features are sufficient.** Segment-based broadcasts (Unpaid Dues, RV Fees Owed, Admins) cover our current targeting needs. The admin email UI lets admins filter by status, attendance, tags, and individual members.

3. **Dual-vendor complexity isn't worth it.** Keeping two contact databases in sync, managing two sets of API keys, and splitting email logic across two services adds maintenance burden disproportionate to the ~150-person audience.

4. **If we need automation later, Resend is adding features.** Resend's 2025-2026 roadmap includes automation and sequencing capabilities. By the time we need drip campaigns, Resend may natively support them.

5. **Loops' Supabase integration is limited.** It only syncs `auth.users`, not our custom profile data. We'd need to build the same contact sync infrastructure we already have for Resend — duplicated effort.

### When to Revisit

Re-evaluate Loops if any of these become true:
- We need automated drip sequences (onboarding, dues reminders, event countdowns)
- Non-technical admins need a visual email editor (vs. current code-based templates)
- Resend's broadcast/segment features hit a ceiling we can't work around
- Membership grows past 500+ where manual broadcasts become unwieldy

## Follow-Up Cards

No implementation cards needed at this time. The recommendation is to stay with Resend. If automation needs arise, create a card to evaluate Loops again with specific use cases defined.
