import { SupabaseSsoCallback } from "../../supabase-sso-callback";

export default function SSOCallbackPage() {
  return <SupabaseSsoCallback completePath="/login/complete" />;
}
