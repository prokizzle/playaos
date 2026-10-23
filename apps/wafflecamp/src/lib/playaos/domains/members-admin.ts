import type { PlayaOSClient } from "@playaos/api-client";

import type { PlayaosBackend } from "../flag";
import { fromApiSelfProfile } from "./self-profile";

type MemberClient = PlayaOSClient["members"];
export interface AdminMemberOperations {
  adminExport(year: number): ReturnType<MemberClient["adminExport"]>;
  adminOperation(input: Parameters<MemberClient["adminOperation"]>[0]): ReturnType<MemberClient["adminOperation"]>;
  adminImportOperation(
    input: Parameters<MemberClient["adminImportOperation"]>[0],
  ): ReturnType<MemberClient["adminImportOperation"]>;
  adminDetail(id: string, year: number): Promise<ReturnType<typeof fromApiSelfProfile>>;
  adminHistory(id: string): ReturnType<MemberClient["adminHistory"]>;
}

/** Legacy admin actions retain their existing authorization and audit writes at their call sites. */
export function buildAdminMemberOperations(
  getClient: () => PlayaOSClient,
  backend: PlayaosBackend,
): AdminMemberOperations {
  const client = () => {
    if (backend !== "playaos") throw new Error("Admin member REST operation requires the PlayaOS backend");
    return getClient().members;
  };
  return {
    adminExport: (year) => client().adminExport({ year }),
    adminOperation: (input) => client().adminOperation(input),
    adminImportOperation: (input) => client().adminImportOperation(input),
    adminDetail: async (id, year) => fromApiSelfProfile(await client().adminDetail(id, { year })),
    adminHistory: (id) => client().adminHistory(id),
  };
}
