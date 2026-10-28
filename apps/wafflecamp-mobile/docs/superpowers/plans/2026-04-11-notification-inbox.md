# Notification Inbox Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a real notification inbox that stores and displays notification history with read/unread tracking, badge counts, and deep linking.

**Architecture:** The `notification_log` table already exists with sent notifications. We add a `notification_reads` junction table for per-user read tracking, an RPC to query user notifications, and a count RPC for badges. The mobile app gets a new hooks file, a notification row component, and a rewritten inbox screen. Realtime broadcast and foreground push both invalidate the inbox cache.

**Tech Stack:** Supabase (Postgres, RPC, RLS), React Native Paper (MD3), TanStack Query, expo-notifications

**Spec:** `docs/superpowers/specs/2026-04-11-notification-inbox-design.md`

**Note on push tap → mark read:** The admin app's `sendPush()` inserts into `notification_log` _after_ sending the push, so the `notification_log.id` isn't available in the push payload. For v1, marking read happens only when the user taps a notification _in the inbox_. Push taps still deep link as before.

---

## Task 1: Database Migration — notification_reads, RPCs, RLS

**Files:**
- Create: `../waffles-admin-app/supabase/migrations/00232_notification_reads.sql`

- [ ] **Step 1: Write the migration file**

Create `../waffles-admin-app/supabase/migrations/00232_notification_reads.sql`:

```sql
-- notification_reads: per-user read tracking for notification inbox
CREATE TABLE notification_reads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  notification_id uuid NOT NULL REFERENCES notification_log(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  read_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (notification_id, user_id)
);

-- Index for fast lookup by user
CREATE INDEX idx_notification_reads_user_id ON notification_reads(user_id);

-- RLS
ALTER TABLE notification_reads ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can read own notification reads"
  ON notification_reads FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "Users can insert own notification reads"
  ON notification_reads FOR INSERT
  WITH CHECK (auth.uid() = user_id);

-- RPC: get notifications for a user (newest first, limit 100)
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
    nl.id,
    nl.category,
    nl.title,
    nl.body,
    nl.data,
    nl.sent_at,
    nl.created_at,
    nr.read_at
  FROM notification_log nl
  LEFT JOIN notification_reads nr
    ON nr.notification_id = nl.id AND nr.user_id = uid
  WHERE uid = ANY(nl.user_ids)
    AND nl.status = 'sent'
  ORDER BY nl.created_at DESC
  LIMIT 100;
$$ LANGUAGE sql STABLE SECURITY DEFINER;

-- RPC: count unread notifications for a user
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

- [ ] **Step 2: Apply the migration locally**

Run: `cd ../waffles-admin-app && supabase db push --local`
Expected: Migration applies successfully.

- [ ] **Step 3: Verify the RPCs work**

Run in Supabase SQL editor or via CLI:
```sql
-- Replace with a real user ID from notification_log.user_ids
SELECT * FROM get_user_notifications('0ad860ea-8db1-410c-a32e-d367a18f97a7') LIMIT 5;
SELECT unread_notification_count('0ad860ea-8db1-410c-a32e-d367a18f97a7');
```
Expected: Returns notifications for the user, unread count > 0.

- [ ] **Step 4: Commit**

```bash
cd ../waffles-admin-app
git add supabase/migrations/00232_notification_reads.sql
git commit -m "feat: add notification_reads table with RPCs for inbox"
```

---

## Task 2: Types and Notification Hooks

**Files:**
- Create: `types/notifications.ts`
- Create: `hooks/use-notifications.ts`
- Create: `__tests__/hooks/use-notifications.test.ts`

- [ ] **Step 1: Create notification type**

Create `types/notifications.ts`:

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

- [ ] **Step 2: Write tests for the mapper**

Create `__tests__/hooks/use-notifications.test.ts`:

```typescript
import { describe, it, expect } from 'vitest';
import { mapNotificationFromRpc } from '@/hooks/use-notifications';

