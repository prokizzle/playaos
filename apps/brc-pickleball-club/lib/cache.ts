import "server-only";

import { revalidatePath } from "next/cache";

export const invalidate = {
  adminSettings() {
    revalidatePath("/admin/settings");
  },
  adminScheduling() {
    revalidatePath("/admin/scheduling");
  },
  adminGivebutter() {
    revalidatePath("/admin/givebutter");
  },
};
