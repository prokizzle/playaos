import { ForbiddenError } from "@/lib/errors/errors";

import { requirePlayaosMember } from "./request";
export async function requirePlayaosFinance() {
  const { domains, member } = await requirePlayaosMember();
  if (
    member.role !== "super_admin" &&
    !member.isDeveloper &&
    !member.adminRoles.includes("super_admin") &&
    !member.adminRoles.includes("finance")
  )
    throw new ForbiddenError("Finance role required");
  return domains;
}
