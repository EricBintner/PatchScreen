/**
 * The CTA button group: equal-width buttons, primary first. Three across where the column is wide
 * enough; in a narrower column the primary takes the first row and the two secondaries share the
 * second. Sizing lives in `.cta-row` (index.css), so callers pass only the button colour class.
 */
export function CtaRow({ children, className = '' }) {
  return (
    <div className={`cta-group ${className}`}>
      <div className="cta-row">{children}</div>
    </div>
  );
}
