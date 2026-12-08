/** Seite mit waagerechtem Doppelpfeil: „auf Seitenbreite zoomen“ (nicht mit dem Vollbild-Symbol zu verwechseln) */
export function PageWidthIcon({ size = 19 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M2.5 3.5 V20.5 M21.5 3.5 V20.5" />
      <path d="M6 12 H18 M9 8.8 L5.8 12 L9 15.2 M15 8.8 L18.2 12 L15 15.2" />
    </svg>
  );
}
