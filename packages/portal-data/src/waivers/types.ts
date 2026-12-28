import { documentSchema, sectionSchema } from "@prokizzle/signable";
import { z } from "zod";

// The section and document shapes come from @prokizzle/signable (ADR-140); PlayaOS adds orgFields.
export const waiverSectionSchema = sectionSchema;

export const waiverContentSchema = documentSchema.extend({
  orgFields: z
    .object({
      campName: z.string().optional(),
      eventYear: z.number().optional(),
    })
    .optional(),
});

export type WaiverSection = z.infer<typeof waiverSectionSchema>;
export type WaiverContent = z.infer<typeof waiverContentSchema>;

export function parseWaiverContent(data: unknown): ReturnType<typeof waiverContentSchema.safeParse> {
  return waiverContentSchema.safeParse(data);
}

export type DocumentSource = "uploaded" | "generated";
export type SignatureType = "checkbox" | "drawn" | "typed";

export const WAIVER_CATEGORIES = [
  "liability",
  "photo_release",
  "code_of_conduct",
  "medical_consent",
  "vehicle_responsibility",
  "culture_contract",
] as const;
export type WaiverCategory = (typeof WAIVER_CATEGORIES)[number];
