import { cache } from "react";

import { getPlayaos } from "./client";
import type { CurrentMember } from "./domains/session";
import { getMemberToken } from "./token";

/**
 * The acting member for the current request, resolved once and memoized
 * per request with React `cache`. Nested layouts (e.g. the admin layout under
 * the portal layout) can each call this without repeating the auth check and
 * the `/members/me` round trip.
 */
export const getCurrentMember = cache(async (): Promise<CurrentMember | null> => {
  const memberToken = await getMemberToken();
  return memberToken ? getPlayaos(memberToken).session.getCurrentMember() : null;
});
