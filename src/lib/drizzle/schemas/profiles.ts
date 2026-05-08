import { createInsertSchema, createSelectSchema } from "drizzle-zod";

import { profiles } from "@/lib/drizzle/schema/schema";

export const insertProfileSchema = createInsertSchema(profiles);
export const selectProfileSchema = createSelectSchema(profiles);
