import { z } from "zod/v4";

export const TICKET_STATUSES = ["have_ticket", "need_ticket", "step_enrolled", "low_income_approved"] as const;

export type TicketStatus = (typeof TICKET_STATUSES)[number];

export const ticketStatusLabels: Record<TicketStatus, string> = {
  have_ticket: "Have Ticket",
  need_ticket: "Need Ticket",
  step_enrolled: "STEP Enrolled",
  low_income_approved: "Low Income Approved",
};

export const ticketStatusColors: Record<TicketStatus, string> = {
  have_ticket: "badge-success",
  need_ticket: "badge-error",
  step_enrolled: "badge-warning",
  low_income_approved: "badge-info",
};

export function ticketBadgeClass(status: string | null): string {
  return status ? (ticketStatusColors[status as TicketStatus] ?? "badge-ghost") : "badge-ghost";
}

export function ticketLabel(status: string | null): string {
  return status ? (ticketStatusLabels[status as TicketStatus] ?? status) : "Not Set";
}

// Zod schemas for server-side validation
export const ticketStatusSchema = z.enum(TICKET_STATUSES);
