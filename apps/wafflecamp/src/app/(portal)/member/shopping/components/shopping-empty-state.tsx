import type { JSX } from "react";
export function ShoppingEmptyState(): JSX.Element {
  return (
    <div className="card bg-base-100 shadow">
      <div className="card-body text-center">
        <p className="text-base-content/60">
          No items to shop for! Mark items as &quot;Need&quot; on your Packing List to see them here.
        </p>
      </div>
    </div>
  );
}
