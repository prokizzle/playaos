/** Audience values for broadcast push notifications */
export const PUSH_AUDIENCES = [
  { value: "all", label: "All Users", description: "All users with push notifications enabled" },
  { value: "member", label: "Members", description: "Active members only" },
  { value: "admin", label: "Admins", description: "Admin users only" },
] as const;

export type PushAudience = (typeof PUSH_AUDIENCES)[number]["value"];
