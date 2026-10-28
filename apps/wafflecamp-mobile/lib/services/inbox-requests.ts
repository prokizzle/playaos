import { api } from '@/lib/api';
import type { Notification } from '@/types/notifications';

export interface InboxReceiptContext {
  profileId: string;
  backend: 'legacy' | 'playaos';
  writeVersion: 1;
}
interface ApiInboxMessage extends Omit<Notification, 'sentAt'> {
  sentAt: string | null;
}
export interface InboxPage {
  notifications: Notification[];
  total: number;
  unreadCount: number;
  receiptContext: InboxReceiptContext;
}

export async function fetchInbox(): Promise<InboxPage> {
  const page = await api.get<
    Omit<InboxPage, 'notifications'> & { notifications: ApiInboxMessage[] }
  >('/api/member/inbox?limit=100&offset=0');
  return {
    ...page,
    notifications: page.notifications.map((row) => ({
      id: row.id,
      category: row.category,
      title: row.title,
      body: row.body,
      data: typeof row.data?.link === 'string' ? { link: row.data.link } : null,
      sentAt: row.sentAt ?? row.createdAt,
      createdAt: row.createdAt,
      readAt: row.readAt,
    })),
  };
}

export async function acknowledgeInbox(ids: string[], context: InboxReceiptContext | undefined) {
  if (ids.length === 0) return;
  if (
    !context?.profileId ||
    context.writeVersion !== 1 ||
    (context.backend !== 'legacy' && context.backend !== 'playaos')
  )
    throw new Error('Refresh your inbox before marking messages read.');
  await api.put('/api/member/inbox', {
    notificationIds: ids,
    expectedProfileId: context.profileId,
    expectedBackend: context.backend,
  });
}
