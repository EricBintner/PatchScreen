import { useRef } from 'react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import {
  buildTimeline, easeMove, easeAnticipate, resolvePoses, copyEndpoints, windowTimes, stopAt, stopCenterS, travelMotion, zIndexChange, WINDOWS,
  orientationOf, portraitLayout, portraitStopLayout, portraitStopActors, COPY_TRAVEL, COPY_TRAVEL_PORTRAIT, portraitCopyCentre } from './stageEngine';
import { parseDebugTarget } from './debugTarget';
import { reportingSelector } from './devSelector';

gsap.registerPlugin(ScrollTrigger, useGSAP);

// The debug scroll is applied once per chapter id (a resize rebuilds the timeline; it must not re-scroll).
const debugApplied = new Set();

/**
 * Builds ONE pinned, scrubbed GSAP timeline for a chapter and rebuilds it when the stage
 * resizes. The core: actor poses via `resolvePoses` (satellites tween exactly like actors, so a
 * dock-to-dock travel is a FLIP for free), fades honouring per-stop `windows`, screen
 * crossfades, copy travel + blur, `data-stop` + aria-hidden / pointer-events. The chapter's own
 * choreography runs through `chapter.rest(ctx)` at the first stop, `chapter.entrance(ctx)` over
 * the leading `enter` segment when the first stop declares one, and `chapter.actions[i](ctx)`
 * per travel segment. React never re-renders on scroll — the current stop is written to
 * `data-stop` on the root by ScrollTrigger's onUpdate, and handed to `stopListenerRef.current`
 * when the chapter has a backdrop (StoryBackdrop), which re-renders once per stop. `index` =
 * the chapter's position on the page: the bare debug params target index 0.
 *
 * A rebuild keeps the visitor's place. It takes the old pin away before the new one goes in, and
 * for that moment the page is only as tall as the stage and whatever follows it, so the browser
 * pulls the scroll back towards the top. The hook therefore remembers how far through the story
 * the visitor is (`placeRef`) and each rebuilt trigger scrolls back to it as soon as it has
 * measured itself, before anything is painted.
 */
