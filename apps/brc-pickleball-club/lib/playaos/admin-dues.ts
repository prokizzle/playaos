import "server-only";
import type { BrcAdminContext } from "./admin-context";
import { listMembers } from "./members";

export async function readAdminDuesSnapshot(ctx: BrcAdminContext, year: number) {
  const [members, paymentPage] = await Promise.all([
    listMembers(ctx, { year }),
    ctx.client.payments.adminPage({ year }),
  ]);
  if (paymentPage.year !== year) throw new Error("Payment information does not match the configured camp year.");
  return { members, payers: paymentPage.membersForPayment };
}
