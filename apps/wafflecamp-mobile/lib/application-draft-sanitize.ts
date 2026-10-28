import { validateBirthdayInput } from '@/lib/birthday';

const ENUM_FIELDS = ['howHeard', 'burningManBefore', 'shelterType', 'ticketStatus'] as const;

/**
 * Prepare an application draft payload before auto-save or submit.
 *
 * - Drops empty enum strings the API rejects.
 * - Drops blank homeCity.
 * - Sanitizes birthday: invalid server-side values (e.g. malformed drafts) would
 *   be re-sent as-is on every auto-save, creating a 400 error loop.
 */
export function stripEmptyApplicationDraftFields<T extends Record<string, unknown>>(obj: T): T {
  for (const key of ENUM_FIELDS) {
    if (obj[key] === '') {
      delete obj[key];
    }
  }

  const homeCity = obj.homeCity;
  if (typeof homeCity === 'string' && homeCity.trim() === '') {
    delete obj.homeCity;
  }

  const birthday = obj.birthday;
  if (typeof birthday === 'string') {
    const { value } = validateBirthdayInput(birthday);
    if (value === undefined) {
      delete obj.birthday;
    } else {
      (obj as Record<string, unknown>).birthday = value;
    }
  } else if (birthday === null || birthday === undefined) {
    delete obj.birthday;
  }

  return obj;
}
