import { CheckCircle } from "lucide-react";

export default function SubmittedPage() {
  return (
    <div className="w-full max-w-md sm:max-w-lg">
      <div className="rounded-2xl bg-white shadow-2xl ring-1 ring-amber-100">
        <div className="space-y-6 px-6 py-8 text-center sm:px-8">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-green-100">
            <CheckCircle className="h-7 w-7 text-green-600" />
          </div>
          <div>
            <h1 className="font-semibold text-base-content text-xl">Application Submitted!</h1>
            <p className="mt-1 text-base-content/60 text-sm">Thanks for applying to Waffles &amp; House</p>
          </div>
          <div className="space-y-3 text-base-content/60 text-sm">
            <p>Our team will review your application and reach out to schedule an interview.</p>
            <p>You&apos;ll receive an email at the address you provided with next steps.</p>
          </div>
        </div>
      </div>
    </div>
  );
}
