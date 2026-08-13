"use client";

import { Button, Card } from "@playaos/ui-kit";

interface RecentlyPurchasedItem {
  id: string;
  title: string;
  quantity: number | null;
  unitCost: string | null;
  completedAt: string | null;
}

interface RecentlyPurchasedProps {
  items: RecentlyPurchasedItem[];
  convertAction: (formData: FormData) => Promise<unknown>;
}

export function RecentlyPurchased({ items, convertAction }: RecentlyPurchasedProps) {
  return (
    <Card title="Recently Purchased" subtitle="Purchased on the shopping list but not yet in inventory" noPadding>
      <ul className="divide-y divide-base-300">
        {items.map((item) => (
          <li key={item.id} className="flex items-center gap-3 p-3">
            <div className="min-w-0 flex-1">
              <span className="font-medium">{item.title}</span>
              {item.quantity != null && <span className="ml-2 text-base-content/60 text-sm">×{item.quantity}</span>}
              {item.unitCost && <span className="ml-2 font-mono text-base-content/60 text-sm">${item.unitCost}</span>}
            </div>
            <form
              action={async (formData) => {
                await convertAction(formData);
              }}
            >
              <input type="hidden" name="itemId" value={item.id} />
              <Button type="submit" size="xs" variant="outline">
                Add to Inventory
              </Button>
            </form>
          </li>
        ))}
      </ul>
    </Card>
  );
}
