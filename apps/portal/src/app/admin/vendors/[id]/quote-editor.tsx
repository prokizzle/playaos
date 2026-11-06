"use client";

import { useState } from "react";

import { Button, Card } from "@playaos/ui-kit";
import { Pencil } from "lucide-react";

interface VendorQuote {
  id?: string;
  quote_amount: number | null;
  prior_year_amount: number | null;
  deadline: string | null;
  estimate_received: boolean;
  email_sent_at: string | null;
  notes: string | null;
}

interface QuoteEditorProps {
  vendorId: string;
  year: number;
  /** The rendered event scope token (ADR-132); the action re-authorizes it. */
  scope: string;
  quote: VendorQuote | null;
  upsertAction: (formData: FormData) => Promise<void>;
}

export function QuoteEditor({ vendorId, year, scope, quote, upsertAction }: QuoteEditorProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [isPending, setIsPending] = useState(false);

  async function handleSubmit(formData: FormData) {
    setIsPending(true);
    try {
      await upsertAction(formData);
      setIsEditing(false);
    } finally {
      setIsPending(false);
    }
  }

  if (isEditing) {
    return (
      <Card title={`Quote for ${year}`}>
        <form action={handleSubmit} className="space-y-4">
          <input type="hidden" name="vendorId" value={vendorId} />
          <input type="hidden" name="scope" value={scope} />

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="quote-amount">
                Quote Amount
              </label>
              <input
                id="quote-amount"
                type="number"
                name="quoteAmount"
                step="0.01"
                min="0"
                defaultValue={quote?.quote_amount ?? ""}
                placeholder="0.00"
                className="input input-bordered w-full bg-base-200"
              />
            </fieldset>

            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="prior-year-amount">
                Prior Year Amount
              </label>
              <input
                id="prior-year-amount"
                type="number"
                name="priorYearAmount"
                step="0.01"
                min="0"
                defaultValue={quote?.prior_year_amount ?? ""}
                placeholder="0.00"
                className="input input-bordered w-full bg-base-200"
              />
            </fieldset>

            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="quote-deadline">
                Deadline
              </label>
              <input
                id="quote-deadline"
                type="date"
                name="deadline"
                defaultValue={quote?.deadline ?? ""}
                className="input input-bordered w-full bg-base-200"
              />
            </fieldset>

            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="email-sent-at">
                Email Sent
              </label>
              <input
                id="email-sent-at"
                type="date"
                name="emailSentAt"
                defaultValue={quote?.email_sent_at?.split("T")[0] ?? ""}
                className="input input-bordered w-full bg-base-200"
              />
            </fieldset>
          </div>

          <fieldset className="fieldset">
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                name="estimateReceived"
                defaultChecked={quote?.estimate_received ?? false}
                className="checkbox checkbox-sm"
              />
              <span className="text-sm">Estimate received</span>
            </label>
          </fieldset>

          <fieldset className="fieldset">
            <label className="fieldset-legend" htmlFor="quote-notes">
              Notes
            </label>
            <textarea
              id="quote-notes"
              name="notes"
              defaultValue={quote?.notes ?? ""}
              className="textarea textarea-bordered w-full bg-base-200"
              rows={2}
            />
          </fieldset>

          <div className="flex gap-2">
            <Button variant="primary" size="sm" type="submit" loading={isPending}>
              {isPending ? "Saving..." : "Save Quote"}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setIsEditing(false)}>
              Cancel
            </Button>
          </div>
        </form>
      </Card>
    );
  }

  // Display mode
  return (
    <Card
      title={`Quote for ${year}`}
      actions={
        <Button variant="ghost" size="sm" onClick={() => setIsEditing(true)}>
          <Pencil className="h-4 w-4" />
          {quote ? "Edit" : "Add Quote"}
        </Button>
      }
    >
      {quote ? (
        <div className="mt-4 grid grid-cols-2 gap-4 md:grid-cols-3">
          <div>
            <div className="text-base-content/60 text-xs">Quote Amount</div>
            <div className="font-mono font-semibold">
              {quote.quote_amount != null ? `$${quote.quote_amount.toLocaleString()}` : "-"}
            </div>
          </div>
          <div>
            <div className="text-base-content/60 text-xs">Prior Year</div>
            <div className="font-mono">
              {quote.prior_year_amount != null ? `$${quote.prior_year_amount.toLocaleString()}` : "-"}
            </div>
          </div>
          <div>
            <div className="text-base-content/60 text-xs">Deadline</div>
            <div>{quote.deadline ?? "-"}</div>
          </div>
          <div>
            <div className="text-base-content/60 text-xs">Estimate Received</div>
            <div>{quote.estimate_received ? "Yes" : "No"}</div>
          </div>
          <div>
            <div className="text-base-content/60 text-xs">Email Sent</div>
            <div>{quote.email_sent_at?.split("T")[0] ?? "-"}</div>
          </div>
          {quote.notes && (
            <div className="col-span-full">
              <div className="text-base-content/60 text-xs">Notes</div>
              <div className="text-sm italic">{quote.notes}</div>
            </div>
          )}
        </div>
      ) : (
        <p className="mt-2 text-base-content/60 text-sm">No quote recorded for this year.</p>
      )}
    </Card>
  );
}
