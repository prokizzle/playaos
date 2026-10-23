# Tanstack Form Migration Guide

Spike output for evaluating migration from `react-hook-form` to `@tanstack/react-form`.

**Date**: 2026-02-09
**Status**: Research complete, dependencies installed, no production code changed
**Verdict**: Proceed with migration — React 19 compatibility is the primary driver

---

## Current react-hook-form Usage (9 files)

### Profile Form (`profile-form.tsx` — 1,250 lines)
- 60+ `register()` calls
- 12+ `watch()` calls for conditional rendering
- 20+ `setValue()` calls for programmatic updates
- 4 `getValues()` calls for array manipulation
- Nested fields: `social_media.instagram`, `.twitter`, `.tiktok`, `.facebook`
- Array fields: `years_attended`, `dietary_restrictions`, `team_interests`
- No Zod resolver (manual validation in onSubmit)

### Application Wizard (7 files, ~1,013 lines total)
- `application-wizard.tsx`: `useForm` with `zodResolver(applicationSchema)`, `trigger()`, `getValues()`, `setValue()`
- `application-form.tsx`: `useForm`, `register()`, `watch()`, `handleSubmit()`
- 6 step components: `Controller`, `useWatch`, `register()`, `watch()`
- Per-step schemas merged via `.merge()` into `applicationSchema`

---

## API Mapping: react-hook-form to Tanstack Form

### useForm

```typescript
// BEFORE (react-hook-form)
const form = useForm<ProfileFormData>({
  defaultValues: { first_name: "", ... },
  resolver: zodResolver(schema),
  mode: "onChange",
});

// AFTER (tanstack form)
import { useForm } from "@tanstack/react-form";
import { zodValidator } from "@tanstack/zod-form-adapter";

const form = useForm({
  defaultValues: { first_name: "", ... },
  validators: {
    onSubmit: zodValidator(schema),
  },
  onSubmit: async ({ value }) => {
    await submitAction(value);
  },
});
```

### register() to form.Field

```typescript
// BEFORE
<input {...form.register("first_name")} className="input" />

// AFTER
<form.Field name="first_name">
  {({ field }) => (
    <input
      value={field.state.value}
      onChange={(e) => field.handleChange(e.target.value)}
      onBlur={field.handleBlur}
      className="input"
    />
  )}
</form.Field>
```

**Impact**: Every `register()` call becomes a `<form.Field>` wrapper. More verbose but more explicit control.

### watch() to useStore()

```typescript
// BEFORE
const isBuildWeek = form.watch("is_build_week");
const transportMode = form.watch("transport_mode");

// AFTER
import { useStore } from "@tanstack/react-store";

const isBuildWeek = useStore(form.store, (s) => s.values.is_build_week);
const transportMode = useStore(form.store, (s) => s.values.transport_mode);
```

**Advantage**: Granular subscriptions — only re-renders when the specific value changes, unlike `watch()` which can cause unnecessary re-renders.

### setValue() to form.setFieldValue()

```typescript
// BEFORE
form.setValue("referred_by_user_id", result.id);
form.setValue("build_arrival_date", e.target.value);

// AFTER
form.setFieldValue("referred_by_user_id", result.id);
form.setFieldValue("build_arrival_date", e.target.value);
```

**Nearly identical API** — straightforward migration.

### getValues() to form.getFieldValue()

```typescript
// BEFORE
const current = form.getValues("years_attended") || [];
const allValues = form.getValues();

// AFTER
const current = form.getFieldValue("years_attended") || [];
const allValues = form.state.values;
```

### Controller to form.Field

```typescript
// BEFORE
<Controller
  control={form.control}
  name="burning_man_before"
  render={({ field }) => (
    <input type="radio" checked={field.value === true}
           onChange={() => field.onChange(true)} />
  )}
/>

// AFTER
<form.Field name="burning_man_before">
  {({ field }) => (
    <input type="radio" checked={field.state.value === true}
           onChange={() => field.handleChange(true)} />
  )}
</form.Field>
```

**Simpler** — `form.Field` replaces both `register()` and `Controller`.

### useWatch to useStore()

```typescript
// BEFORE
import { useWatch } from "react-hook-form";
const burningManBefore = useWatch({ control: form.control, name: "burning_man_before" });

// AFTER
const burningManBefore = useStore(form.store, (s) => s.values.burning_man_before);
```

### trigger() to form.validate()

```typescript
// BEFORE (per-step validation in wizard)
const isValid = await form.trigger(); // validates all fields

// AFTER
const errors = await form.validate("submit");
const isValid = errors.length === 0;
```

For per-step validation with Zod schemas:
```typescript
// Validate only specific fields for the current step
const stepFields = ["first_name", "last_name", "email", "phone"];
const errors = await Promise.all(
  stepFields.map((field) => form.validateField(field, "submit"))
);
const isValid = errors.flat().length === 0;
```

