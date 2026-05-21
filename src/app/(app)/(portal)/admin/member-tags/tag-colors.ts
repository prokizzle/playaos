import { z } from "zod/v4";

export const TAG_COLORS = ["neutral", "primary", "secondary", "accent", "info", "success", "warning", "error"] as const;

export type TagColor = (typeof TAG_COLORS)[number];

export const tagColorSchema = z.enum(TAG_COLORS);
