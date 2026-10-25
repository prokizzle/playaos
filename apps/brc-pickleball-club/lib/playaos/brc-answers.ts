import { z } from "zod";

export interface BrcAnswers {
  schemaVersion: 1;
  name: string;
  playaName: string;
  email: string;
  phone: string;
  city: string;
  burnYears: string;
  pickleballLevel: string;
  housing: string;
  bikeInterest: boolean;
  /** Absent on historical V1 answers; never infer consent from that absence. */
  principlesConsent?: boolean;
  contribution: string;
  notes: string;
}

/** Validate source fidelity without trimming, filling missing answers, or asserting consent. */
export const brcAnswersSchema: z.ZodType<BrcAnswers> = z
  .object({
    schemaVersion: z.literal(1),
    name: z.string(),
    playaName: z.string(),
    email: z.string(),
    phone: z.string(),
    city: z.string(),
    burnYears: z.string(),
    pickleballLevel: z.string(),
    housing: z.string(),
    bikeInterest: z.boolean(),
    principlesConsent: z.boolean().optional(),
    contribution: z.string(),
    notes: z.string(),
  })
  .strict();

export function parseBrcBikeInterest(value: string): boolean | null {
  const normalized = value.trim().toLowerCase();
  if (["yes", "true", "y", "1"].includes(normalized)) return true;
  if (["no", "false", "n", "0"].includes(normalized)) return false;
  return null;
}
