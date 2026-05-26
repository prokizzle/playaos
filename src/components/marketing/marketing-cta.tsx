"use client";

import Link from "next/link";

import { Button } from "@playaos/ui-kit";

export interface MarketingCtaProps {
  appUrl: string;
}

export function MarketingCta({ appUrl }: MarketingCtaProps) {
  return (
    <section className="px-4 py-20 lg:px-8">
      <div className="mx-auto max-w-3xl text-center">
        <div className="rounded-2xl bg-primary px-8 py-16 text-primary-content shadow-xl">
          <h2 className="font-bold text-3xl sm:text-4xl">Ready to simplify your camp?</h2>
          <p className="mx-auto mt-4 max-w-xl text-lg opacity-90">
            Join camps already using PlayaOS to manage their operations. Get started in minutes, not days.
          </p>
          <div className="mt-8 flex flex-col items-center justify-center gap-4 sm:flex-row">
            <Button
              asChild
              size="lg"
              className="border-2 border-primary-content bg-primary-content text-primary hover:bg-transparent hover:text-primary-content"
            >
              <a href={`${appUrl}/login`}>Start Free</a>
            </Button>
            <Button
              asChild
              variant="outline"
              size="lg"
              className="border-primary-content text-primary-content hover:bg-primary-content hover:text-primary"
            >
              <Link href="/features">Learn More</Link>
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}
