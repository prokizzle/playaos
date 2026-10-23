import { z } from "zod";

import { apiError } from "@/lib/api/auth";

export const packingWriteContextSchema = z
  .object({
    profileId: z.string().min(1),
    backend: z.enum(["legacy", "playaos"]),
    year: z.number().int().min(1900).max(9999),
    writeVersion: z.literal(1),
  })
  .strict();

export type PackingWriteContext = z.infer<typeof packingWriteContextSchema>;

export function packingWriteContext(
  profileId: string,
  backend: "legacy" | "playaos",
  year: number,
): PackingWriteContext {
  return { profileId, backend, year, writeVersion: 1 };
}

export function rejectPackingContext(context: PackingWriteContext | undefined, expected: PackingWriteContext) {
  if (!context) return null; // Older clients remain supported without rewriting their saved payloads.
  if (
    context.profileId !== expected.profileId ||
    context.backend !== expected.backend ||
    context.year !== expected.year
  ) {
    return apiError("Packing context changed. Your saved edit has not been applied.", 409);
  }
  return null;
}
