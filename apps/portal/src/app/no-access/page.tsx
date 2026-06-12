import Link from "next/link";

export default function NoAccessPage() {
  return (
    <div className="flex min-h-screen items-center justify-center p-8">
      <div className="max-w-md space-y-4 text-center">
        <h1 className="font-bold text-2xl">Not a member of this camp</h1>
        <p className="text-base-content/60">
          Your account doesn't have access to this camp portal. Contact the camp admin if you think this is a mistake.
        </p>
        <Link href="/login" className="btn btn-primary">
          Sign in with a different account
        </Link>
      </div>
    </div>
  );
}
