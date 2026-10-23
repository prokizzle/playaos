import type { Database } from "@/types/database";

type DuesType = Database["public"]["Enums"]["dues_type"];
type LineItemCategory = "base_dues" | "rv_dues" | "donation" | "other";

export const categorizeGivebutterLineItem = (title: string): LineItemCategory => {
  const text = title.toLowerCase();
  if (text.includes("base") && text.includes("dues")) return "base_dues";
  if (text.includes("rv") || text.includes("amp") || text.includes("trailer")) return "rv_dues";
  if (text.includes("donat") || text.includes("gift")) return "donation";
  return "other";
};

export const determineGivebutterDuesType = (title: string): DuesType => {
  const text = title.toLowerCase();
  if (text.includes("patron")) return "patron_dues";
  if (text.includes("supporter")) return "supporter_dues";
  if (text.includes("standard")) return "standard_dues";
  if (text.includes("base") && text.includes("dues")) return "base_dues";
  if (text.includes("50") && (text.includes("amp") || text.includes("rv"))) return "rv_50amp";
  if (text.includes("30") && (text.includes("amp") || text.includes("rv"))) return "rv_30amp";
  // Existing behavior defaults ambiguous RV/trailer titles to 30amp.
  if (text.includes("rv") || text.includes("trailer")) return "rv_30amp";
  if (text.includes("donat") || text.includes("gift")) return "donation";
  return "other";
};
