import { useCallback, useMemo } from 'react';
import type { z } from 'zod';

export interface StepValidationResult {
  canAdvance: boolean;
  errors: Record<string, string>;
  firstError: string | undefined;
  validate: () => boolean;
}

export function useStepValidation<S extends z.ZodTypeAny>(
  schema: S,
  formData: unknown,
): StepValidationResult {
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

  const validate = useCallback(() => canAdvance, [canAdvance]);
  return { canAdvance, errors, firstError, validate };
}
