import { useState, useTransition } from "react";

import type { DuesPerk } from "@playa-os/portal-data/contracts/dues-perks";

type SaveAction = (perks: DuesPerk[]) => Promise<{ success: boolean; error?: string }>;

export function usePerksEditor(initialPerks: DuesPerk[], saveAction: SaveAction) {
  const [perks, setPerks] = useState<DuesPerk[]>(initialPerks);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [isPending, startTransition] = useTransition();

  const updateAt = (i: number, patch: Partial<DuesPerk>) => {
    setSaved(false);
    setPerks((p) => p.map((row, idx) => (idx === i ? { ...row, ...patch } : row)));
  };
  const removeAt = (i: number) => {
    setSaved(false);
    setPerks((p) => p.filter((_, idx) => idx !== i));
  };
  const add = () => {
    setSaved(false);
    setPerks((p) => [...p, { label: "", icon: "CircleCheck" }]);
  };
  const move = (i: number, dir: -1 | 1) => {
    setSaved(false);
    setPerks((p) => {
      const j = i + dir;
      if (j < 0 || j >= p.length) return p;
      const next = [...p];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  };

  const save = () => {
    setError(null);
    setSaved(false);
    startTransition(async () => {
      const res = await saveAction(perks.map((row) => ({ label: row.label.trim(), icon: row.icon })));
      if (res.success) setSaved(true);
      else setError(res.error ?? "Failed to save");
    });
  };

  return { perks, error, saved, isPending, add, removeAt, move, updateAt, save };
}
