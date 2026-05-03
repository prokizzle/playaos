"use client";

import { useMemo } from "react";

import type { DuesStatus } from "@playaos/api-client";

import { cn } from "../cn";
import { useAppearance } from "../hooks/useAppearance";
import { useDuesStatus } from "../hooks/useDuesStatus";

export interface DuesStatusBadgeProps {
  /** Camp member id whose dues to display. */
  memberId: string;
  /** Render-time className applied to the outer pill (after defaults + appearance slot). */
  className?: string;
}

type Variant = "loading" | "paid" | "partial" | "unpaid" | "no-dues" | "error";

const VARIANT_CLASSES: Record<Variant, string> = {
  loading: "bg-gray-100 text-gray-400 animate-pulse",
  paid: "bg-green-100 text-green-800",
  partial: "bg-yellow-100 text-yellow-800",
  unpaid: "bg-red-100 text-red-800",
  "no-dues": "bg-gray-100 text-gray-700",
  error: "bg-gray-100 text-gray-400",
};

const ROOT_DEFAULTS = "inline-flex items-center gap-1 rounded-full px-3 py-1 text-sm font-medium";

const VARIANT_LABEL: Record<Variant, string> = {
  loading: "…",
  paid: "Paid",
  partial: "Partial",
  unpaid: "Unpaid",
  "no-dues": "No dues",
  error: "—",
};

function formatAmount(value: string | null | undefined): string {
  if (!value) return "$0";
  // The dues API returns string-encoded decimals (PG numeric → Drizzle string).
  // Format defensively so a malformed value renders the raw string instead
  // of crashing — lets the consumer see the bad data and report it.
  const n = Number(value);
  if (!Number.isFinite(n)) return value;
  // Currency display convention: whole amounts render without a decimal
  // (`$100`), fractional amounts pad to 2 digits (`$100.50`, never
  // `$100.5`). Required digits track whether the value is whole.
  const isWhole = Number.isInteger(n);
  return n.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: isWhole ? 0 : 2,
    maximumFractionDigits: 2,
  });
}

function pickLatest(rows: DuesStatus[] | undefined): DuesStatus | null {
  if (!rows || rows.length === 0) return null;
  // Single-pass max — avoids the O(n log n) sort + array copy. `year: null`
  // sorts last via the -Infinity sentinel.
  let best: DuesStatus = rows[0] as DuesStatus;
  let bestYear = best.year ?? Number.NEGATIVE_INFINITY;
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i] as DuesStatus;
    const year = row.year ?? Number.NEGATIVE_INFINITY;
    if (year > bestYear) {
      best = row;
      bestYear = year;
    }
  }
  return best;
}

function deriveVariant(latest: DuesStatus | null): { variant: Variant; amount: string | null } {
  if (!latest) return { variant: "no-dues", amount: null };
  const owed = Number(latest.amountOwed ?? 0);
  const paid = Number(latest.amountPaid ?? 0);
  const balance = Number(latest.balance ?? Math.max(owed - paid, 0));

  if (owed <= 0) return { variant: "no-dues", amount: null };
  if (balance <= 0) return { variant: "paid", amount: formatAmount(latest.amountPaid) };
  if (paid > 0) {
    return { variant: "partial", amount: `${formatAmount(latest.amountPaid)} / ${formatAmount(latest.amountOwed)}` };
  }
  return { variant: "unpaid", amount: `${formatAmount(latest.amountOwed)} owed` };
}

/**
 * Read-only pill badge that shows a member's current dues status.
 *
 * The smallest end-to-end consumer of the SDK — exercises Provider →
 * `useDuesStatus` → drop-in composition + `useAppearance()` slot
 * styling. No payment UX (see `<GivebutterPaymentWidget>` and
 * `<CrowdedPaymentWidget>` for that).
 *
 * Renders six visually-distinct states. `useDuesStatus` stays in `idle`
 * when the consumer passes a falsy `memberId` (e.g. while a parent is
 * still loading the id) — to avoid a stuck-loading badge in that case,
 * idle is mapped to `no-dues` so the badge renders as a stable neutral
 * pill until a real id arrives.
 *
 * | State | Trigger | Label |
 * |---|---|---|
 * | `loading` | mount-fetch in flight | `…` (animated) |
 * | `paid` | balance ≤ 0 with amount owed | `Paid · $N` |
 * | `partial` | some amount paid, balance > 0 | `$paid / $owed` |
 * | `unpaid` | nothing paid, amount owed | `$owed owed` |
 * | `no-dues` | empty list, `amountOwed: 0`, or no memberId yet | `No dues` |
 * | `error` | fetch failed | `—` (muted) |
 *
 * ## Appearance slots
 *
 * `useAppearance().elements` overrides merge AFTER the default classes
 * via `cn()`, so consumer overrides win on Tailwind conflicts when
 * they post-process with `tailwind-merge`. Available slots:
 *
 * | Slot key | Applied to |
 * |---|---|
 * | `duesStatusBadge.root` | Outer `<span>` (the pill itself) |
 * | `duesStatusBadge.label` | The variant label (`Paid`, `Partial`, etc.) |
 * | `duesStatusBadge.amount` | The amount text (when present) |
 *
 * Throws if used outside `<PlayaOSProvider>`.
 */
export function DuesStatusBadge({ memberId, className }: DuesStatusBadgeProps) {
  const dues = useDuesStatus(memberId);
  const { elements } = useAppearance();

  // Compute variant + amount once per render. Memoized so React Compiler
  // (and re-renders on unrelated parent state) don't re-sort the data.
  const { variant, amount } = useMemo<{ variant: Variant; amount: string | null }>(() => {
    // Empty memberId stays "idle" upstream — render as "no-dues" instead of
    // a stuck loading pill so the consumer's UI doesn't flicker while
    // waiting for the real id to arrive.
    if (dues.status === "idle") return { variant: "no-dues", amount: null };
    if (dues.status === "loading") return { variant: "loading", amount: null };
    if (dues.status === "error") return { variant: "error", amount: null };
    return deriveVariant(pickLatest(dues.data));
  }, [dues.status, dues.data]);

  return (
    <span
      className={cn(ROOT_DEFAULTS, VARIANT_CLASSES[variant], elements["duesStatusBadge.root"], className)}
      data-variant={variant}
    >
      <span className={cn(elements["duesStatusBadge.label"])}>{VARIANT_LABEL[variant]}</span>
      {amount !== null && <span className={cn(elements["duesStatusBadge.amount"])}>{amount}</span>}
    </span>
  );
}
