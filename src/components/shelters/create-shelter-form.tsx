"use client";

import { useState } from "react";

import { DIMENSIONED_SHELTER_TYPES } from "@playa-os/portal-data/contracts/shelters";
import { createCampListShelterListing } from "@playa-os/portal-data/camp-list/client";
import type { Result } from "@playa-os/portal-infra/errors";
import { Button } from "@playaos/ui-kit";
import { useFormStatus } from "react-dom";

export interface CreateShelterFormActions {
  create: (formData: FormData) => Promise<Result<{ shelterId: string }>>;
}

function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant="primary" loading={pending} loadingLabel="Creating...">
      Create Shelter
    </Button>
  );
}

interface CreateShelterFormProps {
  actions: CreateShelterFormActions;
}

export function CreateShelterForm({ actions }: CreateShelterFormProps) {
  const [shelterType, setShelterType] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [listSpace, setListSpace] = useState(false);
  const [askingPrice, setAskingPrice] = useState("");
  const [campListUrl, setCampListUrl] = useState<string | null>(null);

  async function handleSubmit(formData: FormData) {
    setError(null);
    setCampListUrl("");
    const result = await actions.create(formData);
    if (!result.success) {
      setError(result.error);
      return;
    }

    if (listSpace) {
      const shelterTypeVal = (formData.get("shelter_type") as string) ?? "";
      const nameVal = (formData.get("name") as string) ?? "";
      const isRVType = shelterTypeVal === "rv" || shelterTypeVal === "trailer";
      const price = Number(askingPrice);
      const validPrice = !Number.isNaN(price) && price >= 0 ? price : undefined;
      try {
        const listing = await createCampListShelterListing({
          shelterType: shelterTypeVal,
          ownerName: nameVal || "Camper",
          askingPrice: isRVType ? validPrice : undefined,
        });
        setCampListUrl(listing.shareUrl);
      } catch {
        // Non-critical: shelter was created successfully, Camp List listing is optional
      }
    }
  }

  const isRV = shelterType === "rv" || shelterType === "trailer";

  return (
    <div className="card bg-base-100 shadow-sm">
      <div className="card-body">
        <h2 className="card-title">Register Your Shelter</h2>
        <p className="text-base-content/60 text-sm">
          Tell us about your shelter for this year. RV/Trailer owners will see additional fees based on amperage.
        </p>

        <form action={handleSubmit} className="mt-4 space-y-4">
          {error && <div className="rounded bg-error/10 p-3 text-error text-sm">{error}</div>}

          <fieldset className="fieldset">
            <label htmlFor="name" className="fieldset-legend">
              Shelter Name (optional)
            </label>
            <input id="name" name="name" className="input input-bordered w-full" placeholder="e.g., Camp Kitchen" />
          </fieldset>

          <fieldset className="fieldset">
            <label htmlFor="shelter_type" className="fieldset-legend">
              Shelter Type
            </label>
            <select
              id="shelter_type"
              name="shelter_type"
              className="select select-bordered w-full"
              value={shelterType}
              onChange={(e) => {
                setShelterType(e.target.value);
                setListSpace(false);
                setAskingPrice("");
                setCampListUrl("");
              }}
              required
            >
              <option value="">Select type</option>
              <option value="tent">Tent</option>
              <option value="shiftpod">Shiftpod</option>
              <option value="hexayurt">Hexayurt</option>
              <option value="rv">RV (Motorhome)</option>
              <option value="trailer">Trailer (Travel/Toy Hauler)</option>
              <option value="car">Car</option>
              <option value="truck">Truck</option>
              <option value="van">Van</option>
              <option value="other">Other</option>
            </select>
          </fieldset>

          {isRV && (
            <>
              <fieldset className="fieldset">
                <label htmlFor="rv_length_ft" className="fieldset-legend">
                  RV/Trailer Length (feet)
                </label>
                <input
                  id="rv_length_ft"
                  name="rv_length_ft"
                  type="number"
                  className="input input-bordered w-full"
                  min="10"
                  max="45"
                  required={isRV}
                />
              </fieldset>

              <fieldset className="fieldset">
                <label htmlFor="rv_amperage" className="fieldset-legend">
                  Amperage Required
                </label>
                <select id="rv_amperage" name="rv_amperage" className="select select-bordered w-full" required={isRV}>
                  <option value="">Select amperage</option>
                  <option value="30">30 Amp (+$505)</option>
                  <option value="50">50 Amp (+$805)</option>
                </select>
              </fieldset>
            </>
          )}

          {DIMENSIONED_SHELTER_TYPES.includes(shelterType as (typeof DIMENSIONED_SHELTER_TYPES)[number]) && (
            <>
              <div className="rounded-lg border border-warning/30 bg-warning/10 p-3 text-sm">
                <p className="font-medium text-warning-content">Size Constraints</p>
                <p className="mt-1 text-base-content/70">
                  Tents / Shiftpods / cars camping need to fit beneath our 8&apos; tall shade structure, and between the
                  poles which are every 10&apos;. Expedition size Shiftpods fit, but reach out before bringing a massive
                  bell tent or Shiftpod XL! We have VERY limited space for extra large shelters!
                </p>
              </div>
              <div className="grid grid-cols-3 gap-4">
                <fieldset className="fieldset">
                  <label htmlFor="shelter_length_ft" className="fieldset-legend">
                    Length (ft)
                  </label>
                  <input
                    id="shelter_length_ft"
                    name="shelter_length_ft"
                    type="number"
                    className="input input-bordered w-full"
                    min="1"
                    max="100"
                    required
                  />
                </fieldset>
                <fieldset className="fieldset">
                  <label htmlFor="shelter_width_ft" className="fieldset-legend">
                    Width (ft)
                  </label>
                  <input
                    id="shelter_width_ft"
                    name="shelter_width_ft"
                    type="number"
                    className="input input-bordered w-full"
                    min="1"
                    max="100"
                    required
                  />
                </fieldset>
                <fieldset className="fieldset">
                  <label htmlFor="shelter_height_ft" className="fieldset-legend">
                    Height (ft)
                  </label>
                  <input
                    id="shelter_height_ft"
                    name="shelter_height_ft"
                    type="number"
                    className="input input-bordered w-full"
                    min="1"
                    max="100"
                    required
                  />
                </fieldset>
              </div>
            </>
          )}

          {["car", "truck", "van"].includes(shelterType) && (
            <div className="space-y-2">
              <label className="label cursor-pointer justify-start gap-3">
                <input type="checkbox" name="needs_power" className="checkbox checkbox-primary" value="true" />
                <span className="label-text">Needs electrical power hookup</span>
              </label>
              <label className="label cursor-pointer justify-start gap-3">
                <input type="checkbox" name="needs_pumping" className="checkbox checkbox-primary" value="true" />
                <span className="label-text">Needs waste pumping</span>
              </label>
            </div>
          )}

          {shelterType === "other" && (
            <fieldset className="fieldset">
              <label htmlFor="shelter_description" className="fieldset-legend">
                Describe your shelter
              </label>
              <input
                id="shelter_description"
                name="shelter_description"
                type="text"
                className="input input-bordered w-full"
                placeholder="e.g., Geodesic dome, Yurt, Custom build..."
                required
              />
            </fieldset>
          )}

          <fieldset className="fieldset">
            <label htmlFor="max_occupants" className="fieldset-legend">
              Maximum Occupants
            </label>
            <input
              id="max_occupants"
              name="max_occupants"
              type="number"
              className="input input-bordered w-full"
              min="1"
              max="8"
              defaultValue="1"
            />
          </fieldset>

          {/* Camp List: list space for RV (with optional asking price) */}
          {isRV && (
            <div className="space-y-3 rounded-lg border border-base-300 p-3">
              <label className="label cursor-pointer justify-start gap-3">
                <input
                  type="checkbox"
                  className="checkbox checkbox-primary"
                  checked={listSpace}
                  onChange={(e) => {
                    setListSpace(e.target.checked);
                    if (!e.target.checked) setCampListUrl("");
                  }}
                />
                <span className="label-text font-medium">I have space available — list on Camp List</span>
              </label>
              {listSpace && (
                <fieldset className="fieldset">
                  <label htmlFor="camp_list_asking_price" className="fieldset-legend">
                    Asking Price (optional, USD)
                  </label>
                  <input
                    id="camp_list_asking_price"
                    type="number"
                    className="input input-bordered w-full"
                    placeholder="e.g., 500"
                    min="0"
                    value={askingPrice}
                    onChange={(e) => setAskingPrice(e.target.value)}
                  />
                </fieldset>
              )}
            </div>
          )}

          {/* Camp List: list space for tent/personal shelters */}
          {!isRV && shelterType !== "" && (
            <label className="label cursor-pointer justify-start gap-3">
              <input
                type="checkbox"
                className="checkbox checkbox-primary"
                checked={listSpace}
                onChange={(e) => {
                  setListSpace(e.target.checked);
                  if (!e.target.checked) setCampListUrl("");
                }}
              />
              <span className="label-text">I have space available — list on Camp List</span>
            </label>
          )}

          <SubmitButton />
        </form>

        {campListUrl && (
          <div className="alert alert-info mt-4">
            <span>
              Camp List integration coming soon. Your listing will be created automatically when the feature is live.
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
