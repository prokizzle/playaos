import type { ReactNode } from "react";

import type { MemberProfileDetails, MemberSelfProfilePatch } from "@playaos/api-client";
export type ProfileEditorSection =
  | "basic"
  | "attendance"
  | "travel"
  | "shipping"
  | "bike"
  | "dietary"
  | "preferences"
  | "social";
export interface ProfileEventDateRange {
  rangeStart: string;
  rangeEnd: string;
  burnWeekStart: string;
  burnWeekEnd: string;
}
export interface ProfileReferrer {
  id: string;
  name: string | null;
}
export interface ProfileEditorOptions {
  dietary?: ReadonlyArray<{ id: string; label: string }>;
  teams?: ReadonlyArray<{ id: string; label: string; description?: string }>;
  shirtSizes?: readonly string[];
  attendanceYears?: readonly number[];
  containerAvailable?: boolean;
}
export interface MemberProfileEditorProps {
  initialProfile: MemberProfileDetails;
  saveProfile: (patch: MemberSelfProfilePatch) => Promise<void>;
  loadProfile: () => Promise<MemberProfileDetails>;
  year: number;
  campName?: string;
  sections?: Partial<Record<ProfileEditorSection, boolean>>;
  eventDates?: ProfileEventDateRange | null;
  options?: ProfileEditorOptions;
  referrers?: { initial: ProfileReferrer | null; search: (query: string) => Promise<ProfileReferrer[]> };
  renderDirectoryPreview?: (context: { draft: MemberSelfProfilePatch; profile: MemberProfileDetails }) => ReactNode;
  labels?: Record<string, string>;
  className?: string;
  onRefresh?: () => void;
  onError?: (error: unknown) => void;
}
