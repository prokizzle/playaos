import { z } from "zod/v4";

import { COMMON_STATUS_COLORS, createStatusColor } from "@/lib/status-badge";

export const TICKET_STATUSES = ["have_ticket", "need_ticket", "step_enrolled", "low_income_approved"] as const;

export type TicketStatus = (typeof TICKET_STATUSES)[number];

export const ticketStatusLabels: Record<TicketStatus, string> = {
  have_ticket: "Have Ticket",
  need_ticket: "Need Ticket",
  step_enrolled: "STEP Enrolled",
  low_income_approved: "Low Income Approved",
};

export const ticketStatusColors: Record<TicketStatus, string> = {
  have_ticket: COMMON_STATUS_COLORS.success,
  need_ticket: "badge-error",
  step_enrolled: "badge-warning",
  low_income_approved: COMMON_STATUS_COLORS.info,
};

const resolveTicketColor = createStatusColor(ticketStatusColors);

export function ticketBadgeClass(status: string | null): string {
  return resolveTicketColor(status);
}

export function ticketLabel(status: string | null): string {
  return status ? (ticketStatusLabels[status as TicketStatus] ?? status) : "Not Set";
}

// Zod schemas for server-side validation
export const ticketStatusSchema = z.enum(TICKET_STATUSES);
