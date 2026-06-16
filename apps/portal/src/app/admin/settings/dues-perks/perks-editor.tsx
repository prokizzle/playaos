"use client";

import type { DuesPerk } from "@playa-os/portal-data/contracts/dues-perks";
import { Button } from "@playaos/ui-kit";
import { Plus } from "lucide-react";

import { PerkRow } from "./perk-row";
import { usePerksEditor } from "./use-perks-editor";

interface PerksEditorProps {
  initialPerks: DuesPerk[];
  saveAction: (perks: DuesPerk[]) => Promise<{ success: boolean; error?: string }>;
}

export function PerksEditor({ initialPerks, saveAction }: PerksEditorProps) {
  const { perks, error, saved, isPending, add, removeAt, move, updateAt, save } = usePerksEditor(
    initialPerks,
    saveAction,
  );

  return (
    <div className="space-y-4">
      {perks.length === 0 && <p className="text-base-content/60 text-sm">No perks yet. Add what your dues cover.</p>}

      {perks.map((perk, i) => (
        <PerkRow
          // biome-ignore lint/suspicious/noArrayIndexKey: perks have no stable id; reorder edits force re-render of moved rows anyway
          key={i}
          perk={perk}
          index={i}
          total={perks.length}
          disabled={isPending}
          onChange={(patch) => updateAt(i, patch)}
          onMove={(dir) => move(i, dir)}
          onRemove={() => removeAt(i)}
        />
      ))}

      <div className="flex items-center justify-between">
        <Button variant="ghost" type="button" onClick={add} disabled={isPending || perks.length >= 20}>
          <Plus className="mr-1 h-4 w-4" /> Add Perk
        </Button>
        <Button variant="primary" type="button" onClick={save} loading={isPending}>
          {isPending ? "Saving..." : "Save Changes"}
        </Button>
      </div>

      {error && (
        <div className="alert alert-error" role="alert">
          <span>{error}</span>
        </div>
      )}
      {saved && !error && (
        <div className="alert alert-success" role="status">
          <span>Perks saved.</span>
        </div>
      )}
    </div>
  );
}
