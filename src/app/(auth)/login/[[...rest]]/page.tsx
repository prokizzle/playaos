import { headers } from "next/headers";

import { SignIn } from "@clerk/nextjs";

const BASE_DOMAIN = process.env.NEXT_PUBLIC_BASE_DOMAIN ?? "playaos.app";

export default async function LoginPage() {
  const hdrs = await headers();
  const host = (hdrs.get("host") ?? "").split(":")[0];

  // Platform console (app.*), marketing site (base/www), local dev → platform dashboard
  // Portal subdomain / custom domain → portal admin dashboard
  const isPlatform =
    host === `app.${BASE_DOMAIN}` ||
    host === BASE_DOMAIN ||
    host === `www.${BASE_DOMAIN}` ||
    host === "localhost" ||
    host === `local.${BASE_DOMAIN}`;
  const fallbackRedirectUrl = isPlatform ? "/dashboard" : "/admin/dashboard";

  return (
    <div className="flex min-h-screen items-center justify-center">
      <SignIn
        fallbackRedirectUrl={fallbackRedirectUrl}
        appearance={{
          elements: {
            rootBox: "mx-auto",
            card: "shadow-lg",
          },
        }}
      />
    </div>
  );
}
