import { CheckCircle } from "lucide-react";

import { OneSignalSubscribe } from "@/components/onesignal-subscribe";

export default function SubmittedPage() {
  return (
    <div className="w-full max-w-md sm:max-w-lg" data-theme-preset="waffles">
      <div className="mockup-window border border-base-300 bg-base-100 shadow-lg">
        <div className="space-y-6 bg-white px-6 py-8 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-green-100">
            <CheckCircle className="h-6 w-6 text-green-600" />
          </div>
          <div>
            <h1 className="font-semibold text-base-content text-xl">Application Submitted!</h1>
            <p className="text-base-content/60 text-sm">Thanks for applying to Waffles & House</p>
          </div>
          <div className="space-y-4 text-base-content/60 text-sm">
            <p>Our team will review your application and reach out to schedule an interview.</p>
            <p>You&apos;ll receive an email at the address you provided with next steps.</p>
          </div>
          <OneSignalSubscribe />
        </div>
      </div>
    </div>
  );
}
