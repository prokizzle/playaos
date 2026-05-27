import { NeutralAuthForm } from "../_neutral-auth-form";

interface NeutralLoginPageProps {
  searchParams: Promise<{ return_to?: string }>;
}

export default async function NeutralLoginPage({ searchParams }: NeutralLoginPageProps) {
  const sp = await searchParams;
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-8 px-4 py-12">
      <span className="font-display text-base-content/55 text-sm uppercase tracking-[0.35em]">PlayaOS</span>
      <NeutralAuthForm defaultView="sign-in" returnTo={sp.return_to ?? null} />
    </div>
  );
}
