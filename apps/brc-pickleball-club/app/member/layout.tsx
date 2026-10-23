// app/member/layout.tsx
import { redirect } from "next/navigation";
import { MemberShellLayout } from "@playaos/ui-default";
import { getMemberSession } from "@/lib/playaos/session";
import { playaos } from "@/lib/playaos/client";
import { MemberNav } from "./_components/MemberNav";
import { UserMenuDropdown } from "./_components/UserMenuDropdown";

export const metadata = {
  title: "BRC Member",
  robots: { index: false, follow: false },
};

export default async function MemberLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const ctx = await getMemberSession();
  if (!ctx) redirect("/sign-in?return_to=/member");

  const member = await playaos.members.get(ctx.claims.profileId).catch(() => null);
  const displayName =
    member?.name ||
    [member?.firstName, member?.lastName].filter(Boolean).join(" ").trim() ||
    ctx.claims.email ||
    ctx.claims.name ||
    ctx.claims.profileId;

  // Scope the DaisyUI `brc` theme to this subtree only via `data-theme`.
  // Marketing pages never set this attribute, so the theme can't bleed out.
  return (
    <div data-theme="brc" className="min-h-screen bg-base-100 text-base-content">
      <MemberShellLayout
        navbarLogo={
          <span className="font-display text-lg uppercase tracking-tight text-primary">
            BRC
          </span>
        }
        sidebarLogo={
          <span className="font-display text-2xl uppercase tracking-tight text-primary">
            BRC Pickleball
          </span>
        }
        profileName={displayName}
        userMenuSlot={<UserMenuDropdown name={displayName} />}
        nav={<MemberNav />}
      >
        {children}
      </MemberShellLayout>
    </div>
  );
}
