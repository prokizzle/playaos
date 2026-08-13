"use client";

import { useRef, useState } from "react";

import { Button, Field, Input, Select, Textarea } from "@playaos/ui-kit";

import type { ShoppingItem } from "./shopping.types";

const TEAM_OPTIONS = [
  "infrastructure",
  "kitchen",
  "power",
  "water",
  "entertainment",
  "logistics",
  "placement",
  "general",
  "lounge",
];

interface Admin {
  id: string;
  name: string;
}

interface InventoryItemOption {
  id: string;
  name: string;
}

interface ShoppingListProps {
  items: ShoppingItem[];
  admins: Admin[];
  inventoryItems: InventoryItemOption[];
  unlinkedPurchasedCount: number;
  addAction: (formData: FormData) => Promise<unknown>;
  updateAction: (formData: FormData) => Promise<unknown>;
  toggleAction: (formData: FormData) => Promise<unknown>;
  deleteAction: (formData: FormData) => Promise<unknown>;
  convertAction: (formData: FormData) => Promise<unknown>;
}

export function ShoppingList({
  items,
  admins,
  inventoryItems,
  unlinkedPurchasedCount,
  addAction,
  updateAction,
  toggleAction,
  deleteAction,
  convertAction,
}: ShoppingListProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const addFormRef = useRef<HTMLFormElement>(null);
  const [isAdding, setIsAdding] = useState(false);

  async function handleAdd(formData: FormData) {
    setIsAdding(true);
    try {
      await addAction(formData);
      addFormRef.current?.reset();
    } finally {
      setIsAdding(false);
    }
  }

  const toBuy = items.filter((i) => i.status === "open");
  const purchased = items.filter((i) => i.status === "completed");
  const cancelled = items.filter((i) => i.status === "cancelled");

  return (
    <div>
      <div className="border-base-300 border-b bg-base-200/50 p-4">
        <form
          ref={addFormRef}
          action={handleAdd}
          className="flex gap-2"
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              addFormRef.current?.requestSubmit();
            }
          }}
        >
          <Input name="title" placeholder="Add an item to buy…" required className="flex-1" disabled={isAdding} />
          <Button type="submit" size="sm" loading={isAdding} loadingLabel="Adding...">
            + Add
          </Button>
        </form>
      </div>

      {unlinkedPurchasedCount > 0 && (
        <div className="border-base-300 border-b bg-info/10 px-4 py-2 text-info text-sm">
          {unlinkedPurchasedCount} purchased item{unlinkedPurchasedCount !== 1 ? "s" : ""} not yet linked to inventory —
          see the Recently Purchased section on the{" "}
          <a href="/admin/inventory" className="link">
            Inventory
          </a>{" "}
          page.
        </div>
      )}

      <div className="divide-y divide-base-300">
        {toBuy.length === 0 && purchased.length === 0 && cancelled.length === 0 && (
          <div className="py-8 text-center text-base-content/60">No shopping items yet</div>
        )}

        {toBuy.map((item) => (
          <ShoppingRow
            key={item.id}
            item={item}
            admins={admins}
            inventoryItems={inventoryItems}
            expanded={expandedId === item.id}
            onToggleExpand={() => setExpandedId(expandedId === item.id ? null : item.id)}
            updateAction={updateAction}
            toggleAction={toggleAction}
            deleteAction={deleteAction}
            convertAction={convertAction}
          />
        ))}

        {purchased.length > 0 && (
          <details open={false} className="bg-base-50">
            <summary className="cursor-pointer px-4 py-2 text-base-content/60 text-sm hover:text-base-content">
              {purchased.length} purchased
            </summary>
            <div className="divide-y divide-base-300">
              {purchased.map((item) => (
                <ShoppingRow
                  key={item.id}
                  item={item}
                  admins={admins}
                  inventoryItems={inventoryItems}
                  expanded={expandedId === item.id}
                  onToggleExpand={() => setExpandedId(expandedId === item.id ? null : item.id)}
                  updateAction={updateAction}
                  toggleAction={toggleAction}
                  deleteAction={deleteAction}
                  convertAction={convertAction}
                />
              ))}
            </div>
          </details>
        )}

        {cancelled.length > 0 && (
          <details open={false}>
            <summary className="cursor-pointer px-4 py-2 text-base-content/60 text-sm hover:text-base-content">
              {cancelled.length} cancelled
            </summary>
            <div className="divide-y divide-base-300">
              {cancelled.map((item) => (
                <ShoppingRow
                  key={item.id}
                  item={item}
                  admins={admins}
                  inventoryItems={inventoryItems}
                  expanded={expandedId === item.id}
                  onToggleExpand={() => setExpandedId(expandedId === item.id ? null : item.id)}
                  updateAction={updateAction}
                  toggleAction={toggleAction}
                  deleteAction={deleteAction}
                  convertAction={convertAction}
                />
              ))}
            </div>
          </details>
        )}
      </div>
    </div>
  );
}

