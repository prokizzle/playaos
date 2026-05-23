"use client";

import { useState } from "react";

import { VENDOR_TYPES, vendorTypeLabels } from "./types";

interface VendorFormProps {
  serviceTypes: readonly string[];
  serviceTypeLabels: Record<string, string>;
  year: number;
  createAction: (formData: FormData) => Promise<void>;
}

export function VendorForm({ serviceTypes, serviceTypeLabels, year, createAction }: VendorFormProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const [isPending, setIsPending] = useState(false);
  const [vendorType, setVendorType] = useState("contractor");

  async function handleSubmit(formData: FormData) {
    setIsPending(true);
    try {
      await createAction(formData);
      setIsExpanded(false);
    } finally {
      setIsPending(false);
    }
  }

  if (!isExpanded) {
    return (
      <button type="button" className="btn btn-primary" onClick={() => setIsExpanded(true)}>
        + Add Vendor
      </button>
    );
  }

  return (
    <div className="card bg-base-100 shadow">
      <div className="border-base-300 border-b px-6 py-4">
        <h2 className="font-semibold text-lg">Add New Vendor</h2>
      </div>
      <div className="card-body">
        <form action={handleSubmit} className="space-y-4">
          <input type="hidden" name="year" value={year} />
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="vendor-name">
                Vendor Name *
              </label>
              <input
                id="vendor-name"
                type="text"
                name="name"
                required
                placeholder="e.g., United Site Services"
                className="input input-bordered w-full bg-base-200"
              />
            </fieldset>

            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="vendor-service-type">
                Service Type *
              </label>
              <select
                id="vendor-service-type"
                name="serviceType"
                required
                className="select select-bordered w-full bg-base-200"
              >
                {serviceTypes.map((type) => (
                  <option key={type} value={type}>
                    {serviceTypeLabels[type]}
                  </option>
                ))}
              </select>
            </fieldset>

            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="vendor-type">
                Vendor Type
              </label>
              <select
                id="vendor-type"
                name="vendorType"
                value={vendorType}
                onChange={(e) => setVendorType(e.target.value)}
                className="select select-bordered w-full bg-base-200"
              >
                {VENDOR_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {vendorTypeLabels[type]}
                  </option>
                ))}
              </select>
            </fieldset>

            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="vendor-contact-name">
                Contact Name
              </label>
              <input
                id="vendor-contact-name"
                type="text"
                name="contactName"
                placeholder="Primary contact person"
                className="input input-bordered w-full bg-base-200"
              />
            </fieldset>

            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="vendor-contact-email">
                Contact Email
              </label>
              <input
                id="vendor-contact-email"
                type="email"
                name="contactEmail"
                placeholder="vendor@example.com"
                className="input input-bordered w-full bg-base-200"
              />
            </fieldset>

            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="vendor-contact-phone">
                Contact Phone
              </label>
              <input
                id="vendor-contact-phone"
                type="tel"
                name="contactPhone"
                placeholder="555-123-4567"
                className="input input-bordered w-full bg-base-200"
              />
            </fieldset>

            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="vendor-contract-url">
                Contract URL
              </label>
              <input
                id="vendor-contract-url"
                type="url"
                name="contractUrl"
                placeholder="https://..."
                className="input input-bordered w-full bg-base-200"
              />
            </fieldset>

            {vendorType === "on_playa" && (
              <>
                <fieldset className="fieldset">
                  <label className="fieldset-legend" htmlFor="vendor-website">
                    Website
                  </label>
                  <input
                    id="vendor-website"
                    type="url"
                    name="website"
                    placeholder="https://..."
                    className="input input-bordered w-full bg-base-200"
                  />
                </fieldset>

                <fieldset className="fieldset">
                  <label className="fieldset-legend" htmlFor="vendor-playa-address">
                    On-Playa Address
                  </label>
                  <input
                    id="vendor-playa-address"
                    type="text"
                    name="onPlayaAddress"
                    placeholder="e.g., 7:30 & Esplanade"
                    className="input input-bordered w-full bg-base-200"
                  />
                </fieldset>
              </>
            )}
          </div>

          <fieldset className="fieldset">
            <label className="fieldset-legend" htmlFor="vendor-notes">
              Notes
            </label>
            <textarea
              id="vendor-notes"
              name="notes"
              placeholder="Additional notes..."
              className="textarea textarea-bordered w-full bg-base-200"
              rows={2}
            />
          </fieldset>

          <div className="flex gap-2">
            <button type="submit" className="btn btn-primary" disabled={isPending}>
              {isPending ? "Adding..." : "Add Vendor"}
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => setIsExpanded(false)}>
              Cancel
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
