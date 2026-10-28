import type { PaymentStatus } from '@/types/supabase';

export interface PaymentSummary {
  paymentStatus?: PaymentStatus;
  amountOwed?: number;
  amountPaid?: number;
  remaining?: number;
}

export interface PaymentHistoryItem {
  id: string;
  amount: number;
  method?: string;
  status?: PaymentStatus;
  transactionId?: string;
  paymentDate?: string;
  createdAt?: string;
}

export interface PaymentsResponse {
  status?: PaymentSummary;
  history: PaymentHistoryItem[];
  paymentUrl?: string;
}
