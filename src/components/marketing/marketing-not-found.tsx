import Link from "next/link";

export function MarketingNotFound() {
  return (
    <section className="flex min-h-[60vh] items-center justify-center px-4 py-20">
      <div className="text-center">
        <p className="font-extrabold text-6xl text-primary">404</p>
        <h1 className="mt-4 font-bold text-2xl sm:text-3xl">Page not found</h1>
        <p className="mt-3 text-base-content/70">The page you are looking for does not exist or has been moved.</p>
        <Link href="/" className="btn btn-primary mt-8">
          Back to Home
        </Link>
      </div>
    </section>
  );
}
