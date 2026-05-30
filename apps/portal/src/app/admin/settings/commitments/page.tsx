import { redirect } from "next/navigation";

import { db } from "@playa-os/db/client";
import { commitments } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import { Button } from "@playaos/ui-kit";
import { and, asc, eq } from "drizzle-orm";

import { createCommitment, deleteCommitment, setCommitmentActive, updateCommitment } from "./actions";

function defaultValueToString(value: unknown, dataType: "integer" | "boolean"): string {
  if (value === null || value === undefined) return "";
  if (dataType === "boolean") {
    return value === true ? "true" : value === false ? "false" : "";
  }
  return String(value);
}

export default async function AdminCommitmentsPage() {
  const hasFinance = await hasAdminRole("finance");
  if (!hasFinance) {
    redirect("/admin");
  }

  const { orgId } = await requireOrgContext();
  const year = new Date().getFullYear();

  const commitmentRows = await db
    .select()
    .from(commitments)
    .where(and(eq(commitments.year, year), eq(commitments.orgId, orgId)))
    .orderBy(asc(commitments.displayName));

  return (
    <div className="container space-y-6 py-6">
      <h1 className="font-bold text-2xl">Commitments</h1>
      <p className="text-base-content/60">
        Define commitments members make for {year} (e.g. shifts pledged). Commitments gate which fee tiers a member can
        select. Integer commitments accept numeric values; boolean commitments accept true/false.
      </p>

      {commitmentRows.length === 0 && (
        <div className="rounded-lg border border-base-300 bg-base-100 p-6 text-center text-base-content/70">
          No commitments yet — add your first below.
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-3">
        {commitmentRows.map((commitment) => {
          const dataType = commitment.dataType as "integer" | "boolean";
          return (
            <div
              key={commitment.id}
              className={`card shadow ${commitment.isActive ? "bg-base-100" : "border border-base-300 border-dashed bg-base-200"}`}
            >
              <div className="card-body">
                <div className="flex items-start justify-between gap-2">
                  <h2 className="card-title">{commitment.displayName}</h2>
                  <span className="badge badge-outline badge-sm">{dataType}</span>
                </div>
                <p className="text-base-content/60 text-sm">Slug: {commitment.name}</p>
                {!commitment.isActive && <span className="badge badge-ghost badge-sm">Inactive</span>}
                <form
                  action={async (fd: FormData) => {
                    "use server";
                    await updateCommitment.bind(null, commitment.id)(fd);
                  }}
                  className="space-y-4"
                >
                  <fieldset className="fieldset">
                    <label className="fieldset-legend" htmlFor={`display_name_${commitment.id}`}>
                      Display Name
                    </label>
                    <input
                      id={`display_name_${commitment.id}`}
                      name="display_name"
                      defaultValue={commitment.displayName}
                      className="input input-bordered w-full bg-base-200"
                    />
                  </fieldset>
                  <fieldset className="fieldset">
                    <label className="fieldset-legend" htmlFor={`data_type_${commitment.id}`}>
                      Data Type
                    </label>
                    <select
                      id={`data_type_${commitment.id}`}
                      name="data_type"
                      defaultValue={dataType}
                      className="select select-bordered w-full bg-base-200"
                    >
                      <option value="integer">Integer</option>
                      <option value="boolean">Boolean</option>
                    </select>
                  </fieldset>
                  <fieldset className="fieldset">
                    <label className="fieldset-legend" htmlFor={`description_${commitment.id}`}>
                      Description (optional)
                    </label>
                    <textarea
                      id={`description_${commitment.id}`}
                      name="description"
                      defaultValue={commitment.description ?? ""}
                      rows={2}
                      className="textarea textarea-bordered w-full bg-base-200"
                    />
                  </fieldset>
                  {dataType === "integer" ? (
                    <>
                      <fieldset className="fieldset">
                        <label className="fieldset-legend" htmlFor={`min_value_${commitment.id}`}>
                          Min value (optional)
                        </label>
                        <input
                          id={`min_value_${commitment.id}`}
                          name="min_value"
                          type="number"
                          step="1"
                          defaultValue={commitment.minValue ?? ""}
                          className="input input-bordered w-full bg-base-200"
                        />
                      </fieldset>
                      <fieldset className="fieldset">
                        <label className="fieldset-legend" htmlFor={`max_value_${commitment.id}`}>
                          Max value (optional)
                        </label>
                        <input
                          id={`max_value_${commitment.id}`}
                          name="max_value"
                          type="number"
                          step="1"
                          defaultValue={commitment.maxValue ?? ""}
                          className="input input-bordered w-full bg-base-200"
                        />
                      </fieldset>
                      <fieldset className="fieldset">
                        <label className="fieldset-legend" htmlFor={`default_value_${commitment.id}`}>
                          Default value (optional)
                        </label>
                        <input
                          id={`default_value_${commitment.id}`}
                          name="default_value"
                          type="number"
                          step="1"
                          defaultValue={defaultValueToString(commitment.defaultValue, dataType)}
                          className="input input-bordered w-full bg-base-200"
                        />
                      </fieldset>
                    </>
                  ) : (
                    <fieldset className="fieldset">
                      <label className="fieldset-legend" htmlFor={`default_value_${commitment.id}`}>
                        Default value (optional)
                      </label>
                      <select
                        id={`default_value_${commitment.id}`}
                        name="default_value"
                        defaultValue={defaultValueToString(commitment.defaultValue, dataType)}
                        className="select select-bordered w-full bg-base-200"
                      >
                        <option value="">—</option>
                        <option value="true">True</option>
                        <option value="false">False</option>
                      </select>
                    </fieldset>
                  )}
                  <Button variant="primary" size="sm" type="submit">
                    Save
                  </Button>
                </form>
                <div className="mt-4 flex items-center gap-2 border-base-300 border-t pt-3">
                  <form
                    action={async () => {
                      "use server";
                      await setCommitmentActive(commitment.id, !commitment.isActive);
                    }}
                  >
                    <Button variant="ghost" size="sm" type="submit">
                      {commitment.isActive ? "Deactivate" : "Activate"}
                    </Button>
                  </form>
                  <form
                    action={async () => {
                      "use server";
                      await deleteCommitment(commitment.id);
                    }}
                  >
                    <Button variant="error" size="sm" type="submit" aria-label={`Delete ${commitment.displayName}`}>
                      Delete
                    </Button>
                  </form>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title">Add commitment</h2>
          <form
            action={async (fd: FormData) => {
              "use server";
              await createCommitment(fd);
            }}
            className="space-y-4"
          >
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="new_commitment_name">
                Slug (lowercase letters, digits, underscores)
              </label>
              <input
                id="new_commitment_name"
                name="name"
                placeholder="e.g. shifts_pledged"
                className="input input-bordered w-full bg-base-200"
                required
              />
            </fieldset>
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="new_commitment_display_name">
                Display Name
              </label>
              <input
                id="new_commitment_display_name"
                name="display_name"
                placeholder="e.g. Shifts Pledged"
                className="input input-bordered w-full bg-base-200"
                required
              />
            </fieldset>
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="new_commitment_data_type">
                Data Type
              </label>
              <select
                id="new_commitment_data_type"
                name="data_type"
                defaultValue="integer"
                className="select select-bordered w-full bg-base-200"
                required
              >
                <option value="integer">Integer</option>
                <option value="boolean">Boolean</option>
              </select>
            </fieldset>
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="new_commitment_description">
                Description (optional)
              </label>
              <textarea
                id="new_commitment_description"
                name="description"
                rows={2}
                className="textarea textarea-bordered w-full bg-base-200"
              />
            </fieldset>
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="new_commitment_min_value">
                Min value (integer commitments, optional)
              </label>
              <input
                id="new_commitment_min_value"
                name="min_value"
                type="number"
                step="1"
                className="input input-bordered w-full bg-base-200"
              />
            </fieldset>
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="new_commitment_max_value">
                Max value (integer commitments, optional)
              </label>
              <input
                id="new_commitment_max_value"
                name="max_value"
                type="number"
                step="1"
                className="input input-bordered w-full bg-base-200"
              />
            </fieldset>
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="new_commitment_default_value">
                Default value (optional)
              </label>
              <input
                id="new_commitment_default_value"
                name="default_value"
                placeholder="integer value, or 'true' / 'false' for boolean"
                className="input input-bordered w-full bg-base-200"
              />
            </fieldset>
            <Button variant="primary" size="sm" type="submit">
              Add commitment
            </Button>
          </form>
        </div>
      </div>
    </div>
  );
}
