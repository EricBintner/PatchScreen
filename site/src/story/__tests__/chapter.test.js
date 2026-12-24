import { describe, it, expect } from 'vitest';
import { resolvePoses, poseToPx } from '../stageEngine';
import { storyboardLint } from '../storyboardLint';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { defineChapter, DEFAULT_SLOTS, headingTag } from '../chapter';
import { parseDebugTarget } from '../debugTarget';
import { landing } from '../landing/chapter';
import { StoryCopy } from '../StoryCopy';

// ScrollTrigger registers a matchMedia at import; jsdom has none. Stub it, then import.
window.matchMedia ??= () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
const { StackedChapter } = await import('../StackedChapter');

const stage = { width: 1000, height: 800 };
const mac = { name: 'mac', native: { w: 800, h: 680 }, layers: ['a', 'b'], render: () => null };
const phone = { name: 'phone', native: { w: 390, h: 844 }, layers: ['a'], render: () => null };
const row = { name: 'row', native: { w: 560, h: 64 }, satellite: true, render: () => null };
const actors = [mac, phone, row];

describe('resolvePoses', () => {
  it('resolves hosts through poseToPx, opacity defaulting to 1', () => {
    const stop = { id: 's', actors: { mac: { x: 0.2, y: -0.1, w: 0.5 }, phone: { x: 0, y: 0, w: 0.2, opacity: 0 } } };
    const r = resolvePoses(stop, stage, actors);
    expect(r.mac).toEqual({ ...poseToPx(stop.actors.mac, mac.native, stage), opacity: 1 });
    expect(r.phone).toEqual({ ...poseToPx(stop.actors.phone, phone.native, stage), opacity: 0 });
    expect(r.row).toBeUndefined();
  });
  it('docks a satellite at the host centre + (at − native/2) · hostScale, scaled by the host times w', () => {
    const stop = {
      id: 's',
      actors: {
        // The satellite is listed BEFORE its host: hosts still resolve first.
        row: { dock: { to: 'mac', at: { x: 400, y: 100 }, w: 0.5 }, opacity: 0.8 },
        mac: { x: 0.2, y: -0.1, w: 0.5 },
      },
    };
    const r = resolvePoses(stop, stage, actors);
    const s = r.mac.scale;
    expect(r.row.x).toBeCloseTo(r.mac.x + (400 - 400) * s);
    expect(r.row.y).toBeCloseTo(r.mac.y + (100 - 340) * s);
    expect(r.row.scale).toBeCloseTo(s * 0.5);
    expect(r.row.opacity).toBe(0.8);
  });
  it('docks at scale 1 relative to the host by default', () => {
    const stop = { id: 's', actors: { mac: { x: 0, y: 0, w: 0.5 }, row: { dock: { to: 'mac', at: { x: 0, y: 0 } } } } };
    const r = resolvePoses(stop, stage, actors);
    expect(r.row.scale).toBeCloseTo(r.mac.scale);
    expect(r.row.x).toBeCloseTo(-400 * r.mac.scale);
    expect(r.row.y).toBeCloseTo(-340 * r.mac.scale);
  });
  it('a dock-to-dock travel is a FLIP: the same native point on two hosts gives two px targets', () => {
    const a = resolvePoses({ id: 'a', actors: { phone: { x: -0.3, y: 0, w: 0.2 }, row: { dock: { to: 'phone', at: { x: 195, y: 200 } } } } }, stage, actors);
    const b = resolvePoses({ id: 'b', actors: { mac: { x: 0.3, y: 0, w: 0.5 }, row: { dock: { to: 'mac', at: { x: 400, y: 200 } } } } }, stage, actors);
    expect(a.row.x).toBeLessThan(0);
    expect(b.row.x).toBeGreaterThan(0);
    expect(a.row.scale).not.toBeCloseTo(b.row.scale);
  });
  it('throws a clear error when the dock host is missing from the stop', () => {
    const stop = { id: 'lonely', actors: { row: { dock: { to: 'mac', at: { x: 0, y: 0 } } } } };
    expect(() => resolvePoses(stop, stage, actors)).toThrow(/stop "lonely" docks "row" to "mac"/);
  });
  it('throws when the dock names a satellite or an unknown actor', () => {
    const r2 = { name: 'row2', native: { w: 10, h: 10 }, satellite: true, render: () => null };
    const stop = { id: 's', actors: { row2: { x: 0, y: 0, w: 0.1 }, row: { dock: { to: 'row2', at: { x: 0, y: 0 } } } } };
    expect(() => resolvePoses(stop, stage, [...actors, r2])).toThrow(/not a host actor/);
    expect(() => resolvePoses({ id: 's', actors: { row: { dock: { to: 'nope', at: { x: 0, y: 0 } } } } }, stage, actors)).toThrow(/not a host actor/);
  });
  it('an undeclared actor throws', () => {
    expect(() => resolvePoses({ id: 's', actors: { ghost: { x: 0, y: 0, w: 0.1 } } }, stage, actors)).toThrow(/undeclared actor "ghost"/);
  });
  it('a satellite without a dock resolves like any actor', () => {
    const pose = { x: 0.1, y: 0.2, w: 0.3, opacity: 0.5 };
    const r = resolvePoses({ id: 's', actors: { row: pose } }, stage, actors);
    expect(r.row).toEqual({ ...poseToPx(pose, row.native, stage), opacity: 0.5 });
  });
});

