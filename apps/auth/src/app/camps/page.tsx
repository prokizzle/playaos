import Link from "next/link";
import { redirect } from "next/navigation";

import { Button, Card } from "@playaos/ui-kit";

import { campHostUrl, marketingAppUrl, platformAppUrl } from "@/lib/host-url";
import { resolveDirectLoginDestination } from "@/lib/post-auth-destination";
import { getSupabaseUser } from "@/lib/supabase/server";

export default async function CampsPage() {
  const user = await getSupabaseUser();
  if (!user) redirect("/login");

  const destination = await resolveDirectLoginDestination(user.id);
  if (destination.type === "dashboard") {
    const dashboardUrl = marketingAppUrl("/dashboard");
    if (dashboardUrl) redirect(dashboardUrl);
    throw new Error("Invalid NEXT_PUBLIC_BASE_DOMAIN; refusing dashboard redirect");
  }
  if (destination.type === "platform") {
    const platformUrl = platformAppUrl("/");
    if (platformUrl) redirect(platformUrl);
    throw new Error("Invalid NEXT_PUBLIC_BASE_DOMAIN; refusing platform redirect");
  }
  if (destination.type === "camp") {
    const campUrl = campHostUrl(destination.camp.slug, "/");
    if (campUrl) redirect(campUrl);
    throw new Error("Invalid NEXT_PUBLIC_BASE_DOMAIN; refusing camp redirect");
  }

  const camps = destination.type === "chooser" ? destination.camps : [];

  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center px-4 py-12">
      <Card className="shadow-xl" bodyClassName="gap-4">
        <h1 className="font-semibold text-2xl">Choose a camp</h1>
        <p className="text-base-content/60 text-sm">Select the camp portal you want to open.</p>
        {camps.length === 0 ? (
          <div className="alert alert-info text-sm">No camp accounts are linked to this PlayaOS account yet.</div>
        ) : (
          <div className="grid gap-2">
            {camps.map((camp) => {
              const href = campHostUrl(camp.slug, "/");
              return href ? (
                <Button key={camp.orgId} asChild variant="outline" className="justify-start">
                  <Link href={href}>{camp.name}</Link>
                </Button>
              ) : (
                <Button key={camp.orgId} variant="outline" className="justify-start" disabled>
                  {camp.name}
                </Button>
              );
            })}
          </div>
        )}
      </Card>
    </main>
  );
}
