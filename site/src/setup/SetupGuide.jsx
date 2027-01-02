import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_DETAIL_LEVEL, DETAIL_LEVELS, SECTIONS } from '../scene/sections';
import { computeStageSpread, resolveScenePose } from '../scene/sceneState';
import { SetupCanvas } from './SetupCanvas';
import { SceneStaticFallback } from '../scene/SceneStaticFallback';
import { getLenis } from '../lib/useSmoothScroll';
import { DOWNLOAD_URL, GITHUB_URL, SYNTHS_URL } from '../components/links';
import { CtaRow } from '../components/CtaRow';
import { WhatYouNeed } from './WhatYouNeed';

const PILL_BAR =
  'pointer-events-auto inline-flex items-center rounded-[4px] border border-hairline-strong/85 bg-canvas/95 p-0.5 shadow-[0_1px_0_rgba(255,255,255,0.5)] shrink-0';

// On a phone or any touch screen the segments are taller, and an invisible margin above and
// below takes each one past a 44px target.
function pillClass(isActive) {
  return `relative px-2.5 sm:px-3 py-1 max-sm:py-2 pointer-coarse:py-2 after:absolute after:inset-x-0 after:-inset-y-2 after:content-[''] rounded-[3px] font-mono text-[10px] sm:text-[10.5px] tracking-[0.03em] whitespace-nowrap transition-colors ${
    isActive ? 'bg-ink text-canvas font-semibold' : 'text-ink-secondary hover:text-ink'
  }`;
}

/**
 * /setup/ — one stage, two controls.
 * Scenario picks the rig (one synth, two synths, with a DAW).
 * Detail picks how much of the studio is drawn (the idea, how it connects, in your studio).
 */
