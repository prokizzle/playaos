import { SupabaseSsoCallback } from "../../../../supabase-sso-callback";

export default async function SSOCallbackPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <SupabaseSsoCallback completePath={`/c/${slug}/login/complete`} />;
}
