import { NeutralAuthForm } from "../_neutral-auth-form";

interface NeutralSignUpPageProps {
  searchParams: Promise<{ return_to?: string }>;
}

export default async function NeutralSignUpPage({ searchParams }: NeutralSignUpPageProps) {
  const sp = await searchParams;
  return (
    <div className="mx-auto mt-12 flex max-w-md flex-col items-center gap-6">
      <NeutralAuthForm defaultView="sign-up" returnTo={sp.return_to ?? null} />
    </div>
  );
}
