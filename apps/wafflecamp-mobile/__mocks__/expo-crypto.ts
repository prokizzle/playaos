export const CryptoDigestAlgorithm = { MD5: 'MD5' } as const;

export async function digestStringAsync(
  _algorithm: string,
  data: string,
): Promise<string> {
  // Simple deterministic hex string for tests
  let hash = 0;
  for (let i = 0; i < data.length; i++) {
    hash = ((hash << 5) - hash + data.charCodeAt(i)) | 0;
  }
  return Math.abs(hash).toString(16).padStart(32, '0');
}
