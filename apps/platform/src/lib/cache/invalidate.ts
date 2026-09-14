import { revalidatePath } from "next/cache";

export const invalidate = {
  platformSession() {
    revalidatePath("/", "layout");
  },
  moderationQueue() {
    revalidatePath("/moderation");
  },
  givebutterIntegrations(orgId: string) {
    revalidatePath(`/orgs/${orgId}/integrations`);
  },
  orgSettings(orgId: string) {
    revalidatePath(`/orgs/${orgId}/settings`);
  },
};
