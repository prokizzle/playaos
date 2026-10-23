import type { PackingStatus } from "@/lib/contracts/packing-list";
import type { Result } from "@/lib/errors/result";

export interface ShoppingListActions {
  updateItemStatus: (itemId: string, status: PackingStatus, isCustom: boolean) => Promise<Result<void>>;
  addCustomItem: (formData: FormData) => Promise<Result<void>>;
  deleteCustomItem: (itemId: string) => Promise<Result<void>>;
}
