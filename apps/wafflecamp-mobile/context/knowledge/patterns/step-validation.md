# Pattern: Step-local validation

## Description
Give each application step its own schema and derive canAdvance plus field errors through useStepValidation.

## When to Use
Editing application requirements or adding a step-local validation rule.

## Pattern
Keep the schema beside its step. safeParse the current form data, retain the first issue per field path, and expose the first message for guidance. Drafts may be partially filled; draft error classification is separate from the gate for advancing.

## Example
Excerpt from [components/applicant/application/step-story.schema.ts](../../../components/applicant/application/step-story.schema.ts):

```typescript
import { z } from 'zod';

export const stepStorySchema = z.object({
  aboutYourself: z.string().trim().min(50, 'Continue once you have added at least 50 characters'),
});

export type StepStoryData = z.infer<typeof stepStorySchema>;
```

Excerpt from [hooks/use-step-validation.ts](../../../hooks/use-step-validation.ts):

```typescript
  const { canAdvance, errors, firstError } = useMemo(() => {
    const parsed = schema.safeParse(formData);
    if (parsed.success) return { canAdvance: true as const, errors: {}, firstError: undefined };
    const errs: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const path = issue.path.join('.') || '_root';
      if (!(path in errs)) errs[path] = issue.message;
    }
    const firstKey = parsed.error.issues[0]?.path.join('.') || '_root';
    return { canAdvance: false as const, errors: errs, firstError: errs[firstKey] };
  }, [schema, formData]);
```

## Files Using This Pattern
- [components/applicant/application/step-story.schema.ts](../../../components/applicant/application/step-story.schema.ts)
- [components/applicant/application/step-basics.schema.ts](../../../components/applicant/application/step-basics.schema.ts)
- [hooks/use-step-validation.ts](../../../hooks/use-step-validation.ts)
- [hooks/use-auto-save-draft.ts](../../../hooks/use-auto-save-draft.ts)

## Related
- [Decision: Application wizard and city input](../../decisions/004-application-and-city-input.md)
- [Feature: Camp applications](../../intent/feature-applications.md)

## Status
- **Created:** 2026-10-09 (Phase: Learn)
- **Status:** Active
- **Note:** Examples are verbatim excerpts of the existing source, not new implementations.
