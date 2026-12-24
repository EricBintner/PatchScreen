import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SECTIONS, OVERHEAD_SCENARIOS, SYNTH_FORM_FACTORS } from './sections';
import { resolveScenePose } from './sceneState';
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

function getInitialVariationMap() {
  const map = {};
  for (const sc of OVERHEAD_SCENARIOS) {
    if (Array.isArray(sc.variations) && sc.variations.length > 0) {
      map[sc.id] = sc.variations[0].id;
    }
  }
  return map;
}

function renderCheckItems(section) {
  const raw = section.checks || [];
  if (!Array.isArray(raw) || raw.length === 0) return null;
  return (
    <ul className="mt-5 space-y-2">
      {raw.map((item, idx) => {
        const isBan = item.status === 'ban';
        return (
          <li
            key={idx}
            className={`flex items-start gap-2.5 rounded-[4px] border px-3 py-2.5 text-[13px] leading-snug ${
              isBan
                ? 'border-accent/60 bg-canvas/70 text-ink'
                : 'border-hairline bg-raised/70 text-ink'
            }`}
          >
            <span
              className={`mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[2px] font-mono text-[10px] font-bold ${
                isBan ? 'bg-accent text-accent-ink' : 'bg-[#1F6E56] text-white'
              }`}
              aria-hidden="true"
            >
              {isBan ? '✗' : '✓'}
            </span>
            <span className="min-w-0">
              <strong className="block font-semibold text-ink">{item.label}</strong>
              {item.detail && (
                <span className="block mt-0.5 text-[12.5px] leading-snug text-ink-secondary">
                  {item.detail}
                </span>
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function renderPartsList(section) {
  if (!Array.isArray(section.items) || section.items.length === 0) return null;
  return (
    <ul className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-2">
      {section.items.map((item, idx) => (
        <li
          key={idx}
          className="flex items-center gap-2.5 rounded-[4px] border border-hairline bg-raised/70 px-3 py-2 text-[13px] leading-tight text-ink"
        >
          <span className="font-mono text-xs font-bold tabular-nums text-accent shrink-0">
            {item.count}
          </span>
          <span>{item.label}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * Interactive IKEA-style hardware setup guide (/setup/).
 * SSR-safe: renders SetupStaticFallback in Node; upgrades seamlessly to
 * the single continuous WebGL stage on capable clients when motion is enabled.
 */
export function SetupGuide() {
  const [activeSectionId, setActiveSectionId] = useState(SECTIONS[0].id);
  const [subsectionBySection, setSubsectionBySection] = useState(getInitialSubsectionMap);
  const [scenarioId, setScenarioId] = useState(OVERHEAD_SCENARIOS[0].id);
  const [variationByScenario, setVariationByScenario] = useState(getInitialVariationMap);
  const [detailActive, setDetailActive] = useState(false);
  const [synthFormFactor, setSynthFormFactor] = useState('groovebox');

  // SSR-safe: false in Node so prerendered HTML emits SetupStaticFallback cleanly.
  const [motionOk, setMotionOk] = useState(
    () =>
      typeof window !== 'undefined' &&
      'matchMedia' in window &&
      !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  const [webglFailed, setWebglFailed] = useState(false);

  const listRef = useRef(null);
  const programmaticScrollUntilRef = useRef(0);
  const activeSectionIdRef = useRef(activeSectionId);

  useEffect(() => {
    activeSectionIdRef.current = activeSectionId;
  }, [activeSectionId]);

  // Listen to OS reduced-motion preference changes live
  useEffect(() => {
    if (typeof window === 'undefined' || !('matchMedia' in window)) return undefined;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e) => setMotionOk(!e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const activeIndex = useMemo(
    () => Math.max(0, SECTIONS.findIndex((s) => s.id === activeSectionId)),
    [activeSectionId],
  );
  const activeSection = SECTIONS[activeIndex] || SECTIONS[0];
  const activeSubsectionId = subsectionBySection[activeSectionId];
  const activeScenario = useMemo(
    () => OVERHEAD_SCENARIOS.find((s) => s.id === scenarioId) || OVERHEAD_SCENARIOS[0],
    [scenarioId],
  );
  const activeVariationId = variationByScenario[activeScenario.id];

  const pose = useMemo(
    () =>
      resolveScenePose({
        sectionId: activeSectionId,
        subsectionId: activeSubsectionId,
        scenarioId: activeScenario.id,
        variationId: activeVariationId,
        detailActive: Boolean(activeSection.detailView) && detailActive,
        synthFormFactor,
      }),
    [
      activeSectionId,
      activeSubsectionId,
      activeSection.detailView,
      activeScenario.id,
      activeVariationId,
      detailActive,
      synthFormFactor,
    ],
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

  const handleStep = useCallback(
    (delta) => {
      const nextIdx = Math.max(0, Math.min(SECTIONS.length - 1, activeIndex + delta));
      if (nextIdx !== activeIndex) {
        selectSection(SECTIONS[nextIdx].id, { scroll: true });
      }
    },
    [activeIndex, selectSection],
  );

  // Activate one section at a time as the user scrolls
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

  // Keyboard ← / → navigation
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onKeyDown = (event) => {
      const target = event.target;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (event.key === 'ArrowRight') {
        event.preventDefault();
        handleStep(1);
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        handleStep(-1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleStep]);

  const handleWebGLError = useCallback(() => {
    setWebglFailed(true);
  }, []);

  const showWebGL = motionOk && !webglFailed;

  const activeSubObj = activeSection.subsections?.find((s) => s.id === activeSubsectionId);
  const activeVarObj = activeScenario.variations?.find((v) => v.id === activeVariationId);

  return (
    <div className="pt-[var(--header-h)] bg-canvas text-ink min-h-svh">
      {/* Split Drafting-Table Experience */}
      <div className="lg:grid lg:grid-cols-[minmax(0,1.65fr)_minmax(340px,1fr)] xl:grid-cols-[minmax(0,1.72fr)_minmax(380px,460px)] lg:max-w-[1600px] lg:mx-auto">
        {/* Sticky WebGL / Static Technical Stage */}
        <div className="sticky top-[var(--header-h)] z-30 h-[46svh] min-h-[260px] max-h-[420px] lg:h-[calc(100svh-var(--header-h))] lg:max-h-none border-b lg:border-b-0 lg:border-r border-hairline bg-canvas">
          {showWebGL ? (
            <SetupCanvas pose={pose} onError={handleWebGLError} />
          ) : (
            <SetupStaticFallback
              sectionId={activeSectionId}
              subsectionId={activeSubsectionId}
              scenarioId={activeScenario.id}
              variationId={activeVariationId}
              detailActive={Boolean(pose.detailActive)}
              synthFormFactor={synthFormFactor}
            />
          )}

          {/* Top-right compact 3-pill Synth Form-Factor Switcher (clear of top-left badge on 390px) */}
          <div
            role="group"
            aria-label="Synth form factor"
            className="absolute top-4 right-4 z-30 inline-flex items-center rounded-[4px] border border-hairline-strong/80 bg-canvas/92 p-0.5 shadow-[0_1px_0_rgba(255,255,255,0.5)]"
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

          {/* Bottom stage caption strip showing current active plate + Prev/Next */}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-30 flex items-center justify-between gap-3 px-4 py-3 bg-gradient-to-t from-canvas via-canvas/90 to-transparent">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="font-mono text-[11px] font-bold tracking-[0.06em] tabular-nums text-accent shrink-0">
                {activeSection.number}
              </span>
              <span className="font-mono text-[11px] uppercase tracking-[0.06em] text-ink truncate">
                {activeSection.isOverhead
                  ? `${activeScenario.label}${activeVarObj ? ` · ${activeVarObj.label}` : ''}`
                  : activeSubObj
                    ? activeSubObj.label
                    : activeSection.title}
              </span>
            </div>

            <div className="pointer-events-auto flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => handleStep(-1)}
                disabled={activeIndex === 0}
                className="h-8 px-2.5 rounded-[4px] border border-hairline-strong bg-canvas/95 font-mono text-[11px] text-ink hover:border-ink disabled:opacity-35 disabled:pointer-events-none transition-colors"
                aria-label="Previous step"
              >
                ← Prev
              </button>
              <button
                type="button"
                onClick={() => handleStep(1)}
                disabled={activeIndex === SECTIONS.length - 1}
                className="h-8 px-2.5 rounded-[4px] border border-hairline-strong bg-canvas/95 font-mono text-[11px] text-ink hover:border-ink disabled:opacity-35 disabled:pointer-events-none transition-colors"
                aria-label="Next step"
              >
                Next →
              </button>
            </div>
          </div>
        </div>

        {/* Discrete Step Column (right on desktop, below sticky stage on mobile) */}
        <div className="relative z-10 px-5 sm:px-8 lg:px-8 xl:px-10 pb-20">
          {/* Compact Intro + Clickable Section Index Rail (01–05) */}
          <div className="pt-8 pb-6 lg:pt-10 border-b border-hairline">
            <p className="eyebrow">Hardware Setup Guide</p>
            <h1 className="mt-2 text-3xl sm:text-4xl font-bold tracking-[var(--tracking-display)] leading-[1.06] text-ink">
              Plug in once.
              <br />
              Patch on glass.
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-ink-secondary max-w-md">
              Five quick steps from unplugged cables to a live, two-way hardware screen—plus overhead studio layouts when you grow.
            </p>

            {/* Clickable 01–05 Index Rail */}
            <nav
              aria-label="Setup steps"
              className="mt-6 flex items-center gap-1.5 flex-wrap"
            >
              {SECTIONS.map((sec) => {
                const isActive = sec.id === activeSectionId;
                return (
                  <button
                    key={sec.id}
                    type="button"
                    onClick={() => selectSection(sec.id, { scroll: true })}
                    aria-current={isActive ? 'step' : undefined}
                    className={`h-8 min-w-[2.5rem] px-2.5 rounded-[4px] border font-mono text-xs tabular-nums transition-colors ${
                      isActive
                        ? 'bg-ink text-canvas border-ink font-semibold'
                        : 'bg-canvas text-ink-secondary border-hairline-strong/80 hover:border-ink hover:text-ink'
                    }`}
                  >
                    {sec.number}
                  </button>
                );
              })}
              <span className="ml-auto hidden sm:inline font-mono text-[10px] tracking-[0.06em] uppercase text-ink-secondary">
                Keys ← / →
              </span>
            </nav>
          </div>

          {/* 5 Discrete Step Blocks (one active at a time via IntersectionObserver) */}
          <ol ref={listRef} className="divide-y divide-hairline">
            {SECTIONS.map((section, idx) => {
              const isActive = section.id === activeSectionId;
              const selectedSub = subsectionBySection[section.id];
              const subObj = section.subsections?.find((s) => s.id === selectedSub);
              const subText = subObj?.description || subObj?.summary || subObj?.body;
              const isDetailOn = isActive && Boolean(pose.detailActive);

              return (
                <li
                  key={section.id}
                  id={`step-${section.id}`}
                  data-setup-section={section.id}
                  onClick={() => {
                    if (!isActive) selectSection(section.id, { scroll: false });
                  }}
                  className={`py-10 lg:py-16 lg:min-h-[68svh] flex flex-col justify-center transition-opacity duration-200 ${
                    isActive ? 'opacity-100' : 'opacity-55 hover:opacity-85 cursor-pointer'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <span
                      className={`inline-block w-2 h-2 rounded-full transition-colors ${
                        isActive ? 'bg-accent' : 'bg-hairline-strong'
                      }`}
                      aria-hidden="true"
                    />
                    <span className="eyebrow tabular-nums">{section.eyebrow}</span>
                  </div>

                  <h2 className="mt-3 text-2xl sm:text-[1.7rem] font-bold tracking-[var(--tracking-display)] leading-[1.12] text-ink">
                    {section.title}
                  </h2>

                  <p className="mt-3 text-[15px] leading-relaxed text-ink-secondary">
                    {section.description || section.summary || section.body}
                  </p>

                  {/* Subsection Pills (01.a/b, 03.a/b, 04.a/b) */}
                  {Array.isArray(section.subsections) && section.subsections.length > 0 && (
                    <div
                      className="mt-5 flex flex-wrap gap-2"
                      role="group"
                      aria-label={`${section.title} views`}
                    >
                      {section.subsections.map((sub) => {
                        const isSubActive = selectedSub === sub.id;
                        return (
                          <button
                            key={sub.id}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              selectSection(section.id, { scroll: false });
                              setSubsectionBySection((prev) => ({ ...prev, [section.id]: sub.id }));
                              if (!sub.isDetail) {
                                setDetailActive(false);
                              }
                            }}
                            aria-pressed={isSubActive}
                            className={`px-3 py-1.5 rounded-[4px] border font-mono text-xs transition-colors ${
                              isActive && isSubActive
                                ? 'bg-accent text-accent-ink border-[#B53E1E] font-semibold'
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

                  {/* Active Subsection Detail Note */}
                  {isActive && subText && (
                    <p className="mt-3 rounded-[4px] border border-hairline bg-raised/65 px-3 py-2.5 text-[13px] leading-relaxed text-ink">
                      {subText}
                    </p>
                  )}

                  {/* Clickable / Timeline 3D Detail View toggle (Sections 02, 03, 04) */}
                  {section.detailView && (
                    <div className="mt-5 flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (isDetailOn) {
                            setDetailActive(false);
                            if (subObj?.isDetail) {
                              setSubsectionBySection((prev) => ({
                                ...prev,
                                [section.id]: section.id === 'midi' ? 'in-to-out' : section.subsections[0].id,
                              }));
                            }
                          } else {
                            selectSection(section.id, { scroll: false });
                            setDetailActive(true);
                          }
                        }}
                        aria-pressed={isDetailOn}
                        className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-[4px] border font-mono text-xs tracking-[0.04em] transition-colors ${
                          isDetailOn
                            ? 'bg-ink text-canvas border-ink font-semibold'
                            : 'bg-canvas text-ink border-hairline-strong hover:border-ink'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            isDetailOn ? 'bg-accent' : 'bg-hairline-strong'
                          }`}
                          aria-hidden="true"
                        />
                        {isDetailOn ? `Exit ${section.detailView.label}` : section.detailView.label}
                      </button>
                      {isDetailOn && (
                        <span className="font-mono text-[11px] text-ink-secondary">
                          Drag diagram to orbit
                        </span>
                      )}
                    </div>
                  )}

                  {/* Section 05: Two-Scenario Overhead Tabs + Variation Pills */}
                  {section.isOverhead && (
                    <div className="mt-6 space-y-4">
                      {/* Scenario Tabs (A / B) */}
                      <div
                        role="tablist"
                        aria-label="Studio layout scenarios"
                        className="grid grid-cols-2 gap-1.5 rounded-[5px] border border-hairline-strong bg-raised p-1"
                      >
                        {OVERHEAD_SCENARIOS.map((sc) => {
                          const isScActive = sc.id === scenarioId;
                          return (
                            <button
                              key={sc.id}
                              type="button"
                              role="tab"
                              aria-selected={isScActive}
                              onClick={(e) => {
                                e.stopPropagation();
                                selectSection('overhead', { scroll: false });
                                setScenarioId(sc.id);
                              }}
                              className={`px-3 py-2 rounded-[4px] text-left transition-colors ${
                                isScActive
                                  ? 'bg-canvas text-ink border border-hairline-strong shadow-[0_1px_0_rgba(255,255,255,0.6)]'
                                  : 'text-ink-secondary border border-transparent hover:text-ink'
                              }`}
                            >
                              <span className="block font-mono text-[10px] tracking-[0.08em] uppercase text-accent">
                                {sc.number}
                              </span>
                              <span className="block text-xs font-semibold leading-tight mt-0.5">
                                {sc.label}
                              </span>
                            </button>
                          );
                        })}
                      </div>

                      {/* Active Scenario Summary & Inline Variations */}
                      <div className="rounded-[5px] border border-hairline bg-raised/60 p-4">
                        <p className="text-[13px] leading-relaxed text-ink-secondary">
                          {activeScenario.summary}
                        </p>

                        <div
                          className="mt-3 flex flex-wrap gap-1.5"
                          role="group"
                          aria-label={`${activeScenario.label} variations`}
                        >
                          {activeScenario.variations.map((v) => {
                            const isVarActive = v.id === activeVariationId;
                            return (
                              <button
                                key={v.id}
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  selectSection('overhead', { scroll: false });
                                  setVariationByScenario((prev) => ({
                                    ...prev,
                                    [activeScenario.id]: v.id,
                                  }));
                                }}
                                aria-pressed={isVarActive}
                                className={`px-2.5 py-1.5 rounded-[4px] border font-mono text-[11px] transition-colors ${
                                  isVarActive
                                    ? 'bg-accent text-accent-ink border-[#B53E1E] font-semibold'
                                    : 'bg-canvas text-ink-secondary border-hairline-strong hover:border-ink hover:text-ink'
                                }`}
                              >
                                {v.label}
                              </button>
                            );
                          })}
                        </div>

                        {activeVarObj?.summary && (
                          <p className="mt-3 pt-3 border-t border-hairline text-[13px] leading-relaxed text-ink">
                            {activeVarObj.summary}
                          </p>
                        )}
                      </div>
                    </div>
                  )}

                  {/* IKEA Parts Inventory Strip (Section 01) */}
                  {renderPartsList(section)}

                  {/* Checklist callouts */}
                  {renderCheckItems(section)}

                  {/* Quiet drafting-note tip */}
                  {section.tip && (
                    <p className="mt-4 flex items-start gap-2 text-[12.5px] leading-relaxed text-ink-secondary">
                      <span className="mt-0.5 font-mono text-[10px] uppercase tracking-[0.08em] text-hairline-strong shrink-0">
                        Tip
                      </span>
                      <span>{section.tip}</span>
                    </p>
                  )}

                  {/* Step footer row */}
                  <div className="mt-7 flex items-center justify-between pt-4 border-t border-hairline/70">
                    <span className="font-mono text-[11px] text-ink-secondary tabular-nums">
                      Step {idx + 1} of {SECTIONS.length}
                    </span>
                    <div className="flex items-center gap-2">
                      {idx > 0 && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            selectSection(SECTIONS[idx - 1].id, { scroll: true });
                          }}
                          className="font-mono text-[11px] text-ink-secondary hover:text-ink transition-colors"
                        >
                          ← Back
                        </button>
                      )}
                      {idx < SECTIONS.length - 1 && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            selectSection(SECTIONS[idx + 1].id, { scroll: true });
                          }}
                          className="btn-secondary h-8 px-3 text-xs font-mono"
                        >
                          Step {SECTIONS[idx + 1].number} →
                        </button>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>

          {/* Compact World B Closing CTA */}
          <section className="mt-8 rounded-[6px] border border-hairline-strong bg-raised p-6 sm:p-7">
            <p className="eyebrow">Ready to Patch</p>
            <h2 className="mt-2 text-2xl font-bold tracking-[var(--tracking-display)] text-ink">
              Open source on GitHub.
            </h2>
            <p className="mt-2.5 text-sm leading-relaxed text-ink-secondary">
              Free and open source on GitHub (build from source today). Signed $19 Mac and Windows installers are coming soon—no subscription, no account, no cloud.
            </p>
            <div className="mt-5 flex flex-wrap gap-2.5">
              <a href={GITHUB_URL} className="btn-primary h-10 px-4 text-sm">
                Open Source on GitHub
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
