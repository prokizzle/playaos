import Image from "next/image";

interface MarketingLogoProps {
  className?: string;
  priority?: boolean;
  sizes?: string;
}

export function MarketingLogo({ className, priority = false, sizes = "32px" }: MarketingLogoProps) {
  return (
    <span className={`marketing-logo ${className ?? ""}`} aria-hidden="true">
      <Image src="/icon-512.png" alt="" fill sizes={sizes} className="marketing-logo-image" priority={priority} />
    </span>
  );
}
