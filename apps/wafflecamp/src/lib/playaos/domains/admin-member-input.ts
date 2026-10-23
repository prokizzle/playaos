import { z } from "zod";

import { PROFILE_STATUSES } from "@/lib/contracts/profile-status";
export const adminMemberRoleInput = z.enum(["applicant", "member", "admin", "super_admin"]);
export const adminMemberStatusInput = z.enum([...PROFILE_STATUSES, "approved"]);
