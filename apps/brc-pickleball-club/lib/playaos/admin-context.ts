import "server-only";

import type { getSession } from "./session";

/** getSession verifies current API-resolved membership and the administrator role. */
export type BrcAdminContext = NonNullable<Awaited<ReturnType<typeof getSession>>>;

export {
  readMemberCamp as readAdminCamp,
  readMemberCampYear as readAdminCampYear,
} from "./member-context";
