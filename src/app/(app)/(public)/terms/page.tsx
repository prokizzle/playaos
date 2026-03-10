import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Terms of Service",
  description: "Example terms of service for a PlayaOS camp site.",
};

export default function TermsPage() {
  return (
    <div className="prose prose-sm max-w-3xl">
      <h1>Terms of Service</h1>
      <p>Example terms of service for a PlayaOS camp site. Replace with terms reviewed for your camp.</p>
    </div>
  );
}
