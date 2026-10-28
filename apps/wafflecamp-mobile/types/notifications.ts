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
