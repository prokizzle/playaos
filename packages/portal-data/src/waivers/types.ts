import { z } from "zod";

export const waiverSectionSchema = z.object({
  id: z.string().min(1),
  heading: z.string().min(1),
  body: z.string().min(1),
  format: z.enum(["html", "text"]).optional(),
  required: z.boolean().default(true),
});

export const waiverContentSchema = z.object({
  title: z.string().min(1),
  sections: z.array(waiverSectionSchema).min(1, "Waiver must have at least one section"),
  effectiveDate: z.string().optional(),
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
