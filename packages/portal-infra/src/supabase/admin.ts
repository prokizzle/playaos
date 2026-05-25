export function buildSupabaseUserMetadata(firstName: string, lastName: string) {
  const name = `${firstName} ${lastName}`.trim();
  return {
    first_name: firstName || undefined,
    last_name: lastName || undefined,
    name: name || undefined,
  };
}

export function isDuplicateSupabaseUserError(error: { message?: string } | null | undefined) {
  const message = error?.message?.toLowerCase() ?? "";
  return message.includes("already") || message.includes("registered") || message.includes("exists");
}
