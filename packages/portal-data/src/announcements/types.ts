export interface AnnouncementRecipient {
  id: string;
  name: string | null;
  email: string;
  firstName: string;
}

export interface AnnouncementFilters {
  role?: string;
  status?: string;
  shiftTypeId?: string;
}

export interface SendAnnouncementInput {
  subject: string;
  body: string;
  filters?: AnnouncementFilters;
  dryRun?: boolean;
}

export interface SendAnnouncementResult {
  sent: number;
  recipients: { name: string | null; email: string }[];
}