### handleSubmit to form onSubmit

```typescript
// BEFORE
<form onSubmit={form.handleSubmit(onSubmit)}>

// AFTER
<form onSubmit={(e) => { e.preventDefault(); form.handleSubmit(); }}>
// or use form.Subscribe for button disable:
<form.Subscribe selector={(s) => s.isSubmitting}>
  {(isSubmitting) => <button disabled={isSubmitting}>Submit</button>}
</form.Subscribe>
```

### Nested Objects (social_media.instagram)

```typescript
// BEFORE
<input {...form.register("social_media.instagram")} />

// AFTER
<form.Field name="social_media.instagram">
  {({ field }) => (
    <input value={field.state.value}
           onChange={(e) => field.handleChange(e.target.value)} />
  )}
</form.Field>
```

**Dot notation works identically** — no changes needed in data structure.

### Array Fields (years_attended, dietary_restrictions)

```typescript
// BEFORE
const current = form.getValues("years_attended") || [];
if (isSelected) {
  form.setValue("years_attended", current.filter((y) => y !== year));
} else {
  form.setValue("years_attended", [...current, year].sort());
}

// AFTER — option A: use pushFieldValue/removeFieldValue
form.pushFieldValue("years_attended", year);
form.removeFieldValue("years_attended", index);

// AFTER — option B: use setFieldValue (closest to current pattern)
const current = form.getFieldValue("years_attended") || [];
if (isSelected) {
  form.setFieldValue("years_attended", current.filter((y: number) => y !== year));
} else {
  form.setFieldValue("years_attended", [...current, year].sort());
}
```

**Recommendation**: Use option B for migration simplicity — it's the smallest diff.

---

## Zod Integration

### Package
```bash
pnpm add @tanstack/zod-form-adapter
```

### Form-Level Validation (application wizard)
```typescript
import { zodValidator } from "@tanstack/zod-form-adapter";

const form = useForm({
  defaultValues: { ... },
  validators: {
    onSubmit: zodValidator(applicationSchema),
  },
});
```

### Per-Field Validation
```typescript
<form.Field
  name="email"
  validators={{
    onChange: zodValidator(z.string().email("Invalid email")),
  }}
>
  {({ field }) => <input ... />}
</form.Field>
```

### Per-Step Validation (wizard pattern)
```typescript
async function validateCurrentStep() {
  const stepSchema = [step0Schema, step1Schema, step2Schema, ...][currentStep];
  const result = stepSchema.safeParse(form.state.values);
  if (!result.success) {
    // Map Zod errors to form fields
    for (const issue of result.error.issues) {
      form.setFieldMeta(issue.path.join("."), (prev) => ({
        ...prev,
        errors: [issue.message],
      }));
    }
    return false;
  }
  return true;
}
```

---

## Known Limitations

1. **No built-in `isDirty`** — must track manually via `useStore` comparing current vs default values
2. **Field unmounting** doesn't clear errors — unmounted fields with validation errors still block submission
3. **`zodValidator` deprecation** — moving toward `standardSchemaValidator` (Zod 4 compatible)
4. **Smaller community** — fewer Stack Overflow answers and tutorials vs react-hook-form
5. **More verbose** — `<form.Field>` wrapper is more code than `register()` spread

---

## Migration Plan

### Phase 1: Profile Form (highest value, most complex)
- **Why first**: Largest form (60 fields), most `watch()` calls, directly affected by React 19 checkbox bug
- **Effort**: 5 SP
- **Card**: #268

### Phase 2: Application Wizard (parallel track)
- **Why**: Fixes the documented React 19 `watch()` bug with checkboxes
- **Effort**: 3 SP
- **Card**: #269

### Phase 3: Admin Profile Editor (depends on Phase 1)
- **Why**: Wrapper around ProfileForm, minimal changes needed
- **Effort**: 1 SP
- **Card**: #270

### Phase 4: Remove react-hook-form (depends on all above)
- **Effort**: 1 SP
- **Card**: #271

**Total**: 10 SP across 4 cards (spike was 1 SP)

---

## Conclusion

**Proceed with migration.** Key reasons:
1. **React 19 compatibility** — documented `watch()` bug with checkboxes affects both profile form and application wizard
2. **Granular reactivity** — `useStore()` selectors are more performant than `watch()` for the 12+ conditional rendering paths in profile form
3. **Better array APIs** — `pushFieldValue`/`removeFieldValue` are cleaner than the current `getValues`/`setValue` pattern
4. **Unified field API** — `form.Field` replaces both `register()` and `Controller`, simplifying the mental model

The migration is mechanical (API mapping is 1:1) but the surface area is large. Follow the phased plan above.