describe('mapNotificationFromRpc', () => {
  it('maps RPC row to Notification type', () => {
    const result = mapNotificationFromRpc({
      id: 'n1',
      category: 'payment_confirmation',
      title: 'Payment Received',
      body: "You're on the roster!",
      data: { amount: '100' },
      sent_at: '2026-04-10T20:15:53Z',
      created_at: '2026-04-10T20:15:54Z',
      read_at: null,
    });
    expect(result).toEqual({
      id: 'n1',
      category: 'payment_confirmation',
      title: 'Payment Received',
      body: "You're on the roster!",
      data: { amount: '100' },
      sentAt: '2026-04-10T20:15:53Z',
      createdAt: '2026-04-10T20:15:54Z',
      readAt: null,
    });
  });

  it('maps read notification', () => {
    const result = mapNotificationFromRpc({
      id: 'n2',
      category: 'shift_reminder',
      title: 'Shift Tomorrow',
      body: 'Your shift starts at 10am',
      data: null,
      sent_at: '2026-04-10T10:00:00Z',
      created_at: '2026-04-10T10:00:00Z',
      read_at: '2026-04-10T12:00:00Z',
    });
    expect(result.readAt).toBe('2026-04-10T12:00:00Z');
  });
});
```

- [ ] **Step 3: Run tests to verify they fail**

Run: `npx vitest run __tests__/hooks/use-notifications.test.ts`
Expected: FAIL — `mapNotificationFromRpc` doesn't exist.

- [ ] **Step 4: Create the hooks file**

Create `hooks/use-notifications.ts`:

```typescript
import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as ExpoNotifications from 'expo-notifications';
import { useEffect } from 'react';
import { logger } from '@/lib/logger';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/stores/auth-store';
import type { Notification } from '@/types/notifications';

interface RpcNotificationRow {
  id: string;
  category: string;
  title: string;
  body: string;
  data: Record<string, unknown> | null;
  sent_at: string;
  created_at: string;
  read_at: string | null;
}

export function mapNotificationFromRpc(row: RpcNotificationRow): Notification {
  return {
    id: row.id,
    category: row.category,
    title: row.title,
    body: row.body,
    data: row.data,
    sentAt: row.sent_at,
    createdAt: row.created_at,
    readAt: row.read_at,
  };
}

export const notificationsQueryOptions = (userId: string) =>
  queryOptions({
    queryKey: ['notifications', userId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_user_notifications', { uid: userId });
      if (error) throw error;
      return (data as RpcNotificationRow[]).map(mapNotificationFromRpc);
    },
    enabled: !!userId,
  });

export function useNotifications() {
  const userId = useAuthStore((s) => s.session?.user?.id);
  return useQuery(notificationsQueryOptions(userId || ''));
}

export const unreadCountQueryOptions = (userId: string) =>
  queryOptions({
    queryKey: ['unread-count', userId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('unread_notification_count', { uid: userId });
      if (error) throw error;
      return (data as number) ?? 0;
    },
    enabled: !!userId,
  });

export function useUnreadCount() {
  const userId = useAuthStore((s) => s.session?.user?.id);
  const query = useQuery(unreadCountQueryOptions(userId || ''));

  // Sync OS badge with unread count
  useEffect(() => {
    if (query.data != null) {
      ExpoNotifications.setBadgeCountAsync(query.data).catch(() => {});
    }
  }, [query.data]);

  return query;
}

export function useMarkRead() {
  const queryClient = useQueryClient();
  const userId = useAuthStore((s) => s.session?.user?.id);
  return useMutation({
    mutationFn: async (notificationId: string) => {
      if (!userId) throw new Error('Not authenticated');
      const { error } = await supabase
        .from('notification_reads')
        .upsert({ notification_id: notificationId, user_id: userId });
      if (error) throw error;
    },
    onSuccess: () => {
      if (userId) {
        queryClient.invalidateQueries({ queryKey: ['notifications', userId] });
        queryClient.invalidateQueries({ queryKey: ['unread-count', userId] });
      }
    },
    onError: (err) => {
      logger.captureException(err, { context: 'mark-notification-read' });
    },
  });
}

