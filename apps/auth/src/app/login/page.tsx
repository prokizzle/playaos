import { NeutralAuthForm } from "../_neutral-auth-form";

interface NeutralLoginPageProps {
  searchParams: Promise<{ return_to?: string }>;
}

export default async function NeutralLoginPage({ searchParams }: NeutralLoginPageProps) {
  const sp = await searchParams;
  return (
    <div className="mx-auto mt-12 flex max-w-md flex-col items-center gap-6">
      <NeutralAuthForm defaultView="sign-in" returnTo={sp.return_to ?? null} />
    </div>
  );
}
