import Link from "next/link";

import { FaApple, FaGooglePlay } from "react-icons/fa6";

export const APP_STORE_URL = "https://apps.apple.com/us/app/waffles-house/id6758324453";
export const PLAY_STORE_URL = "https://play.google.com/store/apps/details?id=com.feelingmindful.wafflecamp";

interface AppStoreBadgesProps {
  className?: string;
}

export function AppStoreBadges({ className }: AppStoreBadgesProps) {
  return (
    <div className={className}>
      <Link
        href={APP_STORE_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="flex items-center gap-2.5 border border-neutral-content/20 bg-neutral-content/5 px-4 py-2.5 text-sm transition-colors duration-200 hover:bg-neutral-content/10"
        aria-label="Download on the App Store"
      >
        <FaApple className="h-5 w-5 shrink-0" />
        <div className="text-left leading-tight">
          <div className="text-neutral-content/50 text-xs">Download on the</div>
          <div className="font-semibold text-neutral-content">App Store</div>
        </div>
      </Link>

      <Link
        href={PLAY_STORE_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="flex items-center gap-2.5 border border-neutral-content/20 bg-neutral-content/5 px-4 py-2.5 text-sm transition-colors duration-200 hover:bg-neutral-content/10"
        aria-label="Get it on Google Play"
      >
        <FaGooglePlay className="h-5 w-5 shrink-0" />
        <div className="text-left leading-tight">
          <div className="text-neutral-content/50 text-xs">Get it on</div>
          <div className="font-semibold text-neutral-content">Google Play</div>
        </div>
      </Link>
    </div>
  );
}
