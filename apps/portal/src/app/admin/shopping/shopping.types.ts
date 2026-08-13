export const SHOPPING_STATUSES = ["open", "completed", "cancelled"] as const;
export type ShoppingStatus = (typeof SHOPPING_STATUSES)[number];

export interface ShoppingItem {
  id: string;
  title: string;
  quantity: number | null;
  unitCost: string | null;
  store: string | null;
  notes: string | null;
  status: ShoppingStatus;
  assigneeId: string | null;
  assigneeName: string | null;
  team: string | null;
  dueDate: string | null;
  inventoryItemId: string | null;
}
