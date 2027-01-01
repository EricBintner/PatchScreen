import { createElement, useRef } from 'react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { headingTag } from './chapter';

gsap.registerPlugin(ScrollTrigger);

function Panel({ title, body, headingLevel, aspect = 4 / 3, children }) {
  return (
    <div className="stacked-panel flex flex-col gap-5">
      <div>
        {createElement(headingTag(headingLevel), { className: 'text-3xl font-semibold tracking-display leading-[1.1] text-ink mb-3 text-balance' }, title)}
        <p className="text-base sm:text-lg text-ink-secondary max-w-[66ch] text-pretty">{body}</p>
      </div>
      {/* On a phone the box takes the panel's own `aspect` so it hugs the picture; wider, 4:3.
          Capped on wide screens (the reduced-motion desktop case) so the box does not tower over
          its mockup, and to the viewport's height so a phone on its side sees the whole picture. */}
      <div
        className="w-full max-w-3xl mx-auto aspect-[var(--still-aspect)] sm:aspect-[4/3] max-h-[calc(100svh-var(--header-h)-2rem)] relative flex items-center justify-center"
        style={{ '--still-aspect': aspect }}
        aria-hidden="true"
      >
        {children}
      </div>
    </div>
  );
}

/**
 * The same chapter, one panel per stop, nothing pinned: `chapter.stackedHead` → `chapter.panels`
 * → `chapter.stackedTail`. Reduced motion renders it still. `headingLevel` (`h2` default, or
 * `h3`) is the panel titles' tag, the same option as `<Story>`.
 */
export function StackedChapter({ chapter, id, headingLevel = 'h2' }) {
  const container = useRef(null);

  useGSAP(() => {
    const mm = gsap.matchMedia();
    mm.add('(prefers-reduced-motion: no-preference)', () => {
      gsap.utils.toArray('.stacked-panel').forEach((panel) => {
        gsap.from(panel, { y: 24, opacity: 0, duration: 0.7, ease: 'power2.out', scrollTrigger: { trigger: panel, start: 'top 85%' } });
      });
    });
    mm.add('(prefers-reduced-motion: reduce)', () => {
      gsap.set('.stacked-panel', { opacity: 1, clearProps: 'transform' });
    });
  }, { scope: container });

  return (
    <div id={id ?? chapter.id} ref={container} className="flex flex-col gap-16 sm:gap-24 px-6 pt-24 sm:pt-28 pb-16 sm:pb-24 max-w-7xl mx-auto scroll-mt-[var(--header-h)]">
      {chapter.stackedHead?.()}
      {chapter.panels.map((p) => (
        <Panel key={p.id} title={p.title} body={p.body} headingLevel={headingLevel} aspect={p.aspect}>{p.render()}</Panel>
      ))}
      {chapter.stackedTail?.()}
    </div>
  );
}
