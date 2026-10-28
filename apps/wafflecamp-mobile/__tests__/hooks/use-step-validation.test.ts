import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { useStepValidation } from '@/hooks/use-step-validation';

describe('useStepValidation', () => {
  const schema = z.object({
    name: z.string().min(1, 'Name required'),
    age: z.number().min(18, 'Must be 18'),
  });

  it('returns canAdvance: true when data passes', () => {
    const { result } = renderHook(() => useStepValidation(schema, { name: 'Nick', age: 30 }));
    expect(result.current.canAdvance).toBe(true);
    expect(result.current.errors).toEqual({});
    expect(result.current.firstError).toBeUndefined();
  });
  it('returns errors when data fails', () => {
    const { result } = renderHook(() => useStepValidation(schema, { name: '', age: 17 }));
    expect(result.current.canAdvance).toBe(false);
    expect(result.current.errors).toEqual({ name: 'Name required', age: 'Must be 18' });
  });
  it('firstError matches first failing field in declaration order', () => {
    const { result } = renderHook(() => useStepValidation(schema, { name: '', age: 17 }));
    expect(result.current.firstError).toBe('Name required');
  });
  it('validate() returns current canAdvance', () => {
    const { result } = renderHook(() => useStepValidation(schema, { name: 'Nick', age: 30 }));
    expect(result.current.validate()).toBe(true);
  });

  it('uses _root key for root-level refinement errors', () => {
    const rootSchema = z.object({ x: z.number() }).refine(() => false, { message: 'Root error' });
    const { result } = renderHook(() => useStepValidation(rootSchema, { x: 1 }));
    expect(result.current.canAdvance).toBe(false);
    expect(result.current.errors['_root']).toBe('Root error');
    expect(result.current.firstError).toBe('Root error');
  });

  it('keeps only first message per path when multiple issues share the same path', () => {
    // both issues fire for 'ab' (length < 3 and val === 'ab') so dedup is exercised
    const multiSchema = z.object({ val: z.string() }).superRefine((d, ctx) => {
      if (d.val.length < 3) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['val'], message: 'Too short' });
      }
      if (d.val === 'ab') {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['val'], message: 'Cannot be ab' });
      }
    });
    const { result } = renderHook(() => useStepValidation(multiSchema, { val: 'ab' }));
    expect(result.current.errors['val']).toBe('Too short');
  });
});
