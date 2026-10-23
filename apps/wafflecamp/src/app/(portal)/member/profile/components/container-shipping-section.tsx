"use client";

import type { ProfileFormInstance } from "../profile.types";
import { parseContainerItemCount } from "../profile-form.utils";
import { ProfileCollapsibleSection } from "./profile-collapsible-section";

interface ContainerShippingSectionProps {
  form: ProfileFormInstance;
}

export function ContainerShippingSection({ form }: ContainerShippingSectionProps): React.ReactElement {
  return (
    <ProfileCollapsibleSection title="Container Shipping">
      <p className="text-base-content/60 text-sm">
        If you&apos;re shipping items to the playa via a container truck service, let us know the details below. We can
        help coordinate transport to get your stuff from the container to camp.
      </p>
      <div className="grid gap-4 md:grid-cols-2">
        <form.Field name="container_service">
          {({ state, handleChange, handleBlur }) => (
            <fieldset className="fieldset md:col-span-2">
              <label className="fieldset-legend" htmlFor="container_service">
                Container Service
              </label>
              <input
                id="container_service"
                placeholder="e.g., Bequipped LA, Camp Logistics SF"
                className="input input-bordered w-full"
                value={state.value}
                onChange={(event) => handleChange(event.target.value)}
                onBlur={handleBlur}
              />
            </fieldset>
          )}
        </form.Field>
        <form.Field name="container_item_count">
          {({ state, handleChange }) => (
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="container_item_count">
                Number of Items
              </label>
              <input
                id="container_item_count"
                type="number"
                min="0"
                className="input input-bordered w-full"
                value={state.value || 0}
                onChange={(event) => handleChange(parseContainerItemCount(event.target.value))}
              />
            </fieldset>
          )}
        </form.Field>
        <form.Field name="container_shipping_notes">
          {({ state, handleChange, handleBlur }) => (
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="container_shipping_notes">
                Item Description
              </label>
              <input
                id="container_shipping_notes"
                placeholder="e.g., Bike, 2 coolers, camping chair"
                className="input input-bordered w-full"
                value={state.value}
                onChange={(event) => handleChange(event.target.value)}
                onBlur={handleBlur}
              />
            </fieldset>
          )}
        </form.Field>
      </div>
    </ProfileCollapsibleSection>
  );
}
