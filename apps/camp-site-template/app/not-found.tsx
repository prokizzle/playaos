import Link from "next/link";

export default function NotFound() {
  return (
    <div className="space-y-4 pt-10 text-center">
      <h1 className="text-4xl font-semibold">Page not found</h1>
      <p className="opacity-75">That page is not on this site.</p>
      <Link href="/" className="btn btn-primary">
        Back home
      </Link>
    </div>
  );
}
