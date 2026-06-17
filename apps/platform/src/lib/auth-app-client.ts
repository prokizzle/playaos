import { AUTH_APP_URL } from "./auth-app-url";

export interface InviteAuthAppUserInput {
  email: string;
  redirectTo?: string;
}

export async function inviteAuthAppUser(input: InviteAuthAppUserInput): Promise<{ userId: string; existed: boolean }> {
  const token = process.env.AUTH_ADMIN_API_TOKEN;
  if (!token) {
    throw new Error("AUTH_ADMIN_API_TOKEN is required to invite users");
  }
  const baseUrl = (process.env.AUTH_APP_INTERNAL_URL || AUTH_APP_URL).replace(/\/+$/, "");
  const response = await fetch(`${baseUrl}/api/admin/users/invite`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`Auth app user invite failed (${response.status}): ${detail}`);
  }
  return (await response.json()) as { userId: string; existed: boolean };
}