describe('defineChapter', () => {
  it('fills defaults and normalises slots', () => {
    const c = defineChapter({ id: 'x', stops: [], actors: [], slots: { only: 'left-0' } });
    expect(c.label).toBe('x');
    expect(c.actions).toEqual([]);
    expect(c.panels).toEqual([]);
    expect(c.copy).toEqual({});
    expect(typeof c.rest).toBe('function');
    expect(c.slots.only).toEqual({ at: 'left-0', align: 'items-start' });
    expect(defineChapter({ id: 'y', stops: [], actors: [] }).slots).toEqual(DEFAULT_SLOTS);
  });
  it('requires an id', () => {
    expect(() => defineChapter({})).toThrow(/string id/);
  });
});

describe('headingLevel', () => {
  it('headingTag is h2 unless asked for h3', () => {
    expect(headingTag()).toBe('h2');
    expect(headingTag('h2')).toBe('h2');
    expect(headingTag('h3')).toBe('h3');
    expect(headingTag(3)).toBe('h3');
    expect(headingTag('h1')).toBe('h2');
  });
  const chapter = defineChapter({
    id: 'h',
    actors: [mac],
    copy: { a: { title: 'Title A', body: 'Body A' }, b: { render: () => h('h4', null, 'Own markup') } },
    stops: [
      { id: 'a', copy: 'left', actors: { mac: { x: 0, y: 0, w: 0.5 } } },
      { id: 'b', copy: 'left', actors: { mac: { x: 0, y: 0, w: 0.5 } } },
    ],
    panels: [{ id: 'a', title: 'Panel A', body: 'Body A', render: () => null }],
  });
  it('StoryCopy renders stop titles as h2 by default and h3 on request; a render entry owns its markup', () => {
    const h2 = renderToStaticMarkup(h(StoryCopy, { chapter }));
    expect(h2).toContain('<h2 class="text-3xl lg:text-4xl font-semibold tracking-display leading-[1.1] text-ink text-balance">Title A</h2>');
    expect(h2).toContain('<h4>Own markup</h4>');
    expect(h2).not.toContain('<h3');
    const h3 = renderToStaticMarkup(h(StoryCopy, { chapter, headingLevel: 'h3' }));
    expect(h3).toContain('<h3 class="text-3xl lg:text-4xl font-semibold tracking-display leading-[1.1] text-ink text-balance">Title A</h3>');
    expect(h3).toContain('<h4>Own markup</h4>');
    expect(h3).not.toContain('<h2');
    expect(renderToStaticMarkup(h(StoryCopy, { chapter, headingLevel: 'h2' }))).toBe(h2);
  });
  it('StackedChapter renders panel titles as h2 by default and h3 on request', () => {
    const h2 = renderToStaticMarkup(h(StackedChapter, { chapter }));
    expect(h2).toContain('<h2 class="text-3xl font-semibold tracking-display leading-[1.1] text-ink mb-3 text-balance">Panel A</h2>');
    const h3 = renderToStaticMarkup(h(StackedChapter, { chapter, headingLevel: 'h3' }));
    expect(h3).toContain('<h3 class="text-3xl font-semibold tracking-display leading-[1.1] text-ink mb-3 text-balance">Panel A</h3>');
    expect(h3).not.toContain('<h2');
  });
  it('the landing keeps h2 on every stop and panel title', () => {
    // The closing pricing block needs the pricing provider; it renders its own markup (no stop title) so it is stubbed out here.
    const story = renderToStaticMarkup(h(StoryCopy, { chapter: { ...landing, copy: { ...landing.copy, close: { render: () => null } } } }));
    expect(story.match(/<h2 /g)?.length).toBe(3); // vault · review · fill (hero is a frame, close a render)
    expect(story).not.toContain('<h3');
    const stacked = renderToStaticMarkup(h(StackedChapter, { chapter: { ...landing, stackedTail: undefined } }));
    // The mockups inside the panels carry their own headings; count the panel titles by their class.
    expect(stacked.split('<h2 class="text-3xl font-semibold tracking-display leading-[1.1] text-ink mb-3 text-balance">').length - 1).toBe(3);
    expect(stacked).not.toContain('<h3 class="text-3xl font-semibold');
  });
});

