"use client";

import { useCallback, useRef, useState, useTransition } from "react";

import Link from "next/link";

import { ArrowDown, ArrowUp } from "lucide-react";

export function CategoryFilter({
  categories,
  active,
}: {
  categories: { category: string; count: number }[];
  active?: string;
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      <Link href="/dashboard/packing" className={`btn btn-xs ${!active ? "btn-primary" : "btn-ghost"}`}>
        All
      </Link>
      {categories.map((c) => (
        <Link
          key={c.category}
          href={`/dashboard/packing?category=${c.category}`}
          className={`btn btn-xs ${active === c.category ? "btn-primary" : "btn-ghost"}`}
        >
          {c.category.replace(/_/g, " ")} ({c.count})
        </Link>
      ))}
    </div>
  );
}

const CATEGORY_OPTIONS = [
  "shelter",
  "kitchen",
  "hydration",
  "power",
  "lighting",
  "clothing",
  "first_aid",
  "tools",
  "bike",
  "comfort",
  "other",
];

export function SubmitItemButton() {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);

  const handleSubmit = useCallback((formData: FormData) => {
    startTransition(async () => {
      const { submitItem } = await import("./actions");
      await submitItem(formData);
      setOpen(false);
      formRef.current?.reset();
    });
  }, []);

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="btn btn-primary btn-sm">
        + Suggest item
      </button>

      {open ? (
        <dialog open className="modal modal-open">
          <div className="modal-box">
            <h3 className="font-semibold text-lg">Suggest a packing item</h3>
            <form ref={formRef} action={handleSubmit} className="mt-4 space-y-3">
              <label className="form-control">
                <span className="label label-text">Name</span>
                <input name="name" type="text" required maxLength={120} className="input input-bordered w-full" />
              </label>
              <label className="form-control">
                <span className="label label-text">Category</span>
                <select name="category" required className="select select-bordered w-full" defaultValue="">
                  <option value="" disabled>
                    Pick one…
                  </option>
                  {CATEGORY_OPTIONS.map((c) => (
                    <option key={c} value={c}>
                      {c.replace(/_/g, " ")}
                    </option>
                  ))}
                </select>
              </label>
              <label className="form-control">
                <span className="label label-text">Description (optional)</span>
                <textarea name="description" maxLength={1000} className="textarea textarea-bordered w-full" rows={2} />
              </label>
              <label className="form-control">
                <span className="label label-text">Tags (comma-separated)</span>
                <input name="tags" type="text" className="input input-bordered w-full" placeholder="tent, shade, …" />
              </label>
              <div className="modal-action">
                <button type="button" onClick={() => setOpen(false)} className="btn btn-ghost btn-sm">
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary btn-sm" disabled={pending}>
                  {pending ? "Submitting…" : "Submit"}
                </button>
              </div>
            </form>
          </div>
        </dialog>
      ) : null}
    </>
  );
}

export function VoteButtons({ itemId, score, userVote }: { itemId: string; score: number; userVote: number | null }) {
  const [pending, startTransition] = useTransition();
  const [optimisticVote, setOptimisticVote] = useState<number | null>(userVote);

  // Derived from props + optimistic state — avoids stale useState initializer on re-render.
  const displayScore = score + (optimisticVote ?? 0) - (userVote ?? 0);

  const handleVote = useCallback(
    (value: 1 | -1) => {
      const prev = optimisticVote;
      startTransition(async () => {
        setOptimisticVote(value);
        try {
          const { voteItem } = await import("./actions");
          await voteItem(itemId, value);
        } catch {
          setOptimisticVote(prev);
        }
      });
    },
    [itemId, optimisticVote],
  );

  return (
    <div className="flex flex-col items-center gap-0.5">
      <button
        type="button"
        onClick={() => handleVote(1)}
        className={`btn btn-ghost btn-xs h-6 min-h-0 w-6 p-0 ${optimisticVote === 1 ? "text-success" : ""}`}
        disabled={pending}
        aria-label="Upvote"
      >
        <ArrowUp className="h-3.5 w-3.5" />
      </button>
      <span className="font-medium text-base-content text-xs tabular-nums">{displayScore}</span>
      <button
        type="button"
        onClick={() => handleVote(-1)}
        className={`btn btn-ghost btn-xs h-6 min-h-0 w-6 p-0 ${optimisticVote === -1 ? "text-error" : ""}`}
        disabled={pending}
        aria-label="Downvote"
      >
        <ArrowDown className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
