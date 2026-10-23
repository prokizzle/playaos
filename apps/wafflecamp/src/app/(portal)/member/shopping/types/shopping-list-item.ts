export interface ShoppingListItem {
  id: string;
  category_id: string;
  name: string;
  priority: string | null;
  notes: string | null;
  sort_order: number;
  status: string;
  isCustom: boolean;
}
