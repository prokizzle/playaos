import Image from "next/image";
import Link from "next/link";

import { ExternalLink } from "lucide-react";
import { FaFacebook, FaInstagram, FaTiktok, FaXTwitter, FaYoutube } from "react-icons/fa6";

import type { SiteSettings } from "@/lib/sanity/types";

import { AppStoreBadges } from "./app-store-badges";

const SOCIAL_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  instagram: FaInstagram,
  facebook: FaFacebook,
  twitter: FaXTwitter,
  x: FaXTwitter,
  youtube: FaYoutube,
  tiktok: FaTiktok,
};

interface MarketingFooterProps {
  settings: SiteSettings | null;
  isLoggedIn?: boolean;
}

export function MarketingFooter({ settings, isLoggedIn }: MarketingFooterProps) {
  const footerText = settings?.footerText ?? `${new Date().getFullYear()} Waffles & House. All rights reserved.`;
  const socialLinks = settings?.socialLinks ?? [];

  return (
    <footer className="border-base-300 border-t bg-neutral text-neutral-content">
      <div className="mx-auto max-w-7xl px-6 py-16">
        <div className="grid gap-12 md:grid-cols-3">
          <div>
            <Link href="/" className="mb-4 flex items-center gap-3">
              <Image
                src="/images/marketing/logo-small.png"
                alt="Waffles & House logo"
                width={48}
                height={48}
                className="h-12 w-12"
              />
              <span className="font-bold text-xl">Waffles & House</span>
            </Link>
            <p className="max-w-xs text-neutral-content/60 text-sm leading-relaxed">
              A vibrant Burning Man theme camp celebrating self-expression, creativity, connection, waffles, and house
              music.
            </p>
          </div>

          <div>
            <h3 className="mb-4 font-bold text-primary text-sm uppercase tracking-widest">Links</h3>
            <ul className="space-y-2">
              <li>
                <Link
                  href="/about"
                  className="text-neutral-content/70 text-sm transition-colors duration-200 hover:text-primary"
                >
                  About Us
                </Link>
              </li>
              <li>
                <Link
                  href="/events"
                  className="text-neutral-content/70 text-sm transition-colors duration-200 hover:text-primary"
                >
                  WaffOlympics
                </Link>
              </li>
              <li>
                <Link
                  href="/gallery"
                  className="text-neutral-content/70 text-sm transition-colors duration-200 hover:text-primary"
                >
                  Gallery
                </Link>
              </li>
              <li>
                <Link
                  href="/join"
                  className="text-neutral-content/70 text-sm transition-colors duration-200 hover:text-primary"
                >
                  Join Us
                </Link>
              </li>
              <li>
                <Link
                  href={isLoggedIn ? "/member/dashboard" : "/login"}
                  className="text-neutral-content/70 text-sm transition-colors duration-200 hover:text-primary"
                >
                  {isLoggedIn ? "Member dashboard" : "Member Login"}
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h3 className="mb-4 font-bold text-primary text-sm uppercase tracking-widest">Connect</h3>
            {socialLinks.length > 0 && (
              <div className="mb-6 flex gap-3">
                {socialLinks.map((link) => {
                  const Icon = SOCIAL_ICONS[link.platform.toLowerCase()] ?? ExternalLink;
                  return (
                    <a
                      key={link._key}
                      href={link.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex h-10 w-10 items-center justify-center bg-neutral-content/10 transition-colors duration-200 hover:bg-primary hover:text-primary-content"
                      aria-label={link.platform}
                    >
                      <Icon className="h-5 w-5" />
                    </a>
                  );
                })}
              </div>
            )}
            <p className="mb-6 text-neutral-content/60 text-sm">info@wafflecamp.com</p>
            <h3 className="mb-3 font-bold text-primary text-sm uppercase tracking-widest">Get the App</h3>
            <AppStoreBadges className="flex flex-col gap-2" />
          </div>
        </div>

        <div className="mt-12 flex flex-col items-center gap-4 border-neutral-content/10 border-t pt-8 md:flex-row md:justify-between">
          <div className="text-center md:text-left">
            <p className="text-neutral-content/40 text-xs">{footerText}</p>
            <p className="mt-1 text-neutral-content/30 text-xs">
              Waffles & House is a project of Big Imagination Foundation, a 501(c)(3) nonprofit organization.
            </p>
          </div>
          <div className="flex gap-6 text-xs">
            <Link
              href="/terms"
              className="text-neutral-content/40 transition-colors duration-200 hover:text-neutral-content"
            >
              Terms
            </Link>
            <Link
              href="/privacy"
              className="text-neutral-content/40 transition-colors duration-200 hover:text-neutral-content"
            >
              Privacy
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
