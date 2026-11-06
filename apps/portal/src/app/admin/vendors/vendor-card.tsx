"use client";

import { useState } from "react";

import type { Result } from "@playa-os/portal-infra/errors/result";
import { Button, Card } from "@playaos/ui-kit";
import { Pencil } from "lucide-react";

import { VENDOR_TYPES, vendorTypeLabels } from "./types";
import { VendorDeleteForm } from "./vendor-delete-form";

interface Vendor {
  id: string;
  name: string;
  contact_name: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  service_type: string;
  contract_url: string | null;
  notes: string | null;
  vendor_type: string | null;
  website: string | null;
  on_playa_address: string | null;
}

interface VendorCardProps {
  vendor: Vendor;
  serviceTypeLabels: Record<string, string>;
  serviceTypes: readonly string[];
  /** The rendered event scope token (ADR-132); the action re-authorizes it. */
  scope: string;
  updateAction: (formData: FormData) => Promise<void>;
  deleteAction: (formData: FormData) => Promise<Result<void>>;
  children: React.ReactNode;
}

export function VendorCard({
  vendor,
  serviceTypeLabels,
  serviceTypes,
  scope,
  updateAction,
  deleteAction,
  children,
}: VendorCardProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [isPending, setIsPending] = useState(false);
  const initialVendorType = vendor.vendor_type ?? "contractor";
  const [vendorType, setVendorType] = useState(initialVendorType);

  async function handleUpdate(formData: FormData) {
    setIsPending(true);
    try {
      await updateAction(formData);
      setVendorType(initialVendorType);
      setIsEditing(false);
    } finally {
      setIsPending(false);
    }
  }

  const isOnPlaya = vendor.vendor_type === "on_playa";

  return (
    <Card noPadding>
      <div className="flex items-start justify-between border-base-300 border-b px-6 py-4">
        {isEditing ? (
          <form action={handleUpdate} className="w-full space-y-4">
            <input type="hidden" name="vendorId" value={vendor.id} />
            <input type="hidden" name="scope" value={scope} />
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <fieldset className="fieldset">
                <label className="fieldset-legend" htmlFor={`edit-name-${vendor.id}`}>
                  Vendor Name *
                </label>
                <input
                  id={`edit-name-${vendor.id}`}
                  type="text"
                  name="name"
                  required
                  defaultValue={vendor.name}
                  className="input input-bordered w-full bg-base-200"
                />
              </fieldset>

              <fieldset className="fieldset">
                <label className="fieldset-legend" htmlFor={`edit-service-${vendor.id}`}>
                  Service Type *
                </label>
                <select
                  id={`edit-service-${vendor.id}`}
                  name="serviceType"
                  required
                  defaultValue={vendor.service_type}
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
                <label className="fieldset-legend" htmlFor={`edit-vendor-type-${vendor.id}`}>
                  Vendor Type
                </label>
                <select
                  id={`edit-vendor-type-${vendor.id}`}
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
                <label className="fieldset-legend" htmlFor={`edit-contact-name-${vendor.id}`}>
                  Contact Name
                </label>
                <input
                  id={`edit-contact-name-${vendor.id}`}
                  type="text"
                  name="contactName"
                  defaultValue={vendor.contact_name ?? ""}
                  className="input input-bordered w-full bg-base-200"
                />
              </fieldset>

              <fieldset className="fieldset">
                <label className="fieldset-legend" htmlFor={`edit-contact-email-${vendor.id}`}>
                  Contact Email
                </label>
                <input
                  id={`edit-contact-email-${vendor.id}`}
                  type="email"
                  name="contactEmail"
                  defaultValue={vendor.contact_email ?? ""}
                  className="input input-bordered w-full bg-base-200"
                />
              </fieldset>

              <fieldset className="fieldset">
                <label className="fieldset-legend" htmlFor={`edit-contact-phone-${vendor.id}`}>
                  Contact Phone
                </label>
                <input
                  id={`edit-contact-phone-${vendor.id}`}
                  type="tel"
                  name="contactPhone"
                  defaultValue={vendor.contact_phone ?? ""}
                  className="input input-bordered w-full bg-base-200"
                />
              </fieldset>

              <fieldset className="fieldset">
                <label className="fieldset-legend" htmlFor={`edit-contract-url-${vendor.id}`}>
                  Contract URL
                </label>
                <input
                  id={`edit-contract-url-${vendor.id}`}
                  type="url"
                  name="contractUrl"
                  defaultValue={vendor.contract_url ?? ""}
                  className="input input-bordered w-full bg-base-200"
                />
              </fieldset>

              {vendorType === "on_playa" && (
                <>
                  <fieldset className="fieldset">
                    <label className="fieldset-legend" htmlFor={`edit-website-${vendor.id}`}>
                      Website
                    </label>
                    <input
                      id={`edit-website-${vendor.id}`}
                      type="url"
                      name="website"
                      defaultValue={vendor.website ?? ""}
                      className="input input-bordered w-full bg-base-200"
                    />
                  </fieldset>

                  <fieldset className="fieldset">
                    <label className="fieldset-legend" htmlFor={`edit-playa-addr-${vendor.id}`}>
                      On-Playa Address
                    </label>
                    <input
                      id={`edit-playa-addr-${vendor.id}`}
                      type="text"
                      name="onPlayaAddress"
                      defaultValue={vendor.on_playa_address ?? ""}
                      className="input input-bordered w-full bg-base-200"
                    />
                  </fieldset>
                </>
              )}
            </div>

            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor={`edit-notes-${vendor.id}`}>
                Notes
              </label>
              <textarea
                id={`edit-notes-${vendor.id}`}
                name="notes"
                defaultValue={vendor.notes ?? ""}
                className="textarea textarea-bordered w-full bg-base-200"
                rows={2}
              />
            </fieldset>

            <div className="flex gap-2">
              <Button variant="primary" size="sm" type="submit" loading={isPending}>
                {isPending ? "Saving..." : "Save Changes"}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setVendorType(initialVendorType);
                  setIsEditing(false);
                }}
              >
                Cancel
              </Button>
            </div>
          </form>
        ) : (
          <>
            <div>
              <h2 className="font-semibold text-lg">{vendor.name}</h2>
              <div className="mt-1 flex flex-wrap gap-2">
                <span className="badge badge-outline badge-sm">{serviceTypeLabels[vendor.service_type]}</span>
                {vendor.vendor_type && (
                  <span
                    className={`badge badge-sm ${vendor.vendor_type === "on_playa" ? "badge-secondary" : "badge-ghost"}`}
                  >
                    {vendorTypeLabels[vendor.vendor_type as keyof typeof vendorTypeLabels] ?? vendor.vendor_type}
                  </span>
                )}
                {vendor.contract_url && (
                  <a
                    href={vendor.contract_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="link link-primary text-sm"
                  >
                    View Contract
                  </a>
                )}
              </div>
              {vendor.contact_name && (
                <p className="mt-2 text-base-content/60 text-sm">
                  Contact: {vendor.contact_name}
                  {vendor.contact_email && ` • ${vendor.contact_email}`}
                  {vendor.contact_phone && ` • ${vendor.contact_phone}`}
                </p>
              )}
              {isOnPlaya && (vendor.website || vendor.on_playa_address) && (
                <p className="mt-1 text-base-content/60 text-sm">
                  {vendor.website && (
                    <a href={vendor.website} target="_blank" rel="noopener noreferrer" className="link link-primary">
                      {vendor.website}
                    </a>
                  )}
                  {vendor.website && vendor.on_playa_address && " • "}
                  {vendor.on_playa_address && `Playa: ${vendor.on_playa_address}`}
                </p>
              )}
              {vendor.notes && <p className="mt-1 text-base-content/60 text-sm italic">{vendor.notes}</p>}
            </div>
            <div className="flex gap-2">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setVendorType(initialVendorType);
                  setIsEditing(true);
                }}
              >
                <Pencil className="h-4 w-4" />
                Edit
              </Button>
              <VendorDeleteForm vendorId={vendor.id} scope={scope} deleteAction={deleteAction} />
            </div>
          </>
        )}
      </div>

      {children}
    </Card>
  );
}
