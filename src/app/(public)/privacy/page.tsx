import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description: "Example privacy policy for a PlayaOS camp site.",
};

export default function PrivacyPage() {
  return (
    <div className="prose prose-sm max-w-3xl">
      <h1>Privacy Policy</h1>
      <p>Example privacy policy for a PlayaOS camp site. Replace with a privacy policy reviewed for your camp.</p>
    </div>
  );
}