export function useMarkAllRead() {
  const queryClient = useQueryClient();
  const userId = useAuthStore((s) => s.session?.user?.id);
  return useMutation({
    mutationFn: async (unreadIds: string[]) => {
      if (!userId || unreadIds.length === 0) return;
      const rows = unreadIds.map((notificationId) => ({
        notification_id: notificationId,
        user_id: userId,
      }));
      const { error } = await supabase.from('notification_reads').upsert(rows);
      if (error) throw error;
    },
    onSuccess: () => {
      if (userId) {
        queryClient.invalidateQueries({ queryKey: ['notifications', userId] });
        queryClient.invalidateQueries({ queryKey: ['unread-count', userId] });
        ExpoNotifications.setBadgeCountAsync(0).catch(() => {});
      }
    },
    onError: (err) => {
      logger.captureException(err, { context: 'mark-all-notifications-read' });
    },
  });
}
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `npx vitest run __tests__/hooks/use-notifications.test.ts`
Expected: All tests PASS.

- [ ] **Step 6: Commit**

```bash
git add types/notifications.ts hooks/use-notifications.ts __tests__/hooks/use-notifications.test.ts
git commit -m "feat: add notification types and hooks with read/unread tracking"
```

---

## Task 3: Notification Row Component

**Files:**
- Create: `components/member/notification-row.tsx`

- [ ] **Step 1: Create the category icon map**

Create `components/member/notification-row.tsx`:

```typescript
import { StyleSheet, View } from 'react-native';
import { Icon, Text, TouchableRipple, useTheme } from 'react-native-paper';
import type { Notification } from '@/types/notifications';

const CATEGORY_ICONS: Record<string, string> = {
  payment_confirmation: 'cash-check',
  payment_reminder: 'cash-clock',
  payment_nudge: 'cash-clock',
  application_received: 'file-document-check',
  application_approved: 'check-circle',
  application_rejected: 'close-circle',
  application_waitlisted: 'clock-outline',
  interview_invite: 'calendar-account',
  interviewer_assigned: 'account-search',
  shift_assignment_notification: 'calendar-clock',
  shift_reminder: 'alarm',
  admin_broadcast: 'bullhorn',
  shelter_invitation: 'tent',
  new_applicant_notification: 'account-plus',
  chat_group_invitation: 'chat',
};

function getCategoryIcon(category: string): string {
  return CATEGORY_ICONS[category] ?? 'bell';
}

function formatRelativeTime(dateStr: string): string {
  const now = Date.now();
  const then = new Date(dateStr).getTime();
  const diffMs = now - then;
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return 'just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d ago`;
  return new Date(dateStr).toLocaleDateString();
}

interface NotificationRowProps {
  notification: Notification;
  onPress: (notification: Notification) => void;
}

export function NotificationRow({ notification, onPress }: NotificationRowProps) {
  const theme = useTheme();
  const isUnread = notification.readAt === null;

  return (
    <TouchableRipple onPress={() => onPress(notification)}>
      <View
        style={[
          styles.row,
          { borderBottomColor: theme.colors.surfaceVariant },
          isUnread && { backgroundColor: theme.colors.elevation.level1 },
        ]}
      >
        <View style={styles.iconContainer}>
          <Icon
            source={getCategoryIcon(notification.category)}
            size={24}
            color={isUnread ? theme.colors.primary : theme.colors.onSurfaceVariant}
          />
        </View>
        <View style={styles.content}>
          <View style={styles.titleRow}>
            <Text
              variant="titleSmall"
              numberOfLines={1}
              style={[
                styles.title,
                { color: theme.colors.onSurface },
                !isUnread && { fontWeight: '400' },
              ]}
            >
              {notification.title}
            </Text>
            <Text variant="labelSmall" style={{ color: theme.colors.onSurfaceVariant }}>
              {formatRelativeTime(notification.createdAt)}
            </Text>
          </View>
          <Text
            variant="bodySmall"
            numberOfLines={1}
            style={{ color: theme.colors.onSurfaceVariant }}
          >
            {notification.body}
          </Text>
        </View>
        {isUnread && (
          <View style={[styles.unreadDot, { backgroundColor: theme.colors.primary }]} />
        )}
      </View>
    </TouchableRipple>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  iconContainer: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  content: {
    flex: 1,
    marginRight: 8,
  },
  titleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 2,
  },
  title: {
    flex: 1,
    marginRight: 8,
  },
  unreadDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
});
```

- [ ] **Step 2: Commit**

```bash
git add components/member/notification-row.tsx
git commit -m "feat: add NotificationRow component with category icons and unread indicator"
```

---

## Task 4: Inbox Screen

**Files:**
- Modify: `app/(member)/inbox.tsx`

- [ ] **Step 1: Replace the stub**

Replace the entire contents of `app/(member)/inbox.tsx`:

```typescript
import { useCallback } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Button, Text, useTheme } from 'react-native-paper';
import { router } from 'expo-router';
import { NotificationRow } from '@/components/member/notification-row';
import { useMarkAllRead, useMarkRead, useNotifications } from '@/hooks/use-notifications';
import type { Notification } from '@/types/notifications';

