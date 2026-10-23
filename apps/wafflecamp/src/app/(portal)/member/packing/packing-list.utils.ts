import { TRUNCATE_AT } from "./packing-list.constants";

export function getIsLongNote(notes: string | null): boolean {
  return notes !== null && notes.length > TRUNCATE_AT;
}
