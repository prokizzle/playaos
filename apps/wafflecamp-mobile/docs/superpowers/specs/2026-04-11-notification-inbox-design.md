# Notification Inbox

**Date:** 2026-04-11
**Status:** Approved
**Scope:** Real notification inbox with read/unread tracking, push integration, and badge counts

## Context

The app has a working push notification pipeline:
- `lib/push-notifications.ts` registers for Expo push tokens, syncs to `profiles.expo_push_token`
- `lib/notifications.ts` handles foreground toasts and tap deep linking via `CATEGORY_ROUTES`
- `hooks/use-realtime-notifications.ts` subscribes to Supabase Realtime broadcast for in-app toasts
- Admin app's `send-expo-notification` Edge Function sends via Expo push tokens

The backend already has a `notification_log` table with real data:

| Column | Type | Notes |
|--------|------|-------|
| `id` | uuid PK | `gen_random_uuid()` |
| `user_ids` | uuid[] | Array of recipient user IDs |
| `category` | text | e.g. `payment_confirmation`, `application_approved` |
| `title` | text | Notification title |
| `body` | text | Notification body |
| `data` | jsonb | Additional payload |
| `status` | text | `pending` / `sent` |
| `sent_at` | timestamptz | When the notification was sent |
| `created_at` | timestamptz | Row creation time |

**What's missing:** The Inbox screen (`app/(member)/inbox.tsx`) is a static stub. There's no read/unread tracking, no notification history display, no badge count, and push notification taps don't sync with an inbox.

## Features

### 1. Database: `notification_reads` Table

**File:** `../waffles-admin-app/supabase/migrations/XXXX_notification_reads.sql`

New table:

```sql
CREATE TABLE notification_reads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  notification_id uuid NOT NULL REFERENCES notification_log(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  read_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (notification_id, user_id)
);
```

RLS policies:
- SELECT: `auth.uid() = user_id`
- INSERT: `auth.uid() = user_id`
- No UPDATE/DELETE needed (reads are immutable)

### 2. Database: `user_notifications` View

View that joins `notification_log` with `notification_reads` for the current user:

```sql
CREATE OR REPLACE VIEW user_notifications AS
SELECT
  nl.id,
  nl.category,
  nl.title,
  nl.body,
  nl.data,
  nl.sent_at,
  nl.created_at,
  nr.read_at,
  unnest(nl.user_ids) AS user_id
FROM notification_log nl
LEFT JOIN notification_reads nr
  ON nr.notification_id = nl.id
  AND nr.user_id = unnest(nl.user_ids)
WHERE nl.status = 'sent';
```

Note: The `unnest` approach may need to be a function or lateral join depending on PostgREST compatibility. If the view doesn't work with PostgREST (due to `unnest`), use an RPC instead:

```sql
CREATE OR REPLACE FUNCTION get_user_notifications(uid uuid)
RETURNS TABLE (
  id uuid,
  category text,
  title text,
  body text,
  data jsonb,
  sent_at timestamptz,
  created_at timestamptz,
  read_at timestamptz
) AS $$
  SELECT
    nl.id, nl.category, nl.title, nl.body, nl.data, nl.sent_at, nl.created_at, nr.read_at
  FROM notification_log nl
  LEFT JOIN notification_reads nr ON nr.notification_id = nl.id AND nr.user_id = uid
  WHERE uid = ANY(nl.user_ids)
    AND nl.status = 'sent'
  ORDER BY nl.created_at DESC
  LIMIT 100;
$$ LANGUAGE sql STABLE SECURITY DEFINER;
```

### 3. Database: `unread_notification_count` RPC

```sql
CREATE OR REPLACE FUNCTION unread_notification_count(uid uuid)
RETURNS integer AS $$
  SELECT count(*)::integer
  FROM notification_log nl
  WHERE uid = ANY(nl.user_ids)
    AND nl.status = 'sent'
    AND NOT EXISTS (
      SELECT 1 FROM notification_reads nr
      WHERE nr.notification_id = nl.id AND nr.user_id = uid
    );
$$ LANGUAGE sql STABLE SECURITY DEFINER;
```

### 4. Types

**File:** `types/notifications.ts`

```typescript
export interface Notification {
  id: string;
  category: string;
  title: string;
  body: string;
  data: Record<string, unknown> | null;
  sentAt: string;
  createdAt: string;
  readAt: string | null;
}
```

### 5. Hooks

**File:** `hooks/use-notifications.ts`

**`useNotifications()`** — TanStack Query calling `get_user_notifications` RPC with the current user ID. Returns `Notification[]`. Maps snake_case response to camelCase.

**`useUnreadCount()`** — TanStack Query calling `unread_notification_count` RPC. Returns `number`. Also syncs the OS badge via `Notifications.setBadgeCountAsync(count)` in an effect.

**`useMarkRead()`** — mutation that inserts into `notification_reads` via Supabase `.from('notification_reads').insert({ notification_id, user_id })`. On success, invalidates both `notifications` and `unread-count` query keys.

