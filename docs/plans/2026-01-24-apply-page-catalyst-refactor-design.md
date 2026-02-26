# Apply Page Catalyst UI Refactor

## Overview

Refactor the application wizard (`/apply`) from shadcn/ui to Catalyst UI for visual polish and consistency with the rest of the app. This is a full replacement - no shadcn components will remain in the apply page.

## Goals

1. **Visual polish** - Catalyst's refined aesthetics and dark mode support
2. **Consistency** - Match Catalyst usage elsewhere in the app
3. **Accessibility** - Headless UI foundation provides excellent keyboard/screen reader support

## Dependencies

**Add:**
- `@headlessui/react` - Foundation for Catalyst components
- `@heroicons/react` - Icons (CheckIcon for stepper, XMarkIcon for clear buttons)
- `@tailwindcss/forms` - Base form reset/styling

## File Structure

### New Catalyst Components

```
src/components/catalyst/
├── fieldset.tsx      # Fieldset, Legend, Field, Label, Description, ErrorMessage
├── input.tsx         # Input component
├── textarea.tsx      # Textarea component
├── radio.tsx         # RadioGroup, RadioField, Radio
├── checkbox.tsx      # Checkbox, CheckboxField, CheckboxGroup
├── button.tsx        # Button component
├── badge.tsx         # Badge component
├── alert.tsx         # Alert, AlertTitle, AlertDescription
├── combobox.tsx      # Combobox for member search
└── index.ts          # Re-exports
```

Extract TypeScript versions from `catalyst-ui-kit/demo/typescript/src/components/`.

### Apply Page Components (Refactored)

```
src/app/(public)/apply/
├── page.tsx                    # Unchanged
├── application-wizard.tsx      # Swap UI imports to Catalyst
├── schemas.ts                  # Unchanged
├── actions.ts                  # Unchanged
└── components/
    ├── index.ts
    ├── wizard-progress.tsx     # NEW - Progress circles stepper
    ├── wizard-navigation.tsx   # Catalyst buttons
    ├── step-1-contact.tsx      # Fieldset + Catalyst inputs
    ├── step-2-connection.tsx   # Combobox for member search
    ├── step-3-logistics.tsx    # RadioGroup with RadioField
    ├── step-4-participation.tsx
    └── step-5-about.tsx        # Checkbox for principles agreement
```

## Key Pattern Changes

### Step Container: Card → Fieldset

```tsx
// BEFORE (shadcn)
<Card>
  <CardHeader>
    <CardTitle>Welcome!</CardTitle>
  </CardHeader>
  <CardContent className="space-y-4">
    <div className="space-y-2">
      <Label htmlFor="first_name">First Name *</Label>
      <Input id="first_name" {...form.register("first_name")} />
    </div>
  </CardContent>
</Card>

// AFTER (Catalyst)
<Fieldset>
  <Legend>Welcome!</Legend>
  <FieldGroup>
    <Field>
      <Label>First Name</Label>
      <Input {...form.register("first_name")} invalid={!!errors.first_name} />
      {errors.first_name && <ErrorMessage>{errors.first_name.message}</ErrorMessage>}
    </Field>
  </FieldGroup>
</Fieldset>
```

### Radio Groups

```tsx
// BEFORE
<RadioGroup value={value} onValueChange={onChange}>
  <div className="flex items-center space-x-2">
    <RadioGroupItem value="yes" id="bm-yes" />
    <Label htmlFor="bm-yes">YES</Label>
  </div>
</RadioGroup>

// AFTER
<RadioGroup value={value} onChange={onChange}>
  <RadioField>
    <Radio value="yes" />
    <Label>YES</Label>
  </RadioField>
</RadioGroup>
```

### Member Search: Custom → Combobox

```tsx
<Combobox value={referrer} onChange={onSelectReferrer}>
  <ComboboxInput
    placeholder="Search for a member..."
    displayValue={(member) => member?.displayName ?? ''}
    onChange={(e) => setSearchQuery(e.target.value)}
  />
  <ComboboxOptions>
    {searchResults.map((member) => (
      <ComboboxOption key={member.id} value={member}>
        {member.displayName}
      </ComboboxOption>
    ))}
  </ComboboxOptions>
</Combobox>
```

## Progress Stepper

Replace current dot-based progress with Tailwind UI progress circles:

- Connected horizontal circles with lines between them
- Complete steps: filled circle with CheckIcon
- Current step: outlined circle with dot
- Upcoming steps: outlined circle, empty
- Proper ARIA labels for accessibility
- Save status displayed below stepper

```tsx
const stepNames = ['Contact', 'Connection', 'Logistics', 'Participation', 'About You']
```

## Alerts

| Use Case | Catalyst Component |
|----------|-------------------|
| Form submission error | `<Alert color="red">` |
| Informational (ticket hint) | `<Alert color="blue">` |
| Field-level error | `<ErrorMessage>` |

## Implementation Steps

1. **Setup** - Install dependencies, extract Catalyst components from zip
2. **Create component library** - Set up `src/components/catalyst/` with needed components
3. **Wizard progress** - Build new stepper component
4. **Step 1 (Contact)** - Refactor with Fieldset/Input pattern
5. **Step 2 (Connection)** - Refactor with Combobox for member search
6. **Step 3 (Logistics)** - Refactor RadioGroups
7. **Step 4 (Participation)** - Refactor Textarea fields
8. **Step 5 (About)** - Refactor Checkbox for principles
9. **Wizard navigation** - Swap to Catalyst buttons
10. **Application wizard** - Update imports, remove shadcn Alert
11. **Test** - Verify form validation, draft saving, submission flow
12. **Cleanup** - Remove unused shadcn imports from apply page

## Out of Scope

- Refactoring other pages (admin, member sections)
- Removing shadcn/ui entirely from the project
- Changes to server actions or Zod schemas
