export function isPermanentEmailFailure(error: string | null | undefined): boolean {
  const match = error?.match(/\bResend\s+(\d{3})\b/);
  if (!match) return false;

  const status = Number(match[1]);
  return status >= 400 && status < 500 && status !== 429;
}
