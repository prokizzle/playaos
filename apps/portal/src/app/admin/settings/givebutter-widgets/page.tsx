import { redirect } from "next/navigation";

import { db } from "@playa-os/db/client";
import { givebutterWidgets } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import {
  DEFAULT_WIDGET_ID,
  DONATION_TIER_KEYS,
  DUES_TIER_KEYS,
  RV_ADDON_TIER_KEYS,
  type WidgetCategory,
} from "@playa-os/portal-data/contracts";
import { Button } from "@playaos/ui-kit";
import { and, asc, eq } from "drizzle-orm";

import { deleteWidget, toggleWidget, upsertWidget } from "./actions";

interface GivebutterWidgetRow {
  id: string;
  category: string;
  tier_key: string;
  widget_id: string;
  label: string | null;
  is_active: boolean;
  year: number;
}

const CATEGORY_CONFIG: {
  category: WidgetCategory;
  title: string;
  description: string;
  tierKeys: readonly string[];
  tierLabels: Record<string, string>;
}[] = [
  {
    category: "dues",
    title: "Dues Widgets",
    description:
      'Assign a different Givebutter widget per dues tier. Members see the widget matching their selected tier. The "default" widget is used as a fallback when no tier-specific widget is configured.',
    tierKeys: DUES_TIER_KEYS,
    tierLabels: {
      base: "Base ($995)",
      standard: "Standard ($1,747)",
      supporter: "Supporter ($2,747)",
      patron: "Patron ($3,747)",
      default: "Default (fallback)",
    },
  },
  {
    category: "rv_addon",
    title: "RV Add-on Widgets",
    description:
      'Assign a Givebutter widget per RV amperage. The "all" widget is used as a fallback when no amperage-specific widget is configured.',
    tierKeys: RV_ADDON_TIER_KEYS,
    tierLabels: {
      "30": "30 AMP",
      "50": "50 AMP",
      all: "All (fallback)",
    },
  },
  {
    category: "donation",
    title: "Extra Donation Widget",
    description: "A standalone Givebutter widget for extra donations outside of dues.",
    tierKeys: DONATION_TIER_KEYS,
    tierLabels: {
      default: "Default",
    },
  },
];

export default async function AdminGivebutterWidgetsPage() {
  const hasFinance = await hasAdminRole("finance");
  if (!hasFinance) {
    redirect("/admin");
  }

  const { orgId } = await requireOrgContext();
  const year = new Date().getFullYear();

  const widgetsRaw = await db
    .select()
    .from(givebutterWidgets)
    .where(and(eq(givebutterWidgets.year, year), eq(givebutterWidgets.orgId, orgId)))
    .orderBy(asc(givebutterWidgets.category), asc(givebutterWidgets.tierKey));

  const widgets: GivebutterWidgetRow[] = widgetsRaw.map((w) => ({
    id: w.id,
    category: w.category,
    tier_key: w.tierKey,
    widget_id: w.widgetId,
    label: w.label,
    is_active: w.isActive,
    year: w.year,
  }));

  const widgetsByCategory = (category: string) => widgets.filter((w) => w.category === category);

  return (
    <div className="container space-y-8 py-6">
      <div>
        <h1 className="font-bold text-2xl">Givebutter Widgets</h1>
        <p className="text-base-content/60">
          Configure which Givebutter payment widget is shown for each dues tier, RV add-on, and donation. Only the
          widget ID is needed (the short alphanumeric code from Givebutter). Hardcoded fallback:{" "}
          <code className="rounded bg-base-200 px-1 font-mono text-sm">{DEFAULT_WIDGET_ID}</code>
        </p>
      </div>

      {CATEGORY_CONFIG.map((config) => {
        const categoryWidgets = widgetsByCategory(config.category);
        const configuredKeys = new Set(categoryWidgets.map((w) => w.tier_key));

        return (
          <div key={config.category} className="card bg-base-100 shadow">
            <div className="card-body space-y-4">
              <h2 className="card-title">{config.title}</h2>
              <p className="text-base-content/60 text-sm">{config.description}</p>

              {/* Existing widgets table */}
              {categoryWidgets.length > 0 && (
                <div className="overflow-x-auto">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Tier</th>
                        <th>Widget ID</th>
                        <th>Label</th>
                        <th>Status</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {categoryWidgets.map((w) => (
                        <tr key={w.id}>
                          <td className="font-medium">{config.tierLabels[w.tier_key] ?? w.tier_key}</td>
                          <td className="font-mono">{w.widget_id}</td>
                          <td>{w.label || "-"}</td>
                          <td>
                            <span
                              className={`badge badge-sm whitespace-nowrap ${w.is_active ? "badge-success" : "badge-ghost"}`}
                            >
                              {w.is_active ? "Active" : "Inactive"}
                            </span>
                          </td>
                          <td>
                            <div className="flex flex-wrap gap-2">
                              <form
                                action={async () => {
                                  "use server";
                                  await toggleWidget(w.id, !w.is_active);
                                }}
                              >
                                <Button variant="outline" size="sm" type="submit">
                                  {w.is_active ? "Deactivate" : "Activate"}
                                </Button>
                              </form>
                              <form
                                action={async () => {
                                  "use server";
                                  await deleteWidget(w.id);
                                }}
                              >
                                <Button variant="error" size="sm" className="btn-outline" type="submit">
                                  Delete
                                </Button>
                              </form>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Add/update widget form */}
              <div className="border-t pt-4">
                <h3 className="mb-3 font-medium text-sm">
                  {categoryWidgets.length > 0 ? "Add or Update Widget" : "Add Widget"}
                </h3>
                <form
                  action={async (fd: FormData) => {
                    "use server";
                    await upsertWidget(fd);
                  }}
                  className="grid gap-4 lg:grid-cols-4"
                >
                  <input type="hidden" name="category" value={config.category} />
                  <fieldset className="fieldset">
                    <label className="fieldset-legend" htmlFor={`tier_key_${config.category}`}>
                      Tier
                    </label>
                    <select
                      id={`tier_key_${config.category}`}
                      name="tier_key"
                      className="select select-bordered w-full bg-base-200"
                      required
                    >
                      {config.tierKeys.map((key) => (
                        <option key={key} value={key}>
                          {config.tierLabels[key] ?? key}
                          {configuredKeys.has(key) ? " (update)" : ""}
                        </option>
                      ))}
                    </select>
                  </fieldset>
                  <fieldset className="fieldset">
                    <label className="fieldset-legend" htmlFor={`widget_id_${config.category}`}>
                      Widget ID
                    </label>
                    <input
                      id={`widget_id_${config.category}`}
                      name="widget_id"
                      placeholder="pd5yyj"
                      required
                      pattern="[a-zA-Z0-9]+"
                      title="Alphanumeric characters only"
                      className="input input-bordered w-full bg-base-200 font-mono"
                    />
                  </fieldset>
                  <fieldset className="fieldset">
                    <label className="fieldset-legend" htmlFor={`label_${config.category}`}>
                      Label (optional)
                    </label>
                    <input
                      id={`label_${config.category}`}
                      name="label"
                      placeholder="e.g. Base tier widget"
                      className="input input-bordered w-full bg-base-200"
                    />
                  </fieldset>
                  <div className="flex items-end">
                    <Button variant="primary" className="w-full lg:w-auto" type="submit">
                      Save
                    </Button>
                  </div>
                </form>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
