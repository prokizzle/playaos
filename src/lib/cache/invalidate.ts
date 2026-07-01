import { revalidatePath } from "next/cache";

export const invalidate = {
  dashboard() {
    revalidatePath("/dashboard", "layout");
  },
  dashboardSettings() {
    revalidatePath("/dashboard/settings");
  },
  dashboardPacking() {
    revalidatePath("/dashboard/packing");
    revalidatePath("/dashboard/packing/organizer");
  },
  dashboardDeveloper() {
    revalidatePath("/dashboard/developer");
  },
  dashboardMarketplace() {
    revalidatePath("/dashboard/marketplace");
  },
};