export function SetupGuide() {
  const [activeSectionId, setActiveSectionId] = useState(SECTIONS[0].id);
  const [detailLevel, setDetailLevel] = useState(DEFAULT_DETAIL_LEVEL);
  const [orbitActive, setOrbitActive] = useState(false);
  const [stageSpread, setStageSpread] = useState(0);
  const [stageMeasured, setStageMeasured] = useState(false);

  // SSR-safe: false in Node so prerendered HTML emits SceneStaticFallback cleanly.
  const [motionOk, setMotionOk] = useState(
    () =>
      typeof window !== 'undefined' &&
      'matchMedia' in window &&
      !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  const [webglFailed, setWebglFailed] = useState(false);

  const stageRef = useRef(null);
  const listRef = useRef(null);
  const programmaticScrollUntilRef = useRef(0);
  const activeSectionIdRef = useRef(activeSectionId);

  useEffect(() => {
    activeSectionIdRef.current = activeSectionId;
  }, [activeSectionId]);

  // Responsive large-screen spatial spread from live stage width (0 on SSR / mobile <= 560px).
  // Measured before the first paint, and the scene is not started until it has been: a scene
  // first drawn for an unmeasured stage would jump once the width arrived.
  useLayoutEffect(() => {
    const el = stageRef.current;
    if (!el) return undefined;

    const applyWidth = (width) => {
      if (!(width > 0)) return;
      const next = Math.round(computeStageSpread(width) * 50) / 50;
      setStageSpread((prev) => (Math.abs(prev - next) >= 0.015 ? next : prev));
      setStageMeasured(true);
    };

    applyWidth(el.getBoundingClientRect().width);

    if (typeof ResizeObserver === 'undefined') return undefined;

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      applyWidth(entry.contentRect.width);
    });
    observer.observe(el);

    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !('matchMedia' in window)) return undefined;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e) => setMotionOk(!e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const pose = useMemo(
    () =>
      resolveScenePose({
        sectionId: activeSectionId,
        detailLevel,
        orbitActive,
        spread: stageSpread,
      }),
    [activeSectionId, detailLevel, orbitActive, stageSpread],
  );

  const selectDetailLevel = useCallback((nextLevel) => {
    setOrbitActive(false);
    setDetailLevel(nextLevel);
  }, []);

  const selectSection = useCallback(
    (sectionId, { scroll = true } = {}) => {
      if (sectionId !== activeSectionId) setOrbitActive(false);
      setActiveSectionId(sectionId);
      if (!scroll) return;

      const el = listRef.current?.querySelector(`[data-setup-section="${sectionId}"]`);
      if (!el || typeof window === 'undefined') return;

      programmaticScrollUntilRef.current = Date.now() + 900;
      const headerOffset =
        window.innerWidth >= 1024 ? -88 : -Math.round(window.innerHeight * 0.46) - 72;
      const lenis = getLenis();
      if (lenis) {
        lenis.scrollTo(el, { offset: headerOffset, duration: 0.75 });
      } else {
        const top = el.getBoundingClientRect().top + window.scrollY + headerOffset;
        window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
      }
    },
    [activeSectionId],
  );

  // Activate whichever scenario card is centered as the user scrolls
  useEffect(() => {
    if (typeof window === 'undefined' || typeof IntersectionObserver === 'undefined') {
      return undefined;
    }

    const ratios = new Map();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const id = entry.target.getAttribute('data-setup-section');
          if (id) ratios.set(id, entry.isIntersecting ? entry.intersectionRatio : 0);
        }
        if (Date.now() < programmaticScrollUntilRef.current) return;

        let bestId = null;
        let bestRatio = 0;
        for (const sec of SECTIONS) {
          const r = ratios.get(sec.id) || 0;
          if (r > bestRatio) {
            bestRatio = r;
            bestId = sec.id;
          }
        }
        if (bestId && bestRatio >= 0.2 && bestId !== activeSectionIdRef.current) {
          setOrbitActive(false);
          setActiveSectionId(bestId);
        }
      },
      {
        rootMargin: '-22% 0px -42% 0px',
        threshold: [0, 0.2, 0.4, 0.6, 0.8, 1],
      },
    );

    const listEl = listRef.current;
    if (!listEl) {
      observer.disconnect();
      return undefined;
    }
    const items = listEl.querySelectorAll('[data-setup-section]');
    for (const el of items) {
      observer.observe(el);
    }

    return () => observer.disconnect();
  }, []);

  const handleWebGLError = useCallback(() => {
    setWebglFailed(true);
  }, []);
  const handleOrbitStart = useCallback(() => setOrbitActive(true), []);
  const handleOrbitReset = useCallback(() => setOrbitActive(false), []);

  const showWebGL = motionOk && !webglFailed;

  return (
    <div className="pt-[var(--header-h)] bg-canvas text-ink min-h-svh">
      <div className="w-full lg:grid lg:grid-cols-[minmax(0,1fr)_380px] xl:grid-cols-[minmax(0,1fr)_430px] 2xl:grid-cols-[minmax(0,1fr)_470px]">
        {/* Sticky WebGL / static stage. On a phone on its side the stage would leave a sliver for
            the copy, so there it scrolls away with the page instead of sticking. */}
        <div
          ref={stageRef}
          data-setup-stage=""
          className="sticky top-[var(--header-h)] max-lg:[@media(max-height:520px)]:relative max-lg:[@media(max-height:520px)]:top-0 z-30 h-[46svh] min-h-[260px] max-h-[420px] lg:h-[calc(100svh-var(--header-h))] lg:max-h-none border-b lg:border-b-0 lg:border-r border-hairline bg-canvas"
        >
          {showWebGL ? (
            stageMeasured && (
              <SetupCanvas
                pose={pose}
                onError={handleWebGLError}
                onOrbitStart={handleOrbitStart}
                onOrbitReset={handleOrbitReset}
              />
            )
          ) : (
            <SceneStaticFallback sectionId={activeSectionId} detailLevel={detailLevel} />
          )}

          {/* Detail: how much of the studio is drawn */}
          <div className="pointer-events-none absolute top-4 left-4 lg:top-5 lg:left-5 z-30">
            <div role="group" aria-label="Detail" className={PILL_BAR}>
              {DETAIL_LEVELS.map((level) => {
                const isActive = level.id === detailLevel;
                return (
                  <button
                    key={level.id}
                    type="button"
                    onClick={() => selectDetailLevel(level.id)}
                    aria-pressed={isActive}
                    className={pillClass(isActive)}
                  >
                    {level.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Scenario: which rig is on stage */}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-30 flex items-center justify-center px-3 py-3 lg:px-6 lg:py-4 bg-gradient-to-t from-canvas via-canvas/90 to-transparent">
            <div role="group" aria-label="Studio scenarios" className={PILL_BAR}>
              {SECTIONS.map((sec) => {
                const isActive = sec.id === activeSectionId;
                return (
                  <button
                    key={sec.id}
                    type="button"
                    onClick={() => selectSection(sec.id, { scroll: true })}
                    aria-pressed={isActive}
                    className={pillClass(isActive)}
                  >
                    {sec.shortLabel}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Scenario copy column */}
        <div className="relative z-10 px-5 sm:px-8 lg:px-8 xl:px-10 2xl:px-12 pb-20">
          <div className="pt-8 pb-6 lg:pt-10 border-b border-hairline">
            <p className="eyebrow">Studio scenarios</p>
            <h1 className="mt-2 text-3xl sm:text-4xl font-bold tracking-[var(--tracking-display)] leading-[1.06] text-ink">
              A dedicated screen
              <br />
              for your classic synth.
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-ink-secondary max-w-[30rem]">
              See it with one synth, with two, or alongside your DAW.
            </p>
          </div>

          <ul ref={listRef} className="divide-y divide-hairline">
            {SECTIONS.map((section) => {
              const isActive = section.id === activeSectionId;
              return (
                <li
                  key={section.id}
                  id={`scenario-${section.id}`}
                  data-setup-section={section.id}
                  onClick={() => {
                    if (!isActive) selectSection(section.id, { scroll: false });
                  }}
                  className={`py-10 lg:py-16 lg:min-h-[64svh] flex flex-col justify-center transition-opacity duration-200 ${
                    isActive ? 'opacity-100' : 'opacity-50 hover:opacity-85 cursor-pointer'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <span
                      className={`inline-block w-2 h-2 rounded-full transition-colors ${
                        isActive ? 'bg-accent' : 'bg-hairline-strong'
                      }`}
                      aria-hidden="true"
                    />
                    <span className="eyebrow">{section.shortLabel}</span>
                  </div>

                  <h2 className="mt-3 text-2xl sm:text-[1.7rem] font-bold tracking-[var(--tracking-display)] leading-[1.12] text-ink">
                    {section.title}
                  </h2>

                  <p className="mt-3 text-[15px] leading-relaxed text-ink-secondary max-w-[30rem]">
                    {section.description}
                  </p>
                </li>
              );
            })}
          </ul>

          <WhatYouNeed />

          <section className="mt-8 rounded-[6px] border border-hairline-strong bg-raised p-6 sm:p-7">
            <p className="eyebrow">Get PatchScreen</p>
            <h2 className="mt-2 text-2xl font-bold tracking-[var(--tracking-display)] text-ink">
              Free and open source.
            </h2>
            <p className="mt-2.5 text-sm leading-relaxed text-ink-secondary">
              Download PatchScreen for Mac today, or build from source. Windows and Linux installers are on the way. No subscription, no cloud.
            </p>
            <CtaRow className="mt-5 [--cta-h:2.5rem]">
              <a href={DOWNLOAD_URL} className="btn-primary">Download</a>
              <a href={SYNTHS_URL} className="btn-secondary">Synth List</a>
              <a href={GITHUB_URL} className="btn-secondary">View on GitHub</a>
            </CtaRow>
          </section>
        </div>
      </div>
    </div>
  );
}
