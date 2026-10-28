# Inventory Audit Redesign

## Problem

The current inventory system tracks condition as a single value per line item (e.g., "Functional" for all 20 chairs). When one unit is broken and needs replacement, admins have no structured way to record this. The `need_to_purchase` boolean doesn't capture quantity, and there's no audit history showing *why* stock levels changed.

## Design Decisions

- **Count + condition summary over per-unit tracking.** Auditors report totals (18 good, 1 broken, 1 missing) rather than checking each unit individually. Keeps auditing fast.
- **Damaged/missing are audit observations, not persistent state.** They're logged in an audit history table, not stored as columns on the item. The paper trail records what was found; the item's `quantity_on_hand` is the source of truth.
- **Shopping list is computed, not manually flagged.** Any item where `on_hand < needed` appears on the shopping list automatically. The `need_to_purchase` boolean is removed. Purchase quantity = `needed - on_hand`.
- **`quantity_on_hand` is editable from both the detail view (quick adjustment) and the audit form (formal audit with paper trail).** Not every correction warrants a full audit entry.
- **Auto-flag with override.** If `on_hand < needed`, the system computes `to_purchase`. No manual toggle needed — the ledger drives it.

## Data Model

### `inventory_audit_logs` (new table)

| Column | Type | Notes |
|--------|------|-------|
| `id` | uuid | PK |
| `item_id` | uuid | FK → inventory_items |
| `quantity_on_hand` | int | Verified count at audit time |
| `quantity_damaged` | int | Observed damaged units (default 0) |
| `quantity_missing` | int | Observed missing units (default 0) |
| `notes` | text | Free-form audit observations |
| `audited_by` | uuid | FK → profiles |
| `audited_at` | timestamptz | When the audit happened |

### `inventory_items` changes

- **Removed:** `last_audited_at`, `last_audited_by` (now derived from latest audit log entry)
- **Removed:** `need_to_purchase` (now computed: `on_hand < needed`)
- **Unchanged:** `quantity_on_hand`, `quantity_needed`, `condition_status`, `location`, `notes`

### Derived values (no columns)

- `to_purchase = max(0, needed - on_hand)`
- `last_audited_at` = latest audit log entry's `audited_at`
- Shopping list = all items where `on_hand < needed`

### Updated views

- `inventory_shopping_list` — rewritten to use `quantity_on_hand < quantity_needed` instead of `need_to_purchase = TRUE`. Includes last audit info via lateral join.
- `inventory_by_category` — `items_to_purchase` now counts items where `on_hand < needed`.

### Existing infrastructure (unchanged)

- `inventory_transactions` table + auto-logging trigger — already tracks every `quantity_on_hand` change with previous/new quantities.

## Audit Flow

1. Admin taps item → detail view
2. Taps "Audit This Item" → modal with: verified count (pre-filled), damaged count, missing count, notes
3. Submit → creates `inventory_audit_logs` row + updates `inventory_items.quantity_on_hand`
4. The existing `inventory_transactions` trigger auto-logs the quantity change
5. If `on_hand < needed`, item appears on shopping list automatically
6. When replacement items are purchased and recorded (on_hand increases), item drops off shopping list

## UI Changes

### Item Detail View (`inventory-item/[id].tsx`)

- Remove `need_to_purchase` toggle
- Replace "Mark Audited" button with "Audit This Item" → opens audit form modal
- Add "Audit History" card showing recent log entries (date, counts, damaged/missing, notes, who)
- "Save Changes" still updates `quantity_on_hand`, `quantity_needed`, condition, location, notes

### Audit Form (modal on detail view)

- Verified count (number input, pre-filled with current `on_hand`)
- Quantity needed (number input, pre-filled with current `needed`)
- Damaged count (number input, default 0)
- Missing count (number input, default 0)
- Notes (multiline text)
- Submit button

### Shopping List (new screen)

- Query: all items where `on_hand < needed`
- Each row: item name, stock bar, "To buy: N", estimated cost, purchase URL, location
- Bottom summary: total items to purchase, estimated total cost
- Tapping a row → item detail view
- Entry point: banner on inventory screen (like audit banner pattern)

### Inventory Audit Screen (`inventory-audit.tsx`)

- Derive "needs audit" from absence of audit log entry this year (subquery on `inventory_audit_logs` instead of checking `last_audited_at` on the item)

### Inventory List (`inventory.tsx`)

- Replace `needToPurchase` flag with computed `on_hand < needed` indicator

## Migration

**File:** `supabase/migrations/00160_add_inventory_audit_logs.sql`

1. Creates `inventory_audit_logs` table with RLS policies
2. Migrates existing `last_audited_at`/`last_audited_by` data into seed log entries
3. Drops `last_audited_at`, `last_audited_by`, `need_to_purchase` from `inventory_items`
4. Rewrites `inventory_shopping_list` view (computed from quantities)
5. Updates `inventory_by_category` view (removes `need_to_purchase` reference)

## Client-Side Changes

| File | Change |
|------|--------|
| `types/admin.ts` | Remove `needToPurchase`, `lastAuditedAt`, `lastAuditedBy` from `AdminInventoryItem`. Add `AdminAuditLogEntry` interface. |
| `hooks/use-admin-inventory.ts` | Update mapper. Remove `useMarkItemAudited`. Add `useSubmitAudit(itemId)` mutation (writes log + updates on_hand). Add `useItemAuditHistory(itemId)` query. Add shopping list query hook. |
| `inventory-item/[id].tsx` | Remove purchase toggle. Remove old audit info card. Add audit form modal. Add audit history card. Keep "Save Changes" for all editable fields including on_hand. |
| `inventory-audit.tsx` | Derive "needs audit" from absence of audit log entry this year. |
| `inventory.tsx` | Replace `needToPurchase` flag with computed `on_hand < needed` indicator. |
| New: shopping list screen + route | Query + display items where `on_hand < needed`. |
