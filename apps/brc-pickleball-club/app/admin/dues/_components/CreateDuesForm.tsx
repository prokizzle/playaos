"use client";

import { useState } from "react";
import { useAdminRecordAction } from "@playaos/ui";
import { recordManualPayment, reloadDuesRecords } from "../actions";

import type { AdminPaymentsPage } from "@playaos/api-client";
import type { EnrichedMember } from "@/lib/playaos/members";

export function CreateDuesForm({
  members,
  subjectKey,
  onCanonicalRead,
}: {
  subjectKey: string;
  onCanonicalRead?: (members: EnrichedMember[], payers: AdminPaymentsPage["membersForPayment"]) => void;
  members: { id: string; name: string | null; email: string }[];
}) {
  const [currentMembers, setCurrentMembers] = useState(members);
  const control = useAdminRecordAction({
    ownerKey: subjectKey,
    reload: async () => {
      const result = await reloadDuesRecords(subjectKey);
      if (!result.ok) throw new Error(result.reason);
      setCurrentMembers(result.payers);
      onCanonicalRead?.(result.members, result.payers);
    },
  });
  const pending = control.busy || control.needsReload;

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (pending) return;
        const data = new FormData(event.currentTarget);
        data.set("expectedScope", subjectKey);
        void control.execute(async () => {
          const result = await recordManualPayment({ ok: false, reason: "" }, data);
          return result.ok ? { ok: true } : { ok: false, error: result.reason };
        });
      }}
      className="mt-3 flex flex-wrap items-end gap-2"
    >
      <select name="payerId" disabled={pending} required className="select select-bordered select-xs w-48">
        <option value="">Select payer…</option>
        {currentMembers.map((m) => {
          const label = m.name ?? m.email;
          return (
            <option key={m.id} value={m.id}>
              {label} ({m.email})
            </option>
          );
        })}
      </select>
      <input
        type="number"
        name="amount"
        disabled={pending}
        required
        placeholder="Amount"
        min={1}
        step="0.01"
        className="input input-bordered input-xs w-24"
      />
      <select disabled={pending} name="paymentMethod" className="select select-bordered select-xs w-28">
        <option value="cash">Cash</option>
        <option value="check">Check</option>
        <option value="bank_transfer">Bank transfer</option>
        <option value="other">Other</option>
      </select>
      <button type="submit" disabled={pending} className="btn btn-primary btn-xs">
        {pending ? "…" : "Record manual payment"}
      </button>
      {control.saved && !control.needsReload && (
        <span role="status" className="text-success text-xs">
          Manual payment recorded and reloaded.
        </span>
      )}
      {control.error && (
        <span role="alert" className="text-error text-xs">
          {control.error}
        </span>
      )}
      {control.needsReload && (
        <button
          type="button"
          disabled={control.busy}
          onClick={() => {
            void control.retryRead();
          }}
          className="btn btn-outline btn-xs"
        >
          Retry loading dues
        </button>
      )}
    </form>
  );
}
