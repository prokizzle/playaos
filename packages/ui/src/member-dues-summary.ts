import type { ReactNode } from "react";

export type MemberDuesPaymentStatus = "paid" | "partial" | "unpaid" | "pending" | "unknown";

export interface MemberDuesSummaryData {
  year: number | null;
  items: {
    id: string;
    label: string;
    status: MemberDuesPaymentStatus;
    amountOwed?: number | null;
    amountPaid?: number | null;
    balance?: number | null;
    href?: string;
    actionLabel?: string;
    actionVariant?: "primary" | "secondary";
  }[];
  totalPaid: number | null;
  history: {
    id: string;
    amount: number;
    paymentMethod: string | null;
    paymentStatus: string | null;
    paymentDate: string | null;
  }[];
}

/** Display inputs are authoritative host projections; missing financial data is never zero. */
export interface MemberDuesSummaryProps {
  data: MemberDuesSummaryData | null;
  title?: string;
  currency?: string;
  unavailableMessage?: string;
  emptyMessage?: string;
  footer?: ReactNode;
  className?: string;
  formatDate?: (date: string) => string;
}
