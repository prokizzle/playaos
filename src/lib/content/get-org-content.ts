import { unstable_cache } from "next/cache";

import { and, eq } from "drizzle-orm";

import { db } from "@/lib/drizzle";
import { orgContent } from "@/lib/drizzle/schema/schema";

export const getOrgContent = unstable_cache(
  async (orgId: string, key: string) => {
    return db.query.orgContent.findFirst({
      where: and(eq(orgContent.orgId, orgId), eq(orgContent.key, key)),
    });
  },
  ["org-content"],
  { revalidate: 60 },
);
