import type { dbAdmin as DbType } from "@playa-os/db/client";

export interface RefundDeps {
  db: typeof DbType;
}

export interface RefundResult {
  success: boolean;
  paymentId?: string;
  error?: string;
}
