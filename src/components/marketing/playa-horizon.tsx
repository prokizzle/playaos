/**
 * Abstract Black Rock City-style skyline silhouette for the hero foreground:
 * shade structures, an RV, geodesic domes, scaffolding, and flags. Deliberately
 * generic — evokes the playa without using any Burning Man Project marks.
 */
export function PlayaHorizon({ className }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 1440 220"
      fill="currentColor"
      preserveAspectRatio="xMidYMax slice"
      className={className}
      aria-hidden="true"
    >
      {/* far dune ridge */}
      <path d="M0 188 Q360 168 720 184 T1440 178 V220 H0 Z" opacity="0.55" />

      {/* left geodesic dome */}
      <path d="M150 188a60 38 0 0 1 120 0Z" />
      {/* dome strut hints (subtractive look via thin lines in glow color handled by gradient behind) */}

      {/* RV + tow vehicle */}
      <path d="M330 150h150a8 8 0 0 1 8 8v30H322v-22a16 16 0 0 1 8-16Z" />
      <path d="M489 168h34l14 14v6h-48Z" />
      <circle cx="360" cy="190" r="9" />
      <circle cx="452" cy="190" r="9" />

      {/* shade structure / carport */}
      <path d="M600 132l140 26v6H600Z" />
      <rect x="600" y="158" width="5" height="30" />
      <rect x="735" y="160" width="5" height="28" />

      {/* center scaffold tower */}
      <path d="M812 96h10l8 92h-26Z" />
      <rect x="806" y="120" width="34" height="4" />
      <rect x="809" y="150" width="28" height="4" />

      {/* flags on poles */}
      <rect x="905" y="118" width="3" height="70" />
      <path d="M908 120l34 9-34 9Z" />
      <rect x="958" y="128" width="3" height="60" />
      <path d="M961 130l26 7-26 7Z" />

      {/* shiftpod cluster */}
      <path d="M1040 158l34-26 34 26v30h-68Z" />
      <path d="M1108 162l26-18 26 18v26h-52Z" opacity="0.9" />

      {/* right dome + mast */}
      <path d="M1230 188a52 34 0 0 1 104 0Z" />
      <rect x="1356" y="104" width="3" height="84" />
      <circle cx="1358" cy="104" r="6" />

      {/* near dune */}
      <path d="M0 200 Q420 186 860 198 T1440 196 V220 H0 Z" />
    </svg>
  );
}
