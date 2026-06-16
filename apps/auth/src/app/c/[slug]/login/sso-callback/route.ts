import { handleSsoCallback } from "@/lib/sso-exchange";

export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }): Promise<Response> {
  const { slug } = await params;
  return handleSsoCallback(request, `/c/${slug}/login/complete`, `/c/${slug}/login`);
}