const CATEGORY_ROUTES: Record<string, string> = {
  application_approved: '/(applicant)/status',
  application_rejected: '/(applicant)/status',
  application_waitlisted: '/(applicant)/status',
  interview_invite: '/(applicant)/status',
  payment_confirmation: '/(member)/payments',
  payment_reminder: '/(member)/payments',
  payment_nudge: '/(member)/payments',
  shift_assignment_notification: '/(member)/shifts',
  shift_reminder: '/(member)/shifts',
  chat_group_invitation: '/(member)/index',
  admin_broadcast: '/(member)/index',
  shelter_invitation: '/(member)/shelter',
  new_applicant_notification: '/(admin)/(tabs)/applications',
};

export default function InboxScreen() {
  const theme = useTheme();
  const { data: notifications, isLoading, refetch, isRefetching } = useNotifications();
  const markRead = useMarkRead();
  const markAllRead = useMarkAllRead();

  const unreadIds = (notifications ?? []).filter((n) => n.readAt === null).map((n) => n.id);

  const handlePress = useCallback(
    (notification: Notification) => {
      if (notification.readAt === null) {
        markRead.mutate(notification.id);
      }
      const route = CATEGORY_ROUTES[notification.category];
      if (route) {
        router.back();
        setTimeout(() => router.push(route as any), 100);
      }
    },
    [markRead],
  );

  const handleMarkAllRead = useCallback(() => {
    if (unreadIds.length > 0) {
      markAllRead.mutate(unreadIds);
    }
  }, [markAllRead, unreadIds]);

  if (isLoading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" />
      </View>
    );
  }

  return (
    <View style={[styles.flex, { backgroundColor: theme.colors.background }]}>
      {unreadIds.length > 0 && (
        <View style={styles.markAllRow}>
          <Button
            mode="text"
            compact
            onPress={handleMarkAllRead}
            loading={markAllRead.isPending}
          >
            Mark All Read
          </Button>
        </View>
      )}
      <FlatList
        data={notifications}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => (
          <NotificationRow notification={item} onPress={handlePress} />
        )}
        refreshing={isRefetching}
        onRefresh={refetch}
        contentContainerStyle={
          (!notifications || notifications.length === 0) ? styles.emptyContainer : undefined
        }
        ListEmptyComponent={
          <View style={styles.empty}>
            <Text
              variant="bodyLarge"
              style={{ color: theme.colors.onSurfaceVariant, textAlign: 'center' }}
            >
              No notifications yet
            </Text>
            <Text
              variant="bodySmall"
              style={{
                color: theme.colors.onSurfaceVariant,
                textAlign: 'center',
                marginTop: 8,
              }}
            >
              You'll see shift reminders, payment updates, and camp announcements here.
            </Text>
          </View>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  markAllRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  empty: { paddingVertical: 64, paddingHorizontal: 24 },
  emptyContainer: { flexGrow: 1, justifyContent: 'center' },
});
```

- [ ] **Step 2: Manual verification**

Open the app, navigate to Inbox. Should see notification history with icons, titles, bodies, times. Unread notifications should have bold text and a dot. Tap one — should mark as read and navigate to the relevant screen.

- [ ] **Step 3: Commit**

```bash
git add 'app/(member)/inbox.tsx'
git commit -m "feat: replace inbox stub with real notification list"
```

---

## Task 5: Badge on Inbox Icon

**Files:**
- Modify: `app/(member)/index.tsx`

- [ ] **Step 1: Add badge to the bell icon**

In `app/(member)/index.tsx`, add the import:

```typescript
import { Badge } from 'react-native-paper';
import { useUnreadCount } from '@/hooks/use-notifications';
```

Inside the component (near the top, alongside other hooks), add:

```typescript
const { data: unreadCount } = useUnreadCount();
```

Replace the bell `IconButton` at line 166:

```typescript
<IconButton icon="bell-outline" size={24} onPress={() => router.push('/(member)/inbox')} />
```

With:

```tsx
<View>
  <IconButton icon="bell-outline" size={24} onPress={() => router.push('/(member)/inbox')} />
  {(unreadCount ?? 0) > 0 && (
    <Badge size={16} style={{ position: 'absolute', top: 4, right: 4 }}>
      {unreadCount}
    </Badge>
  )}