function ShoppingRow({
  item,
  admins,
  inventoryItems,
  expanded,
  onToggleExpand,
  updateAction,
  toggleAction,
  deleteAction,
  convertAction,
}: {
  item: ShoppingItem;
  admins: Admin[];
  inventoryItems: InventoryItemOption[];
  expanded: boolean;
  onToggleExpand: () => void;
  updateAction: (formData: FormData) => Promise<unknown>;
  toggleAction: (formData: FormData) => Promise<unknown>;
  deleteAction: (formData: FormData) => Promise<unknown>;
  convertAction: (formData: FormData) => Promise<unknown>;
}) {
  const isComplete = item.status === "completed";
  const isCancelled = item.status === "cancelled";

  return (
    <div className={`p-3 ${isComplete || isCancelled ? "opacity-70" : ""}`}>
      <div className="flex items-center gap-3">
        <form
          action={async (formData) => {
            await toggleAction(formData);
          }}
        >
          <input type="hidden" name="itemId" value={item.id} />
          <input type="hidden" name="completed" value={isComplete ? "false" : "true"} />
          <input
            type="checkbox"
            checked={isComplete}
            readOnly
            disabled={isCancelled}
            onClick={(e) => e.currentTarget.form?.requestSubmit()}
            aria-label={isComplete ? "Mark as not purchased" : "Mark as purchased"}
            className="checkbox checkbox-primary"
          />
        </form>

        <button
          type="button"
          className={`min-w-0 flex-1 text-left ${isComplete ? "line-through" : ""}`}
          onClick={onToggleExpand}
        >
          <span className="font-medium">{item.title}</span>
          {item.quantity != null && <span className="ml-2 text-base-content/60 text-sm">×{item.quantity}</span>}
          {item.store && <span className="ml-2 text-base-content/60 text-sm">@ {item.store}</span>}
        </button>

        {item.assigneeName && <span className="text-base-content/60 text-sm">{item.assigneeName}</span>}
        {item.unitCost && <span className="font-mono text-sm">${item.unitCost}</span>}

        {isComplete && !item.inventoryItemId && (
          <form
            action={async (formData) => {
              await convertAction(formData);
            }}
          >
            <input type="hidden" name="itemId" value={item.id} />
            <Button type="submit" size="xs" variant="outline">
              Convert to inventory
            </Button>
          </form>
        )}

        <form
          action={async (formData) => {
            await deleteAction(formData);
          }}
        >
          <input type="hidden" name="itemId" value={item.id} />
          <Button type="submit" size="xs" variant="ghost" className="text-error" aria-label="Delete item">
            Delete
          </Button>
        </form>
      </div>

      {expanded && (
        <form
          action={async (formData) => {
            await updateAction(formData);
          }}
          className="mt-3 grid grid-cols-2 gap-3 border-base-300 border-t pt-3 md:grid-cols-4"
        >
          <input type="hidden" name="itemId" value={item.id} />
          <Field htmlFor={`title-${item.id}`} label="Title" className="col-span-2 md:col-span-4">
            <Input id={`title-${item.id}`} name="title" defaultValue={item.title} required />
          </Field>
          <Field htmlFor={`qty-${item.id}`} label="Quantity">
            <Input id={`qty-${item.id}`} name="quantity" type="number" min="0" defaultValue={item.quantity ?? ""} />
          </Field>
          <Field htmlFor={`cost-${item.id}`} label="Unit Cost ($)">
            <Input
              id={`cost-${item.id}`}
              name="unitCost"
              type="number"
              step="0.01"
              min="0"
              defaultValue={item.unitCost ?? ""}
            />
          </Field>
          <Field htmlFor={`store-${item.id}`} label="Store">
            <Input id={`store-${item.id}`} name="store" defaultValue={item.store ?? ""} />
          </Field>
          <Field htmlFor={`due-${item.id}`} label="Due Date">
            <Input id={`due-${item.id}`} name="dueDate" type="date" defaultValue={item.dueDate ?? ""} />
          </Field>
          <Field htmlFor={`assignee-${item.id}`} label="Assignee">
            <Select id={`assignee-${item.id}`} name="assigneeId" defaultValue={item.assigneeId ?? ""}>
              <option value="">Unassigned</option>
              {admins.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field htmlFor={`team-${item.id}`} label="Team">
            <Select id={`team-${item.id}`} name="team" defaultValue={item.team ?? ""}>
              <option value="">No team</option>
              {TEAM_OPTIONS.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </Select>
          </Field>
          <Field htmlFor={`notes-${item.id}`} label="Notes" className="col-span-2 md:col-span-4">
            <Textarea id={`notes-${item.id}`} name="notes" defaultValue={item.notes ?? ""} rows={2} />
          </Field>

          <div className="col-span-2 flex gap-2 md:col-span-4">
            <Button type="submit" size="sm">
              Save
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={onToggleExpand}>
              Close
            </Button>
          </div>
        </form>
      )}

      {expanded && isComplete && !item.inventoryItemId && inventoryItems.length > 0 && (
        // Separate form so `required` on the select only validates this submission, not
        // the edit form above (which has no reason to require an inventory item link).
        <form
          action={async (formData) => {
            await convertAction(formData);
          }}
          className="border-base-300 border-t px-0 pt-3"
        >
          <input type="hidden" name="itemId" value={item.id} />
          <Field htmlFor={`link-${item.id}`} label="Or link to existing inventory item">
            <div className="flex gap-2">
              <Select id={`link-${item.id}`} name="existingInventoryItemId" defaultValue="" required className="flex-1">
                <option value="" disabled>
                  Select an inventory item…
                </option>
                {inventoryItems.map((inv) => (
                  <option key={inv.id} value={inv.id}>
                    {inv.name}
                  </option>
                ))}
              </Select>
              <Button type="submit" size="sm" variant="outline">
                Link
              </Button>
            </div>
          </Field>
        </form>
      )}
    </div>
  );
}
