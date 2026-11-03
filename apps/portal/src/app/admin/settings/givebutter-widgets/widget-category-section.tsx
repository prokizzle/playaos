import type { WidgetScope } from "./actions";
import type { WidgetSection } from "./build-widget-sections";
import { DuesTiersZeroState } from "./dues-tiers-zero-state";
import { WidgetForm } from "./widget-form";
import { WidgetTable } from "./widget-table";

interface WidgetCategorySectionProps {
  section: WidgetSection;
  scope: WidgetScope;
}

export function WidgetCategorySection({ section, scope }: WidgetCategorySectionProps) {
  return (
    <div className="card bg-base-100 shadow">
      <div className="card-body space-y-4">
        <h2 className="card-title">{section.title}</h2>
        <p className="text-base-content/60 text-sm">{section.description}</p>

        {section.duesZeroState ? (
          <DuesTiersZeroState />
        ) : (
          <>
            {section.rows.length > 0 && <WidgetTable rows={section.rows} />}
            <WidgetForm section={section} scope={scope} />
          </>
        )}
      </div>
    </div>
  );
}
