import type { MemberPreferences } from "@playaos/api-client";

import type { Result } from "@/lib/errors/result";

import { loadMemberPreferences } from "./preferences-actions";

/** Convert serializable action errors into local rejections without exposing app Result in shared props. */
export function unwrapPreferencesResult<T>(result: Result<T>): T {
  if (!result.success) throw new Error(result.error);
  return result.data;
}
export async function reloadMemberPreferences(): Promise<MemberPreferences> {
  return unwrapPreferencesResult(await loadMemberPreferences());
}
