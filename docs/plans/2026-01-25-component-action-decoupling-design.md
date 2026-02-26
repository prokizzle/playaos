# Component-Action Decoupling Design

**Date:** 2026-01-25
**Status:** Approved
**Scope:** Decouple components from action file imports via required props

---

## Problem Statement

Components import actions directly from page action files:

```typescript
// components/shelters/shelter-card.tsx
import { joinShelter, leaveShelter } from "@/app/(portal)/member/shelter/actions";
```

This creates coupling:
- Moving/renaming action files requires updating component imports
- Components can't be tested without mocking imports
- Dependencies are implicit, not explicit

**Goal:** Components receive actions as props, making dependencies explicit and testable.

---

## Design

### Pattern

Components define action prop types and receive actions from parent:

```typescript
// Component
type ShelterCardProps = {
  shelter: Shelter;
  actions: {
    join: (shelterId: string) => Promise<Result<void>>;
    leave: (shelterId: string) => Promise<Result<void>>;
  };
};

export function ShelterCard({ shelter, actions }: ShelterCardProps) {
  const handleJoin = async () => {
    const result = await actions.join(shelter.id);
    if (!result.success) {
      // handle error
    }
  };
  // ...
}
```

```typescript
// Parent page
import { joinShelter, leaveShelter } from "./actions";

export default function ShelterPage() {
  return (
    <ShelterCard
      shelter={shelter}
      actions={{
        join: joinShelter,
        leave: leaveShelter,
      }}
    />
  );
}
```

### Benefits

- **Explicit dependencies:** Component props document what actions it needs
- **Testable:** Pass mock functions instead of mocking imports
- **Flexible:** Same component can work with different action implementations
- **Refactor-safe:** Moving actions only requires updating parent pages

---

## Scope

### Components to Migrate (13)

| Component | Actions | Parent Page |
|-----------|---------|-------------|
| `shelter-card.tsx` | `joinShelter`, `leaveShelter` | `member/shelter/page.tsx` |
| `create-shelter-form.tsx` | `createShelter` | `member/shelter/page.tsx` |
| `available-shifts.tsx` | `signUpForShift` | `member/shifts/page.tsx` |
| `my-shifts.tsx` | `cancelShiftSignup` | `member/shifts/page.tsx` |
| `sheltermate-suggestions.tsx` | `signUpForShift` | `member/shifts/page.tsx` |
| `sign-document-dialog.tsx` | `signDocument` | `member/documents/page.tsx` |
| `document-list.tsx` | `getDocumentDownloadUrl` | `member/documents/page.tsx` |
| `create-shift-dialog.tsx` | `createShift` | `admin/shifts/page.tsx` |
| `upload-document-dialog.tsx` | `createDocument` | `admin/documents/page.tsx` |
| `documents-table.tsx` | `deleteDocument`, `toggleDocumentActive` | `admin/documents/page.tsx` |
| `record-payment-dialog.tsx` | `recordManualPayment` | `admin/payments/page.tsx` |
| `broadcast-composer.tsx` | `getFilteredRecipients`, `sendBroadcast` | `admin/email/page.tsx` |
| `pods-table.tsx` | `createPod`, `deletePod` | `admin/pods/page.tsx` |

### Migration Order

1. **Pilot:** `shelter-card.tsx` (simple, 2 actions)
2. **Member components:** shelter, shifts, documents
3. **Admin components:** shifts, documents, payments, email, pods

---

## Testing

### Before (mock imports)

```typescript
vi.mock("@/app/(portal)/member/shelter/actions", () => ({
  joinShelter: vi.fn(),
  leaveShelter: vi.fn(),
}));

render(<ShelterCard shelter={mockShelter} />);
```

### After (pass mock functions)

```typescript
const mockActions = {
  join: vi.fn().mockResolvedValue({ success: true, data: undefined }),
  leave: vi.fn().mockResolvedValue({ success: true, data: undefined }),
};

render(<ShelterCard shelter={mockShelter} actions={mockActions} />);
```

---

## Edge Cases

### Data-fetching actions

Actions like `getDocumentDownloadUrl` and `getFilteredRecipients` that return data (not mutations) follow the same pattern:

```typescript
type DocumentListProps = {
  documents: Document[];
  actions: {
    getDownloadUrl: (documentId: string) => Promise<string>;
  };
};
```

---

## CLAUDE.md Updates

```markdown
## Component-Action Pattern
- Components receive actions as required props, not direct imports
- Define action types in component: `actions: { doThing: (id: string) => Promise<Result<void>> }`
- Parent pages wire actions: `<Component actions={{ doThing: myAction }} />`
- Tests pass mock functions: `actions={{ doThing: vi.fn() }}`
```
