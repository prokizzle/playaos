// Simulate iOS Keychain behavior: kSecAttrAccessible is a search filter,
// so items stored with one accessibility level aren't returned when querying
// with a different level. We use separate Maps to model this.
export const AFTER_FIRST_UNLOCK = 'AfterFirstUnlock';

const stores = new Map<string | undefined, Map<string, string>>();

function storeFor(accessibility: string | undefined): Map<string, string> {
  if (!stores.has(accessibility)) stores.set(accessibility, new Map());
  return stores.get(accessibility)!;
}

export async function getItemAsync(
  key: string,
  options?: { keychainAccessible?: string }
): Promise<string | null> {
  return storeFor(options?.keychainAccessible).get(key) ?? null;
}

export async function setItemAsync(
  key: string,
  value: string,
  options?: { keychainAccessible?: string }
): Promise<void> {
  storeFor(options?.keychainAccessible).set(key, value);
}

export async function deleteItemAsync(
  key: string,
  options?: { keychainAccessible?: string }
): Promise<void> {
  storeFor(options?.keychainAccessible).delete(key);
}

export function __reset(): void {
  stores.clear();
}
