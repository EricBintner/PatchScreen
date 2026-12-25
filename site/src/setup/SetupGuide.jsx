import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  SECTIONS,
  SYNTH_FORM_FACTORS,
  getComplementarySynthFormFactor,
} from './sections';
import { computeStageSpread, resolveScenePose } from './sceneState';
import { SetupCanvas } from './SetupCanvas';
import { SetupStaticFallback } from './SetupStaticFallback';
import { getLenis } from '../lib/useSmoothScroll';
import { GITHUB_URL, SYNTHS_URL, REQUEST_URL } from '../components/links';

function getInitialSubsectionMap() {
  const map = {};
  for (const sec of SECTIONS) {
    if (Array.isArray(sec.subsections) && sec.subsections.length > 0) {
      map[sec.id] = sec.subsections[0].id;
    }
  }
  return map;
}

function getEffectiveSubsectionId(section, rawSubId, synthFormFactor) {
  if (
    section?.id === 'classic-synth' &&
    synthFormFactor === 'rack' &&
    rawSubId === 'controller-auto'
  ) {
    return 'controller-keys';
  }
  return rawSubId;
}

function getVisibleSubsections(section, synthFormFactor) {
  if (!Array.isArray(section?.subsections)) return [];
  return section.subsections.filter(
    (sub) => !(sub.hideWhenRack && synthFormFactor === 'rack'),
  );
}

/**
 * Non-linear 3-Scenario World B Studio Showcase (/setup/).
 * Rack Completeness + 50% contextual opacity hierarchy + responsive large-screen spread.
 */
