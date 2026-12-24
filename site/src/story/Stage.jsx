/**
 * An actor is laid out ONCE at its native size, centred on the stage by margins (not
 * Tailwind translate, which would fight GSAP's transform), and only ever transformed.
 */
function Actor({ name, native, className = '', satellite = false, children }) {
  return (
    <div
      data-actor={name}
      {...(satellite ? { 'data-satellite': '' } : {})}
      className={`absolute left-1/2 top-1/2 will-change-transform ${className}`}
      style={{ width: native.w, height: native.h, marginLeft: -native.w / 2, marginTop: -native.h / 2 }}
      aria-hidden="true"
    >
      {children}
    </div>
  );
}

/**
 * The chapter's actors in declared order — DOM order is z-order — with satellites after the
 * hosts, so a docked satellite always draws over the screen it sits in (the host renders an
 * empty `data-slot` where it lands; nothing is drawn twice).
 */
export function Stage({ chapter }) {
  const hosts = chapter.actors.filter((a) => !a.satellite);
  const satellites = chapter.actors.filter((a) => a.satellite);
  return (
    <>
      {[...hosts, ...satellites].map((a) => (
        <Actor key={a.name} name={a.name} native={a.native} className={a.className} satellite={!!a.satellite}>
          {a.render()}
        </Actor>
      ))}
    </>
  );
}