describe('storyboardLint', () => {
  const ok = () => defineChapter({
    id: 'ok',
    actors: [mac, phone, row],
    copy: { a: { title: 'A', body: 'a' }, b: { render: () => null }, c: { frame: () => null } },
    stops: [
      { id: 'a', dwell: 0.5, copy: 'left', actors: { mac: { x: 0, y: 0, w: 0.5, screen: 'a' }, phone: { x: 0, y: 0, w: 0.2, screen: 'a' }, row: { dock: { to: 'mac', at: { x: 1, y: 2 } } } } },
      { id: 'b', travel: 1, dwell: 0.5, copy: 'center', actors: { mac: { x: 0, y: 0, w: 0.5, screen: 'b' }, phone: { x: 0, y: 0, w: 0.2, screen: 'a' }, row: { x: 0, y: 0, w: 0.1 } } },
      { id: 'c', travel: 1, dwell: 0.5, copy: 'nowhere', actors: { mac: { x: 0, y: 0, w: 0.5, screen: 'b' }, phone: { x: 0, y: 0, w: 0.2, screen: 'a' }, row: { dock: { to: 'phone', at: { x: 1, y: 2 } } } } },
    ],
  });
  const lintWith = (mutate) => { const c = ok(); mutate(c); return storyboardLint(c); };

  it('passes a well-formed chapter', () => {
    expect(storyboardLint(ok())).toEqual([]);
  });
  it('flags a stop with no copy entry', () => {
    expect(lintWith((c) => { delete c.copy.a; })).toEqual([expect.stringMatching(/stop "a" has no copy entry/)]);
    expect(lintWith((c) => { c.copy.a = { title: 'only' }; })).toEqual([expect.stringMatching(/stop "a" has no copy entry/)]);
  });
  it('portrait (tablet spec 2026-10-14): a block may override posed actors only, geometry only, with a declared slot', () => {
    expect(lintWith((c) => { c.stops[0].portrait = { copy: 'top', actors: { mac: { x: 0, y: 0.15, w: 0.9 } } }; })).toEqual([]);
    expect(lintWith((c) => { c.stops[0].portrait = { copy: 'top' }; })).toEqual([]);
    expect(lintWith((c) => { c.stops[0].portrait = { copy: 'nowhere' }; })).toEqual([expect.stringMatching(/portrait slot "nowhere"/)]);
    expect(lintWith((c) => { c.stops[0].portrait = { actors: { ghost: { x: 0 } } }; })).toEqual([expect.stringMatching(/overrides "ghost" in portrait, which it does not pose/)]);
    expect(lintWith((c) => { c.stops[0].portrait = { actors: { mac: { w: 0 } } }; })).toEqual([expect.stringMatching(/"mac" in portrait without a positive w/)]);
    expect(lintWith((c) => { c.stops[0].portrait = { actors: { row: { dock: { to: 'phone', at: { x: 1, y: 2 } } } } }; })).toEqual([expect.stringMatching(/re-docks "row" in portrait/)]);
    expect(lintWith((c) => { c.stops[0].portrait = 'top'; })).toEqual([expect.stringMatching(/portrait block that is not an object/)]);
  });
  it('flags a slot the chapter does not declare, unless the entry is a frame', () => {
    expect(lintWith((c) => { c.stops[0].copy = 'nowhere'; })).toEqual([expect.stringMatching(/slot "nowhere"/)]);
    expect(lintWith((c) => { c.stops[2].copy = 'still-nowhere'; })).toEqual([]);
  });
  it('flags a screen the actor does not declare', () => {
    expect(lintWith((c) => { c.stops[1].actors.phone.screen = 'b'; })).toEqual([expect.stringMatching(/screen "b" on "phone"/)]);
  });
  it('flags a dock to a non-host, to a host not posed in the stop, and on a non-satellite', () => {
    expect(lintWith((c) => { c.stops[0].actors.row.dock.to = 'row'; })).toEqual([expect.stringMatching(/to "row", which is not a host/)]);
    expect(lintWith((c) => { c.stops[0].actors.row.dock.to = 'ghost'; })).toEqual([expect.stringMatching(/to "ghost", which is not a host/)]);
    expect(lintWith((c) => { delete c.stops[2].actors.phone; })).toEqual([
      expect.stringMatching(/stop "c" does not pose actor "phone"/),
      expect.stringMatching(/to "phone", which this stop does not pose/),
    ]);
    expect(lintWith((c) => { c.stops[1].actors.mac.dock = { to: 'phone', at: { x: 0, y: 0 } }; })).toEqual([expect.stringMatching(/docks "mac", which is not a satellite/)]);
    expect(lintWith((c) => { c.stops[0].actors.row.dock.at = { x: 'no' }; })).toEqual([expect.stringMatching(/without a numeric at/)]);
  });
  it('flags non-positive weights', () => {
    expect(lintWith((c) => { c.stops[0].dwell = 0; })).toEqual([expect.stringMatching(/non-positive dwell/)]);
    expect(lintWith((c) => { c.stops[1].travel = -1; })).toEqual([expect.stringMatching(/non-positive travel/)]);
  });
  it('flags ANY stop that does not pose every actor (the engine tweens from the previous pose), and an undeclared actor', () => {
    expect(lintWith((c) => { delete c.stops[0].actors.phone; })).toEqual([expect.stringMatching(/stop "a" does not pose actor "phone"/)]);
    // A later stop leaving a satellite out: previously a runtime TypeError in useStory, now a lint failure.
    expect(lintWith((c) => { delete c.stops[1].actors.row; })).toEqual([expect.stringMatching(/stop "b" does not pose actor "row"/)]);
    expect(lintWith((c) => { c.stops[1].actors.ghost = { x: 0, y: 0, w: 1 }; })).toEqual([expect.stringMatching(/undeclared actor "ghost"/)]);
  });
  it('flags a panel that names no stop (a gated stop that is off must take its panel with it)', () => {
    expect(lintWith((c) => { c.panels = [{ id: 'a' }, { id: 'draft' }]; })).toEqual([expect.stringMatching(/panel "draft" names no stop/)]);
    expect(lintWith((c) => { c.panels = [{ id: 'a' }, { id: 'c' }]; })).toEqual([]);
  });
  it('accepts enter on the first stop only, positive', () => {
    expect(lintWith((c) => { c.stops[0].enter = 0.6; })).toEqual([]);
    expect(lintWith((c) => { c.stops[0].enter = 0; })).toEqual([expect.stringMatching(/stop "a" has a non-positive enter/)]);
    expect(lintWith((c) => { c.stops[1].enter = 0.5; })).toEqual([expect.stringMatching(/stop "b" declares enter, which only the first stop may/)]);
  });
  it('flags a pose without a positive w (docks excepted)', () => {
    expect(lintWith((c) => { delete c.stops[1].actors.row.w; })).toEqual([expect.stringMatching(/poses "row" without a positive w/)]);
  });
  it('accepts a numeric z and a zAt in 0…1 beside it; flags the rest', () => {
    expect(lintWith((c) => { c.stops[0].actors.row.z = 0; c.stops[1].actors.row.z = 3; c.stops[1].actors.row.zAt = 0.4; })).toEqual([]);
    expect(lintWith((c) => { c.stops[0].actors.row.z = 'top'; })).toEqual([expect.stringMatching(/"row" with a non-numeric z/)]);
    expect(lintWith((c) => { c.stops[1].actors.mac.zAt = 0.5; })).toEqual([expect.stringMatching(/"mac" with zAt but no z/)]);
    expect(lintWith((c) => { c.stops[1].actors.mac.z = 1; c.stops[1].actors.mac.zAt = 1.5; })).toEqual([expect.stringMatching(/"mac" with zAt outside/)]);
  });
  it('flags anticipate without a move (a docked satellite may ride its host\'s move)', () => {
    expect(lintWith((c) => { c.stops[1].actors.mac.anticipate = 0.5; })).toEqual([expect.stringMatching(/"mac" with anticipate but no move/)]);
    expect(lintWith((c) => { c.stops[1].actors.mac.move = [0, 0.5]; c.stops[1].actors.mac.anticipate = 0.5; })).toEqual([]);
    expect(lintWith((c) => { c.stops[2].actors.row.anticipate = 0; })).toEqual([]);
  });
  it('a flagged stop and panel pass only while the flag is "1" in env', () => {
    const gate = (c) => {
      c.stops.push({ id: 'draft', flag: 'VITE_FEATURE_AI_DRAFTER', travel: 1, dwell: 0.5, copy: 'left', actors: { mac: { x: 0, y: 0, w: 0.5, screen: 'b' }, phone: { x: 0, y: 0, w: 0.2, screen: 'a' }, row: { x: 0, y: 0, w: 0.1 } } });
      c.copy.draft = { title: 'D', body: 'd' };
      c.panels = [{ id: 'draft', flag: 'VITE_FEATURE_AI_DRAFTER' }];
    };
    const on = () => { const c = ok(); gate(c); return c; };
    expect(storyboardLint(on(), { VITE_FEATURE_AI_DRAFTER: '1' })).toEqual([]);
    // Flag off (or no env at all): the module should have filtered both out at build time.
    expect(storyboardLint(on(), { VITE_FEATURE_AI_DRAFTER: '0' })).toEqual([
      expect.stringMatching(/stop "draft" is gated by VITE_FEATURE_AI_DRAFTER/),
      expect.stringMatching(/panel "draft" is gated by VITE_FEATURE_AI_DRAFTER/),
    ]);
    expect(storyboardLint(on(), {})).toHaveLength(2);
    expect(storyboardLint(on())).toHaveLength(2);
    expect(storyboardLint(on(), { VITE_FEATURE_AI_DRAFTER: true })).toHaveLength(2); // the literal string '1', as Vite exposes it
    // Filtered correctly: the stop AND its panel are gone — clean with the flag off.
    const filtered = () => { const c = on(); c.stops = c.stops.filter((s) => s.flag === undefined); c.panels = c.panels.filter((p) => p.flag === undefined); return c; };
    expect(storyboardLint(filtered(), { VITE_FEATURE_AI_DRAFTER: '0' })).toEqual([]);
    // The stop filtered but the panel left behind: the existing orphan check catches it.
    const orphan = () => { const c = on(); c.stops = c.stops.filter((s) => s.flag === undefined); return c; };
    expect(storyboardLint(orphan(), { VITE_FEATURE_AI_DRAFTER: '0' })).toEqual([
      expect.stringMatching(/panel "draft" names no stop/),
      expect.stringMatching(/panel "draft" is gated by VITE_FEATURE_AI_DRAFTER/),
    ]);
  });
  it('flags duplicate ids', () => {
    expect(lintWith((c) => { c.stops[1].id = 'a'; })).toEqual([expect.stringMatching(/stop id "a"/)]);
    expect(lintWith((c) => { c.actors.push({ ...phone }); })).toEqual([expect.stringMatching(/actor id "phone"/)]);
    expect(lintWith((c) => { c.panels = [{ id: 'a' }, { id: 'a' }]; })).toEqual([expect.stringMatching(/panel id "a"/)]);
  });
  it('the landing chapter lints clean', () => {
    expect(storyboardLint(landing)).toEqual([]);
  });
  it('the landing sets no entrance, so its timeline has no enter segment', () => {
    expect(landing.stops[0].enter).toBeUndefined();
    expect(landing.entrance).toBeUndefined();
  });
});

