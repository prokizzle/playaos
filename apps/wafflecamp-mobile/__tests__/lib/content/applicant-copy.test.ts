import { describe, expect, it } from 'vitest';
import {
  AUTOSAVE_LABELS,
  DISABLED_REASONS,
  HEADER_MENU,
  PROGRESS_LABELS,
  SAVE_FAILED_MSG,
  STEP_COPY,
  SUBMIT_FAILED_MSG,
} from '@/lib/content/applicant-copy';

describe('applicant-copy', () => {
  it('STEP_COPY has all 6 step entries', () => {
    expect(STEP_COPY.basics.title).toContain('basics');
    expect(STEP_COPY.story.title).toContain('story');
    expect(STEP_COPY.background.title).toBeDefined();
    expect(STEP_COPY.camp.title).toBeDefined();
    expect(STEP_COPY.contribute.title).toBeDefined();
    expect(STEP_COPY.review.submit).toContain('Send');
  });
  it('essayTooShort returns templated message including char count', () => {
    expect(DISABLED_REASONS.essayTooShort(32)).toContain('32');
    expect(DISABLED_REASONS.essayTooShort(32)).toContain('50 characters');
    expect(DISABLED_REASONS.essayTooShort(0)).toContain('0');
  });
  it('PROGRESS_LABELS.total matches the 6-step model', () => {
    expect(PROGRESS_LABELS.total).toBe(6);
  });
  it('HEADER_MENU exposes save/signOut/deleteDraft', () => {
    expect(HEADER_MENU.saveAndExit).toBeTruthy();
    expect(HEADER_MENU.signOut).toBeTruthy();
    expect(HEADER_MENU.deleteDraft).toBeTruthy();
  });
  it('AUTOSAVE_LABELS covers idle/saving/saved/error', () => {
    expect(AUTOSAVE_LABELS.idle).toBe('');
    expect(AUTOSAVE_LABELS.saving).toBeTruthy();
    expect(AUTOSAVE_LABELS.saved).toBeTruthy();
    expect(AUTOSAVE_LABELS.error).toBeTruthy();
  });
  it('error/empty messages exist', () => {
    expect(SUBMIT_FAILED_MSG.length).toBeGreaterThan(0);
    expect(SAVE_FAILED_MSG.length).toBeGreaterThan(0);
  });
});
