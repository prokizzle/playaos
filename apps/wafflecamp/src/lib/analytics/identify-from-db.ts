/**
 * Analytics identify sync is intentionally disabled while no contact or event
 * destination is configured.
 */
export function identifyFromDb(_userId: string) {
  return undefined;
}

export async function identifyFromDbAsync(_userId: string): Promise<void> {
  return undefined;
}