describe('the landing chapter', () => {
  it('declares its actors, copy, actions and panels', () => {
    expect(landing.id).toBe('landing');
    expect(landing.actors.map((a) => a.name)).toEqual(['heroPhoto', 'tablet', 'synth', 'daw']);
    expect(landing.actors.some((a) => a.satellite)).toBe(false);
    expect(landing.stops.map((s) => s.id)).toEqual(['hero', 'screen', 'edit', 'recall', 'close']);
    expect(Object.keys(landing.copy).sort()).toEqual(['close', 'edit', 'hero', 'recall', 'screen']);
    expect(typeof landing.copy.hero.frame).toBe('function');
    expect(typeof landing.copy.close.render).toBe('function');
    expect(landing.actions).toHaveLength(1);
    expect(landing.panels.map((p) => p.id)).toEqual(['screen', 'edit', 'recall']);
    expect(typeof landing.posed).toBe('function');
  });
});

describe('parseDebugTarget', () => {
  const ch = { id: 'landing', stops: [{ id: 'hero' }, { id: 'vault' }, { id: 'review' }] };
  const other = { id: 'letters', stops: [{ id: 'library' }, { id: 'suggest' }] };
  const p = (qs) => new URLSearchParams(qs);
  it('bare forms target the chapter at index 0 only', () => {
    expect(parseDebugTarget(p('stop=review'), ch, 0)).toEqual({ stop: 2 });
    expect(parseDebugTarget(p('stop=1'), ch, 0)).toEqual({ stop: 1 });
    expect(parseDebugTarget(p('s=0.42'), ch, 0)).toEqual({ s: 0.42 });
    expect(parseDebugTarget(p('stop=review'), other, 1)).toBeNull();
    expect(parseDebugTarget(p('s=0.42'), other, 1)).toBeNull();
  });
  it('chapter-qualified forms target the named chapter at any index', () => {
    expect(parseDebugTarget(p('stop=letters.suggest'), other, 1)).toEqual({ stop: 1 });
    expect(parseDebugTarget(p('stop=Letters.SUGGEST'), other, 1)).toEqual({ stop: 1 });
    expect(parseDebugTarget(p('stop=letters.suggest'), ch, 0)).toBeNull();
    expect(parseDebugTarget(p('s=letters:0.5'), other, 1)).toEqual({ s: 0.5 });
    expect(parseDebugTarget(p('s=letters:0.5'), ch, 0)).toBeNull();
    expect(parseDebugTarget(p('s=letters:7'), other, 1)).toEqual({ s: 1 });
  });
  it('an unknown stop or no param is null', () => {
    expect(parseDebugTarget(p('stop=nope'), ch, 0)).toBeNull();
    expect(parseDebugTarget(p(''), ch, 0)).toBeNull();
  });
});
