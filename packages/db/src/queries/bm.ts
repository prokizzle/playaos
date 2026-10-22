/** UTC camp-year default shared by packing; independent of the retired BM mirror. */
export function currentBmYear(now = new Date()): number {
  return now.getUTCFullYear();
}
