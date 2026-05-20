import { createInsertSchema, createSelectSchema } from "drizzle-zod";

import { organizations } from "../schema/schema";

export const insertOrgSchema = createInsertSchema(organizations);
export const selectOrgSchema = createSelectSchema(organizations);