export function useStory({ scope, chapter, stage, blurCapable, index = 0, copyFit = 'line', stopListenerRef }) {
  // The visitor's place in the story: the pin's progress (0–1) at the last real scroll. Null
  // until the first trigger has measured itself.
  const placeRef = useRef(null);
  useGSAP(
    () => {
      if (!stage.width || !stage.height) return;
      const root = scope.current;
      // Dev builds name every selector that resolves to nothing (see devSelector.js); production
      // gets gsap's selector back untouched.
      const q = reportingSelector(gsap.utils.selector(root), chapter.id, { enabled: import.meta.env.DEV });
      const { stops, actors } = chapter;
      const timeline = buildTimeline(stops);

      const actorEl = (name) => q(`[data-actor="${name}"]`)[0];
      const layerEls = (name) => q(`[data-actor="${name}"] [data-layer]`);
      const layerEl = (name, screen) => q(`[data-actor="${name}"] [data-layer="${screen}"]`);
      const copyEl = (id) => q(`[data-copy="${id}"]`)[0];
      const windowOf = (stop, key) => stop.windows?.[key] ?? WINDOWS[key];

      // A chapter may resolve poses per build (to measure its copy column, say). On a
      // portrait field a stop's `portrait` overrides merge over its poses first and the stack
      // template sets every host's y (portraitStopActors) — geometry only; every other read of a
      // stop below is orientation-blind.
      const orientation = orientationOf(stage);
      const portrait = !!orientation;
      // The stack centres on the copy as RENDERED (the wrappers already wear their portrait slot —
      // React applied the classes before this build), falling back to the template's allowance
      // if nothing measures. The shared line takes the tallest copy among the stops that share
      // it; a stop with its own stack (`portrait.own`) measures only itself.
      const copyHeight = (s) => copyEl(s.id)?.getBoundingClientRect().height || 0;
      const shared = stops.filter((s) => s.portrait?.copy && !s.portrait.own);
      const sharedCopyH = portrait ? Math.max(0, ...shared.map(copyHeight)) || undefined : undefined;
      const sharedLayout = portrait ? portraitLayout(chapter, stage, undefined, sharedCopyH, orientation) : null;
      const layouts = portrait
        ? stops.map((s) => (s.portrait?.own ? portraitStopLayout(s, chapter, stage, undefined, copyHeight(s) || undefined, orientation) : sharedLayout))
        : [];
      const posed = chapter.posed ? chapter.posed({ q, root, stage }) : (name, pose) => pose;
      const resolved = stops.map((stop, i) => {
        const poses = {};
        const source = portrait ? portraitStopActors(stop, chapter, stage, layouts[i], orientation) : stop.actors;
        for (const [name, pose] of Object.entries(source)) poses[name] = posed(name, pose, i);
        return resolvePoses({ ...stop, actors: poses }, stage, actors);
      });

      // Rest state at the first stop.
      const first = stops[0];
      for (const [name, pose] of Object.entries(first.actors)) {
        const px = resolved[0][name];
        // `z` is set only where a pose carries it; everything else keeps DOM order (satellites last).
        gsap.set(actorEl(name), { x: px.x, y: px.y, scale: px.scale, opacity: px.opacity, ...(pose.z !== undefined ? { zIndex: pose.z } : {}) });
        if (pose.screen) {
          layerEls(name).forEach((l) => gsap.set(l, { opacity: l.dataset.layer === pose.screen ? 1 : 0 }));
        }
      }
      chapter.rest({ q, root, stage, blurCapable, stops, px: resolved[0] });
      const copies = stops.map((s) => copyEl(s.id));
      copies.forEach((el, i) => gsap.set(el, { opacity: i === 0 ? 1 : 0, x: 0, y: 0, ...(blurCapable ? { filter: 'blur(0px)' } : {}) }));
      // Portrait: the copy wrapper (the slot) sits on the template's copy line — an inline `top`
      // the `top` slot's `-translate-y-1/2` centres on. Landscape slots position themselves; the
      // inline value is cleared so a rotation back leaves nothing behind.
      // `copyFit: 'above'` (the features page) centres each stop's copy in the space above that
      // stop's own devices instead of the chapter's shared line (stageEngine portraitCopyCentre).
      copies.forEach((el, i) => {
        const wrap = el.parentElement;
        if (!wrap) return;
        const centre = copyFit === 'above' ? portraitCopyCentre(stops[i], chapter, stage, layouts[i], orientation) : layouts[i]?.copyCentre;
        wrap.style.top = portrait && stops[i].portrait?.copy ? `${Math.round(centre)}px` : '';
      });

      // The current stop, written to the DOM — never React state.
      let current = -1;
      let notified = null;
      // `report` is false for the build's own first call: a rebuild (a resize) starts at stop 0
      // before ScrollTrigger says where the page really is, and the backdrop must not be sent
      // back to the first stop and forward again. It is told only what ScrollTrigger reports.
      const markStop = (progress, report = true) => {
        const idx = stopAt(progress, timeline);
        const listener = stopListenerRef?.current;
        if (report && listener && notified !== stops[idx].id) {
          notified = stops[idx].id;
          listener(notified);
        }
        if (idx === current) return;
        current = idx;
        root.setAttribute('data-stop', stops[idx].id);
        copies.forEach((el, i) => {
          el.setAttribute('aria-hidden', i === idx ? 'false' : 'true');
          el.style.pointerEvents = i === idx ? 'auto' : 'none';
        });
      };
      markStop(0, false);

      // Until this build's trigger has measured itself and put the visitor back at their place,
      // nothing it reports is where they are: it is not remembered and the backdrop is not told.
      let settled = false;
      const settle = (self) => {
        if (settled) return;
        // A trigger's first refresh can leave its progress at 0 until the next scroll.
        self.update();
        settled = true;
        const place = placeRef.current;
        const length = self.end - self.start;
        if (place === null) {
          placeRef.current = self.progress;
        } else if (Math.abs(self.progress - place) * length >= 1) {
          self.scroll(Math.round(self.start + place * length));
          self.update();
        }
      };

      // How far the story scrolls, fixed for this build. Were it read from the window at every
      // refresh, ScrollTrigger's own refresh after a resize would stretch the story under a
      // visitor who has not moved, and they would be at another stop until the rebuild caught up.
      const scrollLength = Math.round(timeline.totalWeight * window.innerHeight);

      const tl = gsap.timeline({
        defaults: { ease: easeMove },
        scrollTrigger: {
          trigger: root,
          start: 'top top',
          end: `+=${scrollLength}`,
          pin: true,
          scrub: true,
          anticipatePin: 1,
          // Several pins on one page: the key's presence turns on ScrollTrigger's sort, and at equal
          // priority it orders EVERY trigger by page position (DOM order) — an earlier pin's spacer
          // then counts for the later pins AND for the unpinned reveals between them. A per-index
          // negative priority would sort a pin after every default-priority trigger below it.
          refreshPriority: 0,
          onUpdate: (self) => {
            // A refresh moves the page under the visitor; only a scroll moves the visitor.
            if (settled && !ScrollTrigger.isRefreshing) placeRef.current = self.progress;
            markStop(self.progress, settled);
          },
          onRefresh: (self) => {
            settle(self);
            markStop(self.progress);
          },
        },
      });

      // The entrance: stop 0 is the state after it; the chapter builds it with fromTo + immediateRender.
      const enterSeg = timeline.segments.find((g) => g.kind === 'enter');
      if (enterSeg && chapter.entrance) {
        const win = (key) => windowTimes(enterSeg, windowOf(first, key));
        chapter.entrance({ tl, seg: enterSeg, B: first, q, win, stage, blurCapable, stops, px: { to: resolved[0] } });
      }

      for (const seg of timeline.segments) {
        if (seg.kind !== 'travel') continue;
        const A = stops[seg.from];
        const B = stops[seg.to];
        const w = seg.end - seg.start;
        const win = (key) => windowTimes(seg, windowOf(B, key));

        // Actors: pose over the whole travel; opacity in its fade window; screens crossfade.
        for (const [name, to] of Object.entries(B.actors)) {
          const from = A.actors[name];
          const el = actorEl(name);
          const px = resolved[seg.to][name];
          // A satellite docked to the same host at both ends rides the host's move window + ease.
          const motion = travelMotion(from, to, B);
          if (motion.move) {
            // Two eases, one subject: position anticipates (follows the scroll, arcs back, settles
            // at the target); scale settles on its own smootherstep. Same window, so they land together.
            // No `anticipate` (k = 0) and the y axis is the same smootherstep as x and scale.
            const m = windowTimes(seg, motion.move);
            const k = motion.anticipate;
            tl.to(el, { y: px.y, duration: m.duration, ease: k ? (t) => easeAnticipate(t, k) : easeMove }, m.at);
            tl.to(el, { x: px.x, scale: px.scale, duration: m.duration }, m.at);
          } else {
            tl.to(el, { x: px.x, y: px.y, scale: px.scale, duration: w }, seg.start);
          }
          // `z`: a per-stop zIndex, set (never tweened) at the pose's `zAt` fraction of the travel —
          // so a satellite can drop under its host for one stop. A timeline set reverses on scrub.
          const zc = zIndexChange(from, to);
          if (zc) tl.set(el, { zIndex: zc.zIndex }, seg.start + zc.zAt * w);
          const o0 = from.opacity ?? 1;
          const o1 = to.opacity ?? 1;
          if (o0 !== o1) {
            const f = windowTimes(seg, to.fade ?? windowOf(B, o1 > o0 ? 'fadeIn' : 'fadeOut'));
            tl.to(el, { opacity: o1, duration: f.duration, ease: 'none' }, f.at);
          }
          if (from.screen && to.screen && from.screen !== to.screen) {
            // A pose may set its own crossfade window (`screenFade`), as it may its `fade`.
            const s = windowTimes(seg, to.screenFade ?? windowOf(B, 'screen'));
            tl.to(layerEl(name, from.screen), { opacity: 0, duration: s.duration, ease: 'none' }, s.at);
            tl.to(layerEl(name, to.screen), { opacity: 1, duration: s.duration, ease: 'none' }, s.at);
          }
        }

        // The chapter's own choreography for this travel.
        const ctx = { tl, seg, A, B, q, win, stage, blurCapable, stops, px: { from: resolved[seg.from], to: resolved[seg.to] } };
        for (const action of chapter.actions) action(ctx);

        // Copy: leaves opposite to travel, arrives from it; blur only where it is cheap.
        const ends = copyEndpoints(seg.dir, stage, portrait ? COPY_TRAVEL_PORTRAIT : COPY_TRAVEL);
        const out = win('copyOut');
        const inn = win('copyIn');
        if (A.copyExit === 'scroll') {
          // Leaves like page content: 1 vh of scroll = 1 viewport height of travel, linear, gone by
          // the end of its fade. (Timeline units are viewport heights.)
          tl.to(copyEl(A.id), { x: 0, y: -out.duration * window.innerHeight, duration: out.duration, ease: 'none' }, out.at);
        } else {
          tl.to(copyEl(A.id), { x: ends.out.x, y: ends.out.y, duration: w }, seg.start);
        }
        tl.to(copyEl(A.id), { opacity: 0, duration: out.duration, ease: 'none' }, out.at);
        tl.fromTo(copyEl(B.id), { x: ends.in.x, y: ends.in.y }, { x: 0, y: 0, duration: w, immediateRender: false }, seg.start);
        tl.to(copyEl(B.id), { opacity: 1, duration: inn.duration, ease: 'none' }, inn.at);
        if (blurCapable) {
          tl.to(copyEl(A.id), { filter: 'blur(8px)', duration: out.duration, ease: 'none' }, out.at);
          tl.fromTo(copyEl(B.id), { filter: 'blur(8px)' }, { filter: 'blur(0px)', duration: inn.duration, ease: 'none', immediateRender: false }, inn.at);
        }
      }

      // A dummy tween at the end holds the final dwell (a timeline is as long as its last child).
      tl.to({}, { duration: 0.001 }, timeline.totalWeight - 0.001);

      // A timeline's trigger measures itself a tick after it is made. A rebuild cannot wait that
      // long: the page would be painted short and scrolled to the top first. The timeline is
      // complete here, so measure now, which also puts the visitor back (`settle`).
      if (placeRef.current !== null) tl.scrollTrigger.refresh();

      // First frame is posed — reveal the stage (it stays hidden until this
      // attribute lands so pre-JS paint never shows every stop stacked).
      root.setAttribute('data-story-ready', '');

      applyDebugPosition(tl.scrollTrigger, timeline, chapter, index);
      if (import.meta.env.DEV) exposeStory(chapter.id, tl.scrollTrigger, timeline, stops);
    },
    { scope, dependencies: [stage.width, stage.height, blurCapable, chapter, index, copyFit], revertOnUpdate: true },
  );
}

/**
 * Dev-only: the pin's live scroll range + the pure `buildTimeline` output on
 * `window.__story[chapterId]`, for scripts/qa/motion-audit.mjs. `start` / `end` are getters over
 * the ScrollTrigger, so a refresh after the build is read live; a rebuild reassigns the entry.
 */
function exposeStory(id, st, timeline, stops) {
  if (typeof window === 'undefined' || !st) return;
  const store = window.__story || (window.__story = {});
  store[id] = {
    get start() { return st.start; },
    get end() { return st.end; },
    totalWeight: timeline.totalWeight,
    segments: timeline.segments,
    stops: stops.map((s) => s.id),
  };
}

function applyDebugPosition(st, timeline, chapter, index) {
  if (debugApplied.has(chapter.id) || typeof window === 'undefined' || !st) return;
  const target = parseDebugTarget(new URLSearchParams(window.location.search), chapter, index);
  if (!target) return;
  const s = target.s ?? stopCenterS(target.stop, timeline);
  debugApplied.add(chapter.id);
  // After useSmoothScroll's 300 ms settle-refresh, so the pin's start/end are final.
  window.setTimeout(() => {
    ScrollTrigger.refresh();
    window.scrollTo(0, st.start + s * (st.end - st.start));
  }, 400);
}
