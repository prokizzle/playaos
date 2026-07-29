export const CHECKIN_TYPES = ["placement", "donation", "lnt", "general"] as const;
export type CheckinType = (typeof CHECKIN_TYPES)[number];

export const CHECKIN_TYPE_LABELS: Record<CheckinType, string> = {
  placement: "Placement",
  donation: "Donation Drop-off",
  lnt: "LNT / MOOP Sweep",
  general: "General",
};

export interface PresenceMember {
  checkinId: string;
  userId: string;
  name: string;
  email: string | null;
  type: CheckinType | null;
  checkedInAt: string;
  notes: string | null;
}

export interface CheckinHistoryEntry {
  id: string;
  userId: string;
  name: string;
  email: string | null;
  type: CheckinType | null;
  checkedInAt: string;
  checkedOutAt: string | null;
  notes: string | null;
}
