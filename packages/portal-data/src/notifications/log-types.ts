export type NotificationLogEntry = {
  id: string;
  category: string;
  title: string;
  body: string;
  data: Record<string, unknown>;
  status: string | null;
  error: string | null;
  sent_at: string | null;
  created_at: string;
};
