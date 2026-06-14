import type { SimpleIcon } from "simple-icons";

interface SocialIconProps {
  icon: SimpleIcon;
  className?: string;
  /** Set to true when the icon is used standalone (not inside a labeled button). */
  standalone?: boolean;
}

export function SocialIcon({ icon, className = "size-4", standalone = false }: SocialIconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill="currentColor"
      aria-hidden={!standalone}
      role={standalone ? "img" : undefined}
      aria-label={standalone ? icon.title : undefined}
      focusable="false"
    >
      <path d={icon.path} />
    </svg>
  );
}