</View>
```

- [ ] **Step 2: Manual verification**

Open the app. The bell icon should show a badge with the unread count. Mark all read in inbox — badge should disappear.

- [ ] **Step 3: Commit**

```bash
git add 'app/(member)/index.tsx'
git commit -m "feat: add unread notification badge to inbox bell icon"
```

---

## Task 6: Realtime + Push Cache Invalidation

**Files:**
- Modify: `hooks/use-realtime-notifications.ts`
- Modify: `lib/notifications.ts`

- [ ] **Step 1: Invalidate inbox cache on Realtime broadcast**

In `hooks/use-realtime-notifications.ts`, add the import at the top:

```typescript
import { queryClient } from '@/lib/query-client';
```

Inside the broadcast handler (after the toast is shown, around line 37), add:

```typescript
queryClient.invalidateQueries({ queryKey: ['notifications'] });
queryClient.invalidateQueries({ queryKey: ['unread-count'] });
```

- [ ] **Step 2: Invalidate inbox cache on foreground push**

In `lib/notifications.ts`, add the import:

```typescript
import { queryClient } from '@/lib/query-client';
```

Inside the foreground listener (`addNotificationReceivedListener`, after the toast is shown around line 29), add:

```typescript
queryClient.invalidateQueries({ queryKey: ['notifications'] });
queryClient.invalidateQueries({ queryKey: ['unread-count'] });
```

- [ ] **Step 3: Manual verification**

1. Open the app with Inbox visible
2. Trigger a notification from the admin app (e.g. send a test push)
3. The inbox should refresh automatically and the badge should increment
4. A toast should still appear for the foreground notification

- [ ] **Step 4: Commit**

```bash
git add hooks/use-realtime-notifications.ts lib/notifications.ts
git commit -m "feat: invalidate inbox cache on realtime broadcast and foreground push"
```

---

## Task 7: Final Verification & Lint

- [ ] **Step 1: Run all tests**

Run: `npm test`
Expected: All tests pass.

- [ ] **Step 2: Run lint**

Run: `npm run lint`
Expected: No errors.

- [ ] **Step 3: Run typecheck**

Run: `npx tsc --noEmit`
Expected: No errors.

- [ ] **Step 4: Full manual flow test**

1. Open Inbox — see notification history with icons, titles, relative times
2. Unread notifications have bold text, colored icon, dot indicator
3. Tap a notification — marks as read (becomes subdued), navigates to correct screen
4. Bell icon shows badge with unread count
5. Tap "Mark All Read" — all become read, badge disappears, OS badge clears
6. Receive a push while app is open — toast appears, inbox refreshes, badge increments
7. Pull-to-refresh on inbox works
8. Empty state shows when no notifications
9. Test on both iOS and Android

- [ ] **Step 5: Commit any fixes**

```bash
git add -A
git commit -m "chore: lint and format fixes for notification inbox"
```
