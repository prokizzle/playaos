import type { JSX } from "react";

interface CreateBinFormProps {
  accountContainers?: boolean;
  isPending: boolean;
  onSubmit: (formData: FormData) => void;
  onCancel: () => void;
}

export const CreateBinForm = ({
  isPending,
  onSubmit,
  onCancel,
  accountContainers = false,
}: CreateBinFormProps): JSX.Element => (
  <div className="card bg-base-100 shadow">
    <div className="card-body">
      <form action={onSubmit} className="space-y-3">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <input type="text" name="name" placeholder="Bin name *" required className="input input-bordered input-sm" />
          {!accountContainers && (
            <select name="transport_type" defaultValue="carrying" className="select select-bordered select-sm">
              <option value="shipping">Shipping</option>
              <option value="carrying">Carrying (suitcase, backpack, etc.)</option>
              <option value="container">Container (B3 shipping container)</option>
            </select>
          )}
        </div>
        <div className="flex gap-2">
          <button type="submit" className="btn btn-primary btn-sm" disabled={isPending}>
            Create
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </form>
    </div>
  </div>
);
