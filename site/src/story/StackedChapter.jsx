import { createElement, useRef } from 'react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { headingTag } from './chapter';

gsap.registerPlugin(ScrollTrigger);

function Panel({ title, body, headingLevel, children }) {
  return (
    <div className="stacked-panel flex flex-col gap-5">
      <div>
        {createElement(headingTag(headingLevel), { className: 'text-3xl font-semibold tracking-display leading-[1.1] text-ink mb-3 text-balance' }, title)}
        <p className="text-lg text-ink-secondary max-w-[66ch] text-pretty">{body}</p>
      </div>
      {/* Capped on wide screens (the reduced-motion desktop case) so the box does not tower over its mockup. */}
      <div className="w-full max-w-3xl mx-auto aspect-[4/3] relative flex items-center justify-center" aria-hidden="true">{children}</div>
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
    <div id={id ?? chapter.id} ref={container} className="flex flex-col gap-24 px-6 pt-28 pb-24 max-w-7xl mx-auto scroll-mt-[var(--header-h)]">
      {chapter.stackedHead?.()}
      {chapter.panels.map((p) => (
        <Panel key={p.id} title={p.title} body={p.body} headingLevel={headingLevel}>{p.render()}</Panel>
      ))}
      {chapter.stackedTail?.()}
    </div>
  );
}
