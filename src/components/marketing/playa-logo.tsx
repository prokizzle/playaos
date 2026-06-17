export function PlayaLogo({ className }: { className?: string }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      {/* rays */}
      <g stroke="currentColor" strokeWidth="2" strokeLinecap="round">
        <line x1="12" y1="2" x2="12" y2="4.4" />
        <line x1="5.6" y1="4.2" x2="7.1" y2="6.2" />
        <line x1="18.4" y1="4.2" x2="16.9" y2="6.2" />
      </g>
      {/* sun half-disc rising over the horizon */}
      <path d="M5 15a7 7 0 0 1 14 0Z" fill="currentColor" />
      {/* horizon line */}
      <line x1="2" y1="15" x2="22" y2="15" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      {/* foreground dune */}
      <line
        x1="3.5"
        y1="19"
        x2="20.5"
        y2="19"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        opacity="0.5"
      />
    </svg>
  );
}
