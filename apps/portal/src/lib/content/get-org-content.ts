import { unstable_cache } from "next/cache";

import { dbAdmin } from "@playa-os/db/client";
import { orgContent } from "@playa-os/db/schema";
import { and, eq } from "drizzle-orm";

export const getOrgContent = unstable_cache(
  async (orgId: string, key: string) => {
    return dbAdmin.query.orgContent.findFirst({
      where: and(eq(orgContent.orgId, orgId), eq(orgContent.key, key)),
    });
  },
  ["org-content"],
  { revalidate: 60 },
);
