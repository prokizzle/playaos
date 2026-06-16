import { handleSsoCallback } from "@/lib/sso-exchange";

export async function GET(request: Request): Promise<Response> {
  return handleSsoCallback(request, "/login/complete", "/login");
}
