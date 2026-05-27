"use client";

import { useState } from "react";

import { DIMENSIONED_SHELTER_TYPES } from "@playa-os/portal-data/contracts/shelters";
import { createCampListShelterListing } from "@playa-os/portal-data/camp-list/client";
import type { Result } from "@playa-os/portal-infra/errors";
import { Button, Card, Field, Input, Select } from "@playaos/ui-kit";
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
    <Card
      className="shadow-sm"
      headerVariant="uniform"
      title="Register Your Shelter"
      subtitle="Tell us about your shelter for this year. RV/Trailer owners will see additional fees based on amperage."
    >
      <form action={handleSubmit} className="mt-4 space-y-4">
        {error && <div className="rounded bg-error/10 p-3 text-error text-sm">{error}</div>}

        <Field htmlFor="name" label="Shelter Name (optional)">
          <Input id="name" name="name" placeholder="e.g., Camp Kitchen" />
        </Field>

        <Field htmlFor="shelter_type" label="Shelter Type">
          <Select
            id="shelter_type"
            name="shelter_type"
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
          </Select>
        </Field>

        {isRV && (
          <>
            <Field htmlFor="rv_length_ft" label="RV/Trailer Length (feet)">
              <Input id="rv_length_ft" name="rv_length_ft" type="number" min="10" max="45" required={isRV} />
            </Field>

            <Field htmlFor="rv_amperage" label="Amperage Required">
              <Select id="rv_amperage" name="rv_amperage" required={isRV}>
                <option value="">Select amperage</option>
                <option value="30">30 Amp (+$505)</option>
                <option value="50">50 Amp (+$805)</option>
              </Select>
            </Field>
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
              <Field htmlFor="shelter_length_ft" label="Length (ft)">
                <Input id="shelter_length_ft" name="shelter_length_ft" type="number" min="1" max="100" required />
              </Field>
              <Field htmlFor="shelter_width_ft" label="Width (ft)">
                <Input id="shelter_width_ft" name="shelter_width_ft" type="number" min="1" max="100" required />
              </Field>
              <Field htmlFor="shelter_height_ft" label="Height (ft)">
                <Input id="shelter_height_ft" name="shelter_height_ft" type="number" min="1" max="100" required />
              </Field>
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
          <Field htmlFor="shelter_description" label="Describe your shelter">
            <Input
              id="shelter_description"
              name="shelter_description"
              type="text"
              placeholder="e.g., Geodesic dome, Yurt, Custom build..."
              required
            />
          </Field>
        )}

        <Field htmlFor="max_occupants" label="Maximum Occupants">
          <Input id="max_occupants" name="max_occupants" type="number" min="1" max="8" defaultValue="1" />
        </Field>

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
              <Field htmlFor="camp_list_asking_price" label="Asking Price (optional, USD)">
                <Input
                  id="camp_list_asking_price"
                  type="number"
                  placeholder="e.g., 500"
                  min="0"
                  value={askingPrice}
                  onChange={(e) => setAskingPrice(e.target.value)}
                />
              </Field>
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
    </Card>
  );
}
