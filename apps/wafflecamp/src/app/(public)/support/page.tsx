import Link from "next/link";

import type { Metadata } from "next";

import { submitSupportRequest } from "./actions";
import { SupportForm } from "./support-form";

export const metadata: Metadata = {
  title: "Support | Waffles & House",
  description: "Get help with the Wafflecamp mobile app and Waffles & House member portal.",
};

export default function SupportPage() {
  return (
    <div className="w-full max-w-3xl">
      <div className="prose prose-sm mb-6">
        <h1>Wafflecamp Support</h1>
        <p>
          Need help with the Wafflecamp mobile app or Waffles &amp; House member portal? Send a support request or email
          us directly at <a href="mailto:info@wafflecamp.com">info@wafflecamp.com</a>.
        </p>
        <p className="text-base-content/60">We usually respond within 1-2 business days.</p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_18rem]">
        <section className="card bg-base-100 shadow">
          <div className="card-body">
            <h2 className="card-title text-xl">Contact Support</h2>
            <SupportForm actions={{ submitSupportRequest }} />
          </div>
        </section>

        <aside className="flex flex-col gap-4">
          <section className="card bg-base-100 shadow">
            <div className="card-body">
              <h2 className="card-title text-base">Include</h2>
              <ul className="list-disc space-y-2 pl-5 text-sm">
                <li>The email address you use for Wafflecamp</li>
                <li>Your device type and app version</li>
                <li>A short description of what happened</li>
                <li>A screenshot, if helpful</li>
              </ul>
            </div>
          </section>

          <section className="card bg-base-100 shadow">
            <div className="card-body">
              <h2 className="card-title text-base">Useful Links</h2>
              <div className="flex flex-col gap-2 text-sm">
                <Link href="/delete-account" className="link">
                  Delete account or data
                </Link>
                <Link href="/privacy" className="link">
                  Privacy Policy
                </Link>
                <Link href="/terms" className="link">
                  Terms of Service
                </Link>
              </div>
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
