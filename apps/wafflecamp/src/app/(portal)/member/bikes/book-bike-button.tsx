"use client";

import { useId, useRef, useState } from "react";

import { CheckCircle2, Loader2 } from "lucide-react";

import type { BikeCatalogItem } from "@/lib/dustjunkie/bikes";
import { computeCheckoutTotals } from "@/lib/dustjunkie/pricing";
import type { CreateMyBikeReservationInput, DustjunkieReservationRequest } from "@/lib/dustjunkie/reservation";
import type { Result } from "@/lib/errors/result";

import { useWaiverContent } from "./waiver-content-context";

export interface BookBikeActions {
  createMyBikeReservation: (input: CreateMyBikeReservationInput) => Promise<Result<DustjunkieReservationRequest>>;
}

interface BookBikeButtonProps {
  item: BikeCatalogItem;
  /** The member's current profile name; missing parts are collected in the modal. */
  member: { firstName: string | null; lastName: string | null };
  actions: BookBikeActions;
  className?: string;
}

export function BookBikeButton({ item, member, actions, className = "btn btn-primary btn-xs" }: BookBikeButtonProps) {
  // Waiver content comes from a single provider (not a per-card prop) so the
  // ~7KB text isn't duplicated across every catalog card's payload.
  const { text: waiverText, checkboxes: waiverCheckboxes } = useWaiverContent();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const fieldId = useId();

  const needsName = !member.firstName?.trim() || !member.lastName?.trim();
  const [firstName, setFirstName] = useState(member.firstName?.trim() ?? "");
  const [lastName, setLastName] = useState(member.lastName?.trim() ?? "");
  const [phone, setPhone] = useState("");
  const [street, setStreet] = useState("");
  const [city, setCity] = useState("");
  const [billingState, setBillingState] = useState("");
  const [postalCode, setPostalCode] = useState("");
  const [country, setCountry] = useState("United States");
  // One checked-state per waiver checkbox; all must be true to submit.
  const [agreed, setAgreed] = useState<boolean[]>(() => waiverCheckboxes.map(() => false));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  // Members always request camp delivery.
  const totals = computeCheckoutTotals(item.price, item.bikeType, "camp_delivery");
  const isSoldOut = item.ready <= 0;
  const allAgreed = agreed.every(Boolean);
  const requiredFilled =
    firstName.trim().length > 0 &&
    lastName.trim().length > 0 &&
    phone.trim().length > 0 &&
    street.trim().length > 0 &&
    city.trim().length > 0 &&
    billingState.trim().length > 0 &&
    postalCode.trim().length > 0 &&
    country.trim().length > 0;
  const canSubmit = !isSoldOut && !pending && requiredFilled && allAgreed;

  const reset = () => {
    setError(null);
    setSubmitted(false);
    setAgreed(waiverCheckboxes.map(() => false));
    // Clear the entered contact/billing fields too, so reopening the modal never
    // carries stale data into a fresh request. Name stays (prefilled from profile).
    setPhone("");
    setStreet("");
    setCity("");
    setBillingState("");
    setPostalCode("");
    setCountry("United States");
  };

  const open = () => {
    if (isSoldOut) return;
    reset();
    dialogRef.current?.showModal();
  };

  const toggleAgree = (index: number) =>
    setAgreed((prev) => prev.map((checked, i) => (i === index ? !checked : checked)));

  const submit = async () => {
    if (!canSubmit) return;
    setPending(true);
    setError(null);
    try {
      const result = await actions.createMyBikeReservation({
        model: item.model,
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        phone: phone.trim(),
        billingStreet: street.trim(),
        billingCity: city.trim(),
        billingState: billingState.trim(),
        billingPostalCode: postalCode.trim(),
        billingCountry: country.trim(),
        // Reflect the actual acceptance state; the server also requires it to be
        // true, so this can't bypass waiver validation if client gating changes.
        agreementConfirmed: allAgreed,
      });
      if (result.success) {
        setSubmitted(true);
      } else {
        setError(result.error || "Couldn't submit your reservation request. Try again.");
      }
    } catch {
      // A thrown/rejected action (e.g. network failure) must not leave the modal
      // stuck in the pending state — surface an error and let the finally clear it.
      setError("Something went wrong submitting your request. Try again.");
    } finally {
      setPending(false);
    }
  };

  return (
    <>
      <button type="button" onClick={open} disabled={isSoldOut} className={className}>
        {isSoldOut ? "Sold out" : "Request this bike"}
      </button>

      <dialog
        ref={dialogRef}
        className="modal"
        aria-labelledby={`${fieldId}-title`}
        onCancel={(e) => {
          if (pending) e.preventDefault();
        }}
      >
        <div className="modal-box max-w-xl">
          <h3 id={`${fieldId}-title`} className="font-semibold text-lg">
            {submitted ? "Request submitted" : `Request the ${item.model}`}
          </h3>
          <p className="mt-1 text-base-content/60 text-sm">
            {submitted
              ? "DustJunkie will contact you to confirm availability and finalize your rental + refundable deposit."
              : "Submit a reservation request — DustJunkie confirms availability and sends payment afterward."}
          </p>

          {submitted ? (
            <div className="mt-4 flex items-start gap-3 rounded-box bg-success/10 p-4 text-sm">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-success" />
              <div className="space-y-1">
                <p className="font-medium">Your request for the {item.model} is in.</p>
                <p className="text-base-content/70">
                  Watch your email — DustJunkie reviews requests and reaches out to confirm and collect payment. Your
                  reservation will appear on this page once it's confirmed.
                </p>
              </div>
            </div>
          ) : (
            <div className="mt-4 space-y-4">
              {needsName && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <fieldset className="fieldset">
                    <label htmlFor={`${fieldId}-first`} className="fieldset-legend">
                      First name
                    </label>
                    <input
                      id={`${fieldId}-first`}
                      value={firstName}
                      onChange={(e) => setFirstName(e.target.value)}
                      className="input input-bordered input-sm w-full"
                      autoComplete="given-name"
                    />
                  </fieldset>
                  <fieldset className="fieldset">
                    <label htmlFor={`${fieldId}-last`} className="fieldset-legend">
                      Last name
                    </label>
                    <input
                      id={`${fieldId}-last`}
                      value={lastName}
                      onChange={(e) => setLastName(e.target.value)}
                      className="input input-bordered input-sm w-full"
                      autoComplete="family-name"
                    />
                  </fieldset>
                </div>
              )}

              <fieldset className="fieldset">
                <label htmlFor={`${fieldId}-phone`} className="fieldset-legend">
                  Phone
                </label>
                <input
                  id={`${fieldId}-phone`}
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="input input-bordered input-sm w-full"
                  autoComplete="tel"
                  placeholder="(555) 555-5555"
                />
              </fieldset>

              <fieldset className="fieldset">
                <label htmlFor={`${fieldId}-street`} className="fieldset-legend">
                  Billing address
                </label>
                <input
                  id={`${fieldId}-street`}
                  value={street}
                  onChange={(e) => setStreet(e.target.value)}
                  className="input input-bordered input-sm w-full"
                  autoComplete="address-line1"
                  placeholder="Street address"
                />
                <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    aria-label="Billing city"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="input input-bordered input-sm w-full"
                    autoComplete="address-level2"
                    placeholder="City"
                  />
                  <input
                    aria-label="Billing state / province"
                    value={billingState}
                    onChange={(e) => setBillingState(e.target.value)}
                    className="input input-bordered input-sm w-full"
                    autoComplete="address-level1"
                    placeholder="State / province"
                  />
                  <input
                    aria-label="Billing ZIP / postal code"
                    value={postalCode}
                    onChange={(e) => setPostalCode(e.target.value)}
                    className="input input-bordered input-sm w-full"
                    autoComplete="postal-code"
                    placeholder="ZIP / postal code"
                  />
                  <input
                    aria-label="Billing country"
                    value={country}
                    onChange={(e) => setCountry(e.target.value)}
                    className="input input-bordered input-sm w-full"
                    autoComplete="country-name"
                    placeholder="Country"
                  />
                </div>
              </fieldset>

              <div className="rounded-box bg-base-200/60 p-3 text-sm">
                <div className="flex justify-between">
                  <span className="text-base-content/70">Rental</span>
                  <span>${totals.bikePrice.toFixed(2)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-base-content/70">Refundable deposit</span>
                  <span>${totals.securityDeposit.toFixed(2)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-base-content/70">Camp delivery</span>
                  <span>${totals.transportFee.toFixed(2)}</span>
                </div>
                <div className="mt-1 flex justify-between border-base-300 border-t pt-1 font-semibold">
                  <span>Estimated total</span>
                  <span>${totals.total.toFixed(2)}</span>
                </div>
                <p className="mt-1 text-base-content/50 text-xs">
                  Estimate only — DustJunkie confirms the final amount when they review your request.
                </p>
              </div>

              <fieldset className="fieldset">
                <label htmlFor={`${fieldId}-waiver`} className="fieldset-legend">
                  Rental agreement &amp; liability waiver
                </label>
                <textarea
                  id={`${fieldId}-waiver`}
                  readOnly
                  value={waiverText}
                  className="textarea textarea-bordered h-48 w-full whitespace-pre-wrap text-xs leading-relaxed"
                />
                <div className="mt-2 space-y-2">
                  {waiverCheckboxes.map((label, index) => (
                    <label key={label} className="flex cursor-pointer items-start gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={agreed[index]}
                        onChange={() => toggleAgree(index)}
                        className="checkbox checkbox-sm mt-0.5"
                      />
                      <span className="text-base-content/80">{label}</span>
                    </label>
                  ))}
                </div>
              </fieldset>

              {error && (
                <div role="alert" className="alert alert-error text-sm">
                  {error}
                </div>
              )}

              <button type="button" onClick={submit} disabled={!canSubmit} className="btn btn-primary btn-sm w-full">
                {pending && <Loader2 className="h-4 w-4 animate-spin" />}
                {pending ? "Submitting…" : "Submit reservation request"}
              </button>
            </div>
          )}

          <div className="modal-action">
            <form method="dialog">
              <button type="submit" disabled={pending} className="btn btn-ghost btn-sm">
                {submitted ? "Done" : "Cancel"}
              </button>
            </form>
          </div>
        </div>
        {!pending && (
          <form method="dialog" className="modal-backdrop">
            <button type="submit">close</button>
          </form>
        )}
      </dialog>
    </>
  );
}
