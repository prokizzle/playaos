export interface CampMembershipDestination {
  orgId: string;
  name: string;
  slug: string;
}

export type DirectLoginDestination =
  | { type: "dashboard" }
  | { type: "platform" }
  | { type: "camp"; camp: CampMembershipDestination }
  | { type: "chooser"; camps: CampMembershipDestination[] };

export async function resolveDirectLoginDestination(_supabaseUserId: string): Promise<DirectLoginDestination> {
  return { type: "dashboard" };
}
