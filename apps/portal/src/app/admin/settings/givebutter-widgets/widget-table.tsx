import { Button } from "@playaos/ui-kit";

import { deleteWidget, toggleWidget } from "./actions";
import type { WidgetTableRow } from "./build-widget-sections";

interface WidgetTableProps {
  rows: WidgetTableRow[];
}

export function WidgetTable({ rows }: WidgetTableProps) {
  return (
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
          {rows.map((w) => (
            <tr key={w.id}>
              <td className="font-medium">{w.tierLabel}</td>
              <td className="font-mono">{w.widget_id}</td>
              <td>{w.label || "-"}</td>
              <td>
                <span className={`badge badge-sm whitespace-nowrap ${w.is_active ? "badge-success" : "badge-ghost"}`}>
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
  );
}