**`useMarkAllRead()`** — mutation that bulk-inserts read rows for all unread notifications. Fetches the unread notification IDs first, then batch-inserts. On success, invalidates queries and sets OS badge to 0.

### 6. Inbox Screen

**File:** `app/(member)/inbox.tsx` (replace stub)

- FlatList of notifications from `useNotifications()`
- Each row is a `NotificationRow` component
- Pull-to-refresh via `refetch`
- "Mark All Read" button in header (via `useMarkAllRead`)
- Empty state: keep the existing "No notifications yet" message
- Loading state: `ActivityIndicator`

### 7. Notification Row Component

**File:** `components/member/notification-row.tsx`

- Paper `List.Item` or custom `TouchableRipple` card
- Left: category icon (map categories to Material icons — e.g. `payment_confirmation` → `cash-check`, `application_approved` → `check-circle`, `shift_reminder` → `clock-outline`)
- Center: title (bold if unread), body (1-line truncated), relative time from `createdAt` (use a simple "Xm/Xh/Xd ago" helper or `formatDistanceToNow` from date-fns if available, otherwise hand-roll)
- Unread indicator: left border accent or dot + bolder text
- On tap: call `markRead(notification.id)`, then navigate via `CATEGORY_ROUTES[notification.category]` from `lib/notifications.ts`

### 8. Badge on Inbox Icon

The inbox is currently opened via a bell icon in the member home screen. Update it to include a Paper `Badge` showing the unread count from `useUnreadCount()`. Hide the badge when count is 0.

### 9. Push Integration

#### Foreground push → refresh inbox

**File:** `lib/notifications.ts` — modify `registerNotificationHandlers`

In the foreground listener (`addNotificationReceivedListener`), after showing the toast, import and call `queryClient.invalidateQueries({ queryKey: ['notifications'] })` and `queryClient.invalidateQueries({ queryKey: ['unread-count'] })`.

This requires importing the query client. Use `import { queryClient } from '@/lib/query-client'` (the app already exports a shared query client instance).

#### Tap push → mark read + navigate

**File:** `lib/notifications.ts` — modify the tap listener

Extract `notification_log_id` from `data` payload. If present, insert a read row before navigating:

```typescript
const notificationLogId = data?.notification_log_id as string | undefined;
if (notificationLogId) {
  supabase.from('notification_reads').upsert({
    notification_id: notificationLogId,
    user_id: currentUserId,
  }).then(() => {
    queryClient.invalidateQueries({ queryKey: ['notifications'] });
    queryClient.invalidateQueries({ queryKey: ['unread-count'] });
  });
}
```

This is fire-and-forget — don't block navigation on the DB write.

#### Edge Function change

**File:** `../waffles-admin-app/supabase/functions/send-expo-notification`

Include `notification_log_id` in the push payload `data` field when sending via Expo push API. The Edge Function already has access to the `notification_log` row ID — just add it to the data object.

### 10. Realtime → Refresh Inbox

**File:** `hooks/use-realtime-notifications.ts`

After showing the toast on broadcast receive, also invalidate the `notifications` and `unread-count` query keys:

```typescript
import { queryClient } from '@/lib/query-client';

// Inside the broadcast handler, after the toast:
queryClient.invalidateQueries({ queryKey: ['notifications'] });
queryClient.invalidateQueries({ queryKey: ['unread-count'] });
```

## Files Summary

| File | Action | Description |
|------|--------|-------------|
| `../waffles-admin-app/supabase/migrations/XXXX_notification_reads.sql` | Create | Table, RPC functions, RLS policies |
| `../waffles-admin-app/supabase/functions/send-expo-notification` | Modify | Add `notification_log_id` to push data payload |
| `types/notifications.ts` | Create | `Notification` interface |
| `hooks/use-notifications.ts` | Create | `useNotifications`, `useUnreadCount`, `useMarkRead`, `useMarkAllRead` |
| `components/member/notification-row.tsx` | Create | Notification list item with category icon, unread indicator |
| `app/(member)/inbox.tsx` | Modify | Replace stub with FlatList inbox |
| `lib/notifications.ts` | Modify | Invalidate cache on foreground push, mark read on tap |
| `hooks/use-realtime-notifications.ts` | Modify | Invalidate notifications cache on broadcast |
| Member home header | Modify | Add Badge with unread count |

## Testing

- Unit tests for `get_user_notifications` RPC (returns correct notifications for user, respects read status)
- Unit tests for `unread_notification_count` RPC
- Unit tests for notification type mapping (snake_case → camelCase)
- Manual: open Inbox — see notification history with titles, bodies, times
- Manual: tap a notification — marks as read (text becomes subdued), navigates to correct screen
- Manual: "Mark All Read" — all notifications become read, badge clears
- Manual: receive a push while app is open — inbox refreshes, badge increments
- Manual: tap a push notification from lock screen — opens app, marks notification read, navigates
- Manual: badge count on inbox icon matches unread count
- Manual: OS app icon badge matches unread count
