import { Button } from "@playaos/ui-kit";

import { upsertWidget, type WidgetScope } from "./actions";
import type { WidgetSection } from "./build-widget-sections";

interface WidgetFormProps {
  section: WidgetSection;
  scope: WidgetScope;
}

export function WidgetForm({ section, scope }: WidgetFormProps) {
  return (
    <div className="border-t pt-4">
      <h3 className="mb-3 font-medium text-sm">{section.rows.length > 0 ? "Add or Update Widget" : "Add Widget"}</h3>
      <form
        action={async (fd: FormData) => {
          "use server";
          await upsertWidget(scope, fd);
        }}
        className="grid gap-4 lg:grid-cols-4"
      >
        <input type="hidden" name="category" value={section.category} />
        <fieldset className="fieldset">
          <label className="fieldset-legend" htmlFor={`tier_key_${section.category}`}>
            Tier
          </label>
          <select
            id={`tier_key_${section.category}`}
            name="tier_key"
            className="select select-bordered w-full bg-base-200"
            required
          >
            {section.tierOptions.map((option) => (
              <option key={option.key} value={option.key}>
                {option.label}
                {section.configuredKeys.has(option.key) ? " (update)" : ""}
              </option>
            ))}
          </select>
        </fieldset>
        <fieldset className="fieldset">
          <label className="fieldset-legend" htmlFor={`widget_id_${section.category}`}>
            Widget ID
          </label>
          <input
            id={`widget_id_${section.category}`}
            name="widget_id"
            placeholder="pd5yyj"
            required
            pattern="[a-zA-Z0-9]+"
            title="Alphanumeric characters only"
            className="input input-bordered w-full bg-base-200 font-mono"
          />
        </fieldset>
        <fieldset className="fieldset">
          <label className="fieldset-legend" htmlFor={`label_${section.category}`}>
            Label (optional)
          </label>
          <input
            id={`label_${section.category}`}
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
  );
}
