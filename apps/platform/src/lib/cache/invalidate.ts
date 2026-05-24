import { revalidatePath } from "next/cache";

export const invalidate = {
  platformSession() {
    revalidatePath("/", "layout");
  },
};
