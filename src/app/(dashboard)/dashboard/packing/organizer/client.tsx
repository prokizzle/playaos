"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";

import Link from "next/link";
import { useRouter } from "next/navigation";

export function OrganizerTabs({ active }: { active: string }) {
  const tabs = [
    { key: "packing", label: "Packing", href: "/dashboard/packing/organizer?tab=packing" },
    { key: "shopping", label: "Shopping list", href: "/dashboard/packing/organizer?tab=shopping" },
    { key: "organizer", label: "Organizer", href: "/dashboard/packing/organizer?tab=organizer" },
  ];

  return (
    <div className="tabs tabs-bordered">
      {tabs.map((t) => (
        <Link key={t.key} href={t.href} className={`tab tab-sm ${active === t.key ? "tab-active" : ""}`}>
          {t.label}
        </Link>
      ))}
    </div>
  );
}

export function AddItemButton() {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);
  const router = useRouter();

  const handleSubmit = useCallback(
    (formData: FormData) => {
      startTransition(async () => {
        const { addItem } = await import("./actions");
        await addItem(formData);
        setOpen(false);
        formRef.current?.reset();
        router.refresh();
      });
    },
    [router],
  );

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="btn btn-primary btn-sm">
        + Add item
      </button>
      {open ? (
        <dialog open className="modal modal-open">
          <div className="modal-box">
            <h3 className="font-semibold text-lg">Add packing item</h3>
            <form ref={formRef} action={handleSubmit} className="mt-4 space-y-3">
              <label className="form-control">
                <span className="label label-text">Name</span>
                <input name="name" type="text" required maxLength={100} className="input input-bordered w-full" />
              </label>
              <label className="form-control">
                <span className="label label-text">Category</span>
                <input
                  name="category"
                  type="text"
                  className="input input-bordered w-full"
                  placeholder="kitchen, shelter, …"
                />
              </label>
              <label className="form-control">
                <span className="label label-text">Quantity</span>
                <input name="qty" type="number" defaultValue={1} min={1} className="input input-bordered w-24" />
              </label>
              <div className="modal-action">
                <button type="button" onClick={() => setOpen(false)} className="btn btn-ghost btn-sm">
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary btn-sm" disabled={pending}>
                  {pending ? "Adding…" : "Add"}
                </button>
              </div>
            </form>
          </div>
        </dialog>
      ) : null}
    </>
  );
}

export function ToggleItemButton({ itemId, status }: { itemId: string; status: string }) {
  const [pending, startTransition] = useTransition();
  const [optimistic, setOptimistic] = useState(status);

  const handleToggle = useCallback(() => {
    const next = optimistic === "need" ? "have" : "need";
    setOptimistic(next);
    startTransition(async () => {
      const { toggleItem } = await import("./actions");
      await toggleItem(itemId);
    });
  }, [itemId, optimistic]);

  return (
    <input
      type="checkbox"
      checked={optimistic === "have"}
      onChange={handleToggle}
      disabled={pending}
      className="checkbox checkbox-xs checkbox-success"
    />
  );
}

export function ContainerSelect({
  itemId,
  containerId,
  containers,
}: {
  itemId: string;
  containerId: string | null;
  containers: { id: string; name: string }[];
}) {
  const [pending, startTransition] = useTransition();
  const [localValue, setLocalValue] = useState<string>(containerId ?? "_none");

  // Sync local state when parent prop changes (e.g., after revalidation)
  useEffect(() => {
    if (!pending) {
      setLocalValue(containerId ?? "_none");
    }
  }, [containerId, pending]);

  const handleChange = useCallback(
    (e: React.ChangeEvent<HTMLSelectElement>) => {
      const value = e.target.value === "_none" ? null : e.target.value;
      setLocalValue(e.target.value);
      startTransition(async () => {
        const { assignContainer } = await import("./actions");
        await assignContainer(itemId, value);
      });
    },
    [itemId],
  );

  return (
    <select
      value={localValue}
      onChange={handleChange}
      disabled={pending}
      className="select select-xs select-ghost w-28"
    >
      <option value="_none">—</option>
      {containers.map((c) => (
        <option key={c.id} value={c.id}>
          {c.name}
        </option>
      ))}
    </select>
  );
}

export function AddContainerButton() {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);
  const router = useRouter();

  const handleSubmit = useCallback(
    (formData: FormData) => {
      startTransition(async () => {
        const { addContainer } = await import("./actions");
        await addContainer(formData);
        setOpen(false);
        formRef.current?.reset();
        router.refresh();
      });
    },
    [router],
  );

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="btn btn-outline btn-sm">
        + Container
      </button>
      {open ? (
        <dialog open className="modal modal-open">
          <div className="modal-box">
            <h3 className="font-semibold text-lg">Add container</h3>
            <form ref={formRef} action={handleSubmit} className="mt-4 space-y-3">
              <label className="form-control">
                <span className="label label-text">Name</span>
                <input name="name" type="text" required maxLength={100} className="input input-bordered w-full" />
              </label>
              <label className="form-control">
                <span className="label label-text">Type</span>
                <select name="type" defaultValue="hdx_tote" className="select select-bordered w-full">
                  <option value="hdx_tote">HDX tote</option>
                  <option value="suitcase">Suitcase</option>
                  <option value="box">Box</option>
                  <option value="bag">Bag</option>
                  <option value="other">Other</option>
                </select>
              </label>
              <label className="form-control">
                <span className="label label-text">Size (optional)</span>
                <input
                  name="size"
                  type="text"
                  maxLength={60}
                  className="input input-bordered w-full"
                  placeholder="27 gal, large, …"
                />
              </label>
              <div className="modal-action">
                <button type="button" onClick={() => setOpen(false)} className="btn btn-ghost btn-sm">
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary btn-sm" disabled={pending}>
                  {pending ? "Adding…" : "Add"}
                </button>
              </div>
            </form>
          </div>
        </dialog>
      ) : null}
    </>
  );
}