export function SetupGuide() {
  const [activeSectionId, setActiveSectionId] = useState(SECTIONS[0].id);
  const [subsectionBySection, setSubsectionBySection] = useState(getInitialSubsectionMap);
  const [detailActive, setDetailActive] = useState(false);
  const [synthFormFactor, setSynthFormFactor] = useState('groovebox');
  const [stageSpread, setStageSpread] = useState(0);

  const synth2FormFactor = getComplementarySynthFormFactor(synthFormFactor);

  // SSR-safe: false in Node so prerendered HTML emits SetupStaticFallback cleanly.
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

  // Responsive large-screen spatial spread from live stage width (0 on SSR / mobile <= 560px)
  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof window === 'undefined') return undefined;

    const applyWidth = (width) => {
      if (!(width > 0)) return;
      const next = Math.round(computeStageSpread(width) * 50) / 50;
      setStageSpread((prev) => (Math.abs(prev - next) >= 0.015 ? next : prev));
    };

    const rafId = window.requestAnimationFrame(() => {
      applyWidth(el.getBoundingClientRect().width);
    });

    if (typeof ResizeObserver === 'undefined') {
      return () => window.cancelAnimationFrame(rafId);
    }

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      applyWidth(entry.contentRect.width);
    });
    observer.observe(el);

    return () => {
      window.cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !('matchMedia' in window)) return undefined;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e) => setMotionOk(!e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const activeSection = useMemo(
    () => SECTIONS.find((s) => s.id === activeSectionId) || SECTIONS[0],
    [activeSectionId],
  );
  const activeSubsectionId = getEffectiveSubsectionId(
    activeSection,
    subsectionBySection[activeSectionId],
    synthFormFactor,
  );
  const activeSubObj = activeSection.subsections?.find((s) => s.id === activeSubsectionId);
  const isOverheadSub = Boolean(activeSubObj?.isOverhead);

  const pose = useMemo(
    () =>
      resolveScenePose({
        sectionId: activeSectionId,
        subsectionId: activeSubsectionId,
        detailActive: !isOverheadSub && Boolean(activeSection.detailView) && detailActive,
        synthFormFactor,
        synth2FormFactor,
        spread: stageSpread,
      }),
    [
      activeSectionId,
      activeSubsectionId,
      activeSection.detailView,
      isOverheadSub,
      detailActive,
      synthFormFactor,
      synth2FormFactor,
      stageSpread,
    ],
  );

  const handleToggleDetail = useCallback(
    (nextDetail) => {
      if (isOverheadSub) return;
      if (nextDetail) {
        setDetailActive(true);
        return;
      }
      setDetailActive(false);
      if (activeSubObj?.isDetail) {
        const nonDetailSubs = (activeSection.subsections || []).filter(
          (s) => !s.isDetail && !s.isOverhead,
        );
        const exitTarget = nonDetailSubs[nonDetailSubs.length - 1] || activeSection.subsections?.[0];
        if (exitTarget) {
          setSubsectionBySection((prev) => ({
            ...prev,
            [activeSection.id]: exitTarget.id,
          }));
        }
      }
    },
    [isOverheadSub, activeSubObj, activeSection],
  );

  const selectSection = useCallback(
    (sectionId, { scroll = true, resetDetail = true } = {}) => {
      if (resetDetail && sectionId !== activeSectionId) {
        setDetailActive(false);
      }
      setActiveSectionId(sectionId);
      if (!scroll) return;

      const el = listRef.current?.querySelector(`[data-setup-section="${sectionId}"]`);
      if (!el || typeof window === 'undefined') return;

      programmaticScrollUntilRef.current = Date.now() + 900;
      const headerOffset = window.innerWidth >= 1024 ? -88 : -Math.round(window.innerHeight * 0.46) - 72;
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
          setDetailActive(false);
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

  const showWebGL = motionOk && !webglFailed;

  return (
    <div className="pt-[var(--header-h)] bg-canvas text-ink min-h-svh">
      {/* Split Drafting-Table Experience */}
      <div className="w-full lg:grid lg:grid-cols-[minmax(0,1fr)_380px] xl:grid-cols-[minmax(0,1fr)_430px] 2xl:grid-cols-[minmax(0,1fr)_470px]">
        {/* Sticky WebGL / Static Stage */}
        <div
          ref={stageRef}
          className="sticky top-[var(--header-h)] z-30 h-[46svh] min-h-[260px] max-h-[420px] lg:h-[calc(100svh-var(--header-h))] lg:max-h-none border-b lg:border-b-0 lg:border-r border-hairline bg-canvas"
        >
          {showWebGL ? (
            <SetupCanvas
              pose={pose}
              onError={handleWebGLError}
              onToggleDetail={handleToggleDetail}
            />
          ) : (
            <SetupStaticFallback
              sectionId={activeSectionId}
              subsectionId={activeSubsectionId}
              detailActive={Boolean(pose.detailActive)}
              synthFormFactor={synthFormFactor}
              synth2FormFactor={synth2FormFactor}
            />
          )}

          {/* Top-right compact Synth Form-Factor Switcher (clear of top-left 2D | 3D toggle on 390px) */}
          <div
            role="group"
            aria-label="Synth form factor"
            className="absolute top-4 right-4 lg:top-5 lg:right-5 z-30 inline-flex items-center rounded-[4px] border border-hairline-strong/80 bg-canvas/92 p-0.5 shadow-[0_1px_0_rgba(255,255,255,0.5)]"
          >
            {SYNTH_FORM_FACTORS.map((ff) => {
              const isFfActive = synthFormFactor === ff.id;
              return (
                <button
                  key={ff.id}
                  type="button"
                  onClick={() => setSynthFormFactor(ff.id)}
                  aria-pressed={isFfActive}
                  className={`px-1.5 py-0.5 sm:px-2 sm:py-0.5 rounded-[3px] font-mono text-[9.5px] sm:text-[10px] tracking-[0.04em] uppercase transition-colors ${
                    isFfActive
                      ? 'bg-ink text-canvas font-semibold'
                      : 'text-ink-secondary hover:text-ink'
                  }`}
                >
                  <span className="sm:hidden">{ff.shortLabel}</span>
                  <span className="hidden sm:inline">{ff.label}</span>
                </button>
              );
            })}
          </div>

          {/* Bottom Scenario Switcher Bar */}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-30 flex items-center justify-center sm:justify-between gap-3 px-3 py-3 lg:px-6 lg:py-4 bg-gradient-to-t from-canvas via-canvas/90 to-transparent">
            <div className="hidden sm:flex items-center gap-2 min-w-0">
              <span className="font-mono text-[11px] font-bold uppercase tracking-[0.06em] text-ink truncate">
                {activeSection.shortLabel}
              </span>
              {activeSubObj && (
                <>
                  <span className="text-hairline-strong font-mono text-[11px]" aria-hidden="true">
                    ·
                  </span>
                  <span className="font-mono text-[11px] uppercase tracking-[0.05em] text-ink-secondary truncate">
                    {activeSubObj.label}
                  </span>
                </>
              )}
            </div>

            <div
              role="group"
              aria-label="Studio scenarios"
              className="pointer-events-auto inline-flex items-center rounded-[4px] border border-hairline-strong/85 bg-canvas/95 p-0.5 shadow-[0_1px_0_rgba(255,255,255,0.5)] shrink-0"
            >
              {SECTIONS.map((sec) => {
                const isActive = sec.id === activeSectionId;
                return (
                  <button
                    key={sec.id}
                    type="button"
                    onClick={() => selectSection(sec.id, { scroll: true })}
                    aria-pressed={isActive}
                    className={`px-2 sm:px-2.5 py-1 rounded-[3px] font-mono text-[10px] sm:text-[10.5px] tracking-[0.03em] whitespace-nowrap transition-colors ${
                      isActive
                        ? 'bg-ink text-canvas font-semibold'
                        : 'text-ink-secondary hover:text-ink'
                    }`}
                  >
                    {sec.shortLabel}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* 3-Scenario Story Column */}
        <div className="relative z-10 px-5 sm:px-8 lg:px-8 xl:px-10 2xl:px-12 pb-20">
          {/* Editorial Header + Named Scenario Switcher + Dot-Only Signal Legend */}
          <div className="pt-8 pb-6 lg:pt-10 border-b border-hairline">
            <p className="eyebrow">Studio Scenarios</p>
            <h1 className="mt-2 text-3xl sm:text-4xl font-bold tracking-[var(--tracking-display)] leading-[1.06] text-ink">
              Modern 1:1 screens
              <br />
              for classic synths.
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-ink-secondary max-w-[30rem]">
              Explore complete studio setups—from a single synth or rack module to wireless local screens and full DAW integration.
            </p>

            {/* Named Scenario Rail */}
            <nav aria-label="Studio scenarios" className="mt-6 flex items-center gap-1.5 flex-wrap">
              {SECTIONS.map((sec) => {
                const isActive = sec.id === activeSectionId;
                return (
                  <button
                    key={sec.id}
                    type="button"
                    onClick={() => selectSection(sec.id, { scroll: true })}
                    aria-pressed={isActive}
                    className={`h-8 px-3 rounded-[4px] border font-mono text-xs transition-colors ${
                      isActive
                        ? 'bg-ink text-canvas border-ink font-semibold'
                        : 'bg-canvas text-ink-secondary border-hairline-strong/80 hover:border-ink hover:text-ink'
                    }`}
                  >
                    {sec.shortLabel}
                  </button>
                );
              })}
            </nav>

            {/* Dot-only Signal Legend (no color names) */}
            <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] font-mono text-ink-secondary">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-[#D94E28] shrink-0" aria-hidden="true" />
                <span>MIDI</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-[#1496B8] shrink-0" aria-hidden="true" />
                <span>Wireless UI &amp; Controllers</span>
              </span>
            </div>
          </div>

          {/* 3 Non-Linear Scenario Cards */}
          <ul ref={listRef} className="divide-y divide-hairline">
            {SECTIONS.map((section) => {
              const isActive = section.id === activeSectionId;
              const selectedSub = getEffectiveSubsectionId(
                section,
                subsectionBySection[section.id],
                synthFormFactor,
              );
              const visibleSubs = getVisibleSubsections(section, synthFormFactor);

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
                    <span className="eyebrow">{section.eyebrow}</span>
                  </div>

                  <h2 className="mt-3 text-2xl sm:text-[1.7rem] font-bold tracking-[var(--tracking-display)] leading-[1.12] text-ink">
                    {section.title}
                  </h2>

                  <p className="mt-3 text-[15px] leading-relaxed text-ink-secondary max-w-[30rem]">
                    {section.description}
                  </p>

                  {/* Scenario Variation Pills */}
                  {visibleSubs.length > 0 && (
                    <div
                      className="mt-5 flex flex-wrap gap-2"
                      role="group"
                      aria-label={`${section.shortLabel} views`}
                    >
                      {visibleSubs.map((sub) => {
                        const isSubActive = selectedSub === sub.id;
                        return (
                          <button
                            key={sub.id}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              selectSection(section.id, { scroll: false });
                              setSubsectionBySection((prev) => ({ ...prev, [section.id]: sub.id }));
                              if (!sub.isDetail || sub.isOverhead) {
                                setDetailActive(false);
                              }
                            }}
                            aria-pressed={isSubActive}
                            className={`px-3 py-1.5 rounded-[4px] border font-mono text-xs transition-colors ${
                              isActive && isSubActive
                                ? sub.isOverhead
                                  ? 'bg-[#1496B8] text-white border-[#0F7490] font-semibold'
                                  : 'bg-accent text-accent-ink border-[#B53E1E] font-semibold'
                                : isSubActive
                                  ? 'bg-raised text-ink border-ink font-medium'
                                  : 'bg-canvas text-ink-secondary border-hairline-strong hover:border-ink hover:text-ink'
                            }`}
                          >
                            {sub.label}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>

          {/* Compact World B Closing CTA */}
          <section className="mt-8 rounded-[6px] border border-hairline-strong bg-raised p-6 sm:p-7">
            <p className="eyebrow">Open Source</p>
            <h2 className="mt-2 text-2xl font-bold tracking-[var(--tracking-display)] text-ink">
              Free from source. $19 installer soon.
            </h2>
            <p className="mt-2.5 text-sm leading-relaxed text-ink-secondary">
              Build from source today. Signed Mac and Windows installers are coming soon—no subscription, no cloud.
            </p>
            <div className="mt-5 flex flex-wrap gap-2.5">
              <a href={GITHUB_URL} className="btn-primary h-10 px-4 text-sm">
                View on GitHub
              </a>
              <a href={SYNTHS_URL} className="btn-secondary h-10 px-4 text-sm">
                Supported Synths
              </a>
              <a href={REQUEST_URL} className="btn-secondary h-10 px-4 text-sm">
                Request a Synth
              </a>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
