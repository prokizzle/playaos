import type { JSX } from "react";

interface AddCustomPackingItemFormProps {
  categoryId: string;
  isPending: boolean;
  onSubmit: (formData: FormData) => void;
  onCancel: () => void;
}

export function AddCustomPackingItemForm({
  categoryId,
  isPending,
  onSubmit,
  onCancel,
}: AddCustomPackingItemFormProps): JSX.Element {
  return (
    <form action={onSubmit} className="mb-4 rounded border bg-base-200 p-3">
      <input type="hidden" name="categoryId" value={categoryId} />
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <input type="text" name="name" placeholder="Item name *" required className="input input-bordered input-sm" />
        <select name="priority" className="select select-bordered select-sm" defaultValue="nice">
          <option value="must">Must have</option>
          <option value="nice">Nice to have</option>
          <option value="optional">Optional</option>
        </select>
      </div>
      <div className="mt-2 flex gap-2">
        <button type="submit" className="btn btn-primary btn-sm" disabled={isPending}>
          Add
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
