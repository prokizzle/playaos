import type { JSX } from "react";

import { Plus } from "lucide-react";

import type { BinWithCounts } from "../types/bin-with-counts";
import { BinCardsGrid } from "./bin-cards-grid";
import { CreateBinForm } from "./create-bin-form";

interface BinsSectionProps {
  accountContainers?: boolean;
  bins: BinWithCounts[];
  isPending: boolean;
  showCreateForm: boolean;
  onShowCreateForm: () => void;
  onCancelCreate: () => void;
  onCreateBin: (formData: FormData) => void;
  onDeleteBin: (binId: string, binName: string) => void;
}

export const BinsSection = ({
  accountContainers = false,
  bins,
  isPending,
  showCreateForm,
  onShowCreateForm,
  onCancelCreate,
  onCreateBin,
  onDeleteBin,
}: BinsSectionProps): JSX.Element => (
  <div className="space-y-4">
    <div className="flex items-center justify-between">
      <h2 className="font-semibold text-lg">My Bins</h2>
      <button type="button" className="btn btn-outline btn-sm" onClick={onShowCreateForm}>
        <Plus className="h-4 w-4" />
        Create Bin
      </button>
    </div>

    {showCreateForm && (
      <CreateBinForm
        accountContainers={accountContainers}
        isPending={isPending}
        onSubmit={onCreateBin}
        onCancel={onCancelCreate}
      />
    )}

    <BinCardsGrid accountContainers={accountContainers} bins={bins} isPending={isPending} onDeleteBin={onDeleteBin} />
  </div>
);
