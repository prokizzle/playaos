export const TICKET_STATUSES = ["have_ticket", "need_ticket", "step_enrolled", "low_income_approved"] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];
