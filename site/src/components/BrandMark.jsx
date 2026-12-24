/**
 * Placeholder logo — dotless B6 ("Continuous Unbroken Monoline: Frame-Into-Wave").
 * Swap final SVG paths here once the dedicated logo session completes.
 * See docs/BRAND-AND-LOGO-HANDOFF.md.
 */
export function BrandMark({ className = 'w-7 h-7', showTicks = true, title }) {
  return (
    <svg
      viewBox="0 0 128 128"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      {showTicks && (
        <g data-mark-ticks="" stroke="currentColor" strokeWidth="2.5" strokeLinecap="square" opacity="0.55">
          <path d="M10 22V10H22" />
          <path d="M106 10H118V22" />
          <path d="M118 106V118H106" />
          <path d="M22 118H10V106" />
        </g>
      )}
      {/* Single continuous monoline: bottom-left -> left -> top -> right -> curves into filter peak */}
      <path
        data-mark-wave=""
        d="M62 106 H34 C26 106 20 100 20 92 V34 C20 26 26 20 34 20 H94 C102 20 108 26 108 34 V93 C108 102 99 107 93 99 C87 91 81 67 74 51 C72.5 47.5 68.5 47.5 67 51 C61 65 55 83 37 83"
        stroke="currentColor"
        strokeWidth="6.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
