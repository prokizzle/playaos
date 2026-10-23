# Communication Preferences Design

## Overview

Add opt-in/opt-out controls for marketing communications and admin notifications.

## Goals

- Collect email marketing consent at signup (GDPR/CAN-SPAM compliant)
- Allow members to manage preferences in their profile
- Provide one-click unsubscribe links in marketing emails
- Let admins control which system notifications they receive
- Future-proof for SMS/WhatsApp when those channels are added

## Data Model

Add columns to `profiles` table:

```sql
-- Member communication preferences (marketing/optional)
email_marketing_opt_in BOOLEAN DEFAULT false,
sms_opt_in BOOLEAN DEFAULT false,           -- Future: when SMS is added
whatsapp_opt_in BOOLEAN DEFAULT false,      -- Future: when WhatsApp is added
marketing_opt_in_at TIMESTAMPTZ,            -- Legal: when they opted in
marketing_opt_out_at TIMESTAMPTZ,           -- Legal: when they opted out

-- Admin notification preferences (JSONB for flexibility)
admin_notification_prefs JSONB DEFAULT '{}'::jsonb
```

Admin notification prefs structure:
```json
{
  "applications": true,
  "payments": true,
  "shifts": false
}
```

## Implementation

### 1. Email Gate Changes

Location: `src/app/(public)/apply/components/email-gate.tsx`

Add marketing opt-in checkbox before submit button:
- Unchecked by default (opt-in, not opt-out)
- Clear, simple language: "Send me updates about Waffles & House events and community news"
- Pass opt-in status to `sendMagicLink` action

The action stores the preference when creating/updating the profile.

### 2. Member Profile Preferences

Location: `src/app/(portal)/member/profile/` (new component)

Communication Preferences card with:
- "Account & Application Updates" - shown as Required (transactional, cannot opt out)
- "Community Updates" - toggle for marketing emails
- Future: SMS/WhatsApp toggles when enabled

Behavior:
- Toggle triggers instant save via server action
- No separate save button needed

### 3. Magic Unsubscribe Link

New API route: `src/app/api/unsubscribe/route.ts`

Flow:
1. Marketing emails include footer link: `/api/unsubscribe?token=<jwt>`
2. Token is JWT signed with `SUPABASE_JWT_SECRET`
3. Payload: `{ sub: user_id, type: "unsubscribe", exp: <30 days> }`
4. GET request verifies token, updates profile, redirects to `/unsubscribed`

Helper function for email templates:
```typescript
export function generateUnsubscribeUrl(userId: string): string
```

New page: `src/app/(public)/unsubscribed/page.tsx` - simple confirmation

### 4. Admin Notification Preferences

Location: Member profile page, visible only to admins

Toggles for:
- **Applications**: New applications, status changes, interviews
- **Payments**: Payment received, failed, dues reminders
- **Shifts & Scheduling**: Coverage gaps, no-shows, schedule changes

Email sending functions check preferences:
```typescript
async function notifyAdminsOfNewApplication(applicationId: string) {
  const admins = await getAdminsWithNotificationPref("applications", true);
  // Send only to admins who have this preference enabled
}
```

## Migration Strategy

| User Type | Default State |
|-----------|---------------|
| Existing members | `email_marketing_opt_in = false` (conservative) |
| Existing admins | All notification prefs = true (preserve behavior) |
| New users | Capture at email gate |

## Files to Create/Modify

### New Files
- `supabase/migrations/00087_add_communication_preferences.sql`
- `src/app/api/unsubscribe/route.ts`
- `src/app/(public)/unsubscribed/page.tsx`
- `src/lib/email/unsubscribe.ts` (token generation/verification)
- `src/components/member/communication-preferences.tsx`

### Modified Files
- `src/app/(public)/apply/components/email-gate.tsx` - add checkbox
- `src/app/(public)/apply/actions.ts` - pass opt-in to profile creation
- `src/app/(portal)/member/profile/page.tsx` - add preferences section
- `src/app/(portal)/member/profile/actions.ts` - add update preferences action
- Email templates - add unsubscribe footer

## Open Questions

None - design approved.
