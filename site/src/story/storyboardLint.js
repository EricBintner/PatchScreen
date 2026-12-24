/**
 * Static checks over a chapter module — pure, no DOM. Returns an array of problems; empty = ok.
 * Run it in the tests for every chapter so a storyboard typo fails before anyone scrolls.
 * `env` is the build environment (`import.meta.env` in a test): a stop or panel carrying a
 * `flag` must be absent unless `env[flag] === '1'` — the chapter module filters them at build
 * time, and this is what proves it did.
 */
export function storyboardLint(chapter, env = {}) {
  const problems = [];
  const say = (msg) => problems.push(msg);
  if (!chapter || typeof chapter !== 'object') return ['chapter is not an object'];
  const stops = chapter.stops ?? [];
  const actors = chapter.actors ?? [];
  const copy = chapter.copy ?? {};
  const slots = chapter.slots ?? {};
  const panels = chapter.panels ?? [];
  const actorByName = new Map(actors.map((a) => [a.name, a]));

  // Ids unique: stops, actors, panels.
  const dupes = (items, label) => {
    const seen = new Set();
    for (const id of items) {
      if (seen.has(id)) say(`${label} id "${id}" is declared more than once`);
      seen.add(id);
    }
  };
  dupes(stops.map((s) => s.id), 'stop');
  dupes(actors.map((a) => a.name), 'actor');
  dupes(panels.map((p) => p.id), 'panel');
  if (stops.length === 0) say('chapter has no stops');

  // Every panel is the end state of a stop (a gated stop that is off must take its panel with it).
  const stopIds = new Set(stops.map((s) => s.id));
  for (const p of panels) {
    if (!stopIds.has(p.id)) say(`panel "${p.id}" names no stop`);
  }

  // Flags: a gated stop / panel is present only while its flag is '1' in the build environment.
  const flagOff = (flag) => typeof flag === 'string' && (env ?? {})[flag] !== '1';
  for (const s of stops) {
    if (flagOff(s.flag)) say(`stop "${s.id}" is gated by ${s.flag}, which is not '1' — filter it out at build time`);
  }
  for (const p of panels) {
    if (flagOff(p.flag)) say(`panel "${p.id}" is gated by ${p.flag}, which is not '1' — filter it out at build time`);
  }

  stops.forEach((stop, i) => {
    // Every stop poses every actor — the engine tweens each actor from its previous pose, so a
    // missing pose is a crash (or an actor frozen in place). Hidden = `opacity: 0`, docked or not.
    for (const a of actors) {
      if (!stop.actors?.[a.name]) say(`stop "${stop.id}" does not pose actor "${a.name}"`);
    }

    // Weights positive; `enter` (the entrance before the first dwell) belongs to the first stop only.
    if (stop.dwell !== undefined && !(stop.dwell > 0)) say(`stop "${stop.id}" has a non-positive dwell`);
    if (i > 0 && stop.travel !== undefined && !(stop.travel > 0)) say(`stop "${stop.id}" has a non-positive travel`);
    if (stop.enter !== undefined && !(stop.enter > 0)) say(`stop "${stop.id}" has a non-positive enter`);
    if (i > 0 && stop.enter !== undefined) say(`stop "${stop.id}" declares enter, which only the first stop may`);

    // Copy: an entry per stop (title + body, a render, or a frame); the slot must exist unless framed.
    const entry = copy[stop.id];
    const hasText = entry && entry.title !== undefined && entry.body !== undefined;
    if (!entry || !(hasText || typeof entry.render === 'function' || typeof entry.frame === 'function')) {
      say(`stop "${stop.id}" has no copy entry (title + body, render, or frame)`);
    } else if (!entry.frame && !slots[stop.copy]) {
      say(`stop "${stop.id}" uses slot "${stop.copy}", which the chapter does not declare`);
    }

    // Poses: declared actors only; screens name declared layers; docks name a host posed here.
    for (const [name, pose] of Object.entries(stop.actors ?? {})) {
      const actor = actorByName.get(name);
      if (!actor) { say(`stop "${stop.id}" poses an undeclared actor "${name}"`); continue; }
      if (pose.screen !== undefined && !(actor.layers ?? []).includes(pose.screen)) {
        say(`stop "${stop.id}" shows screen "${pose.screen}" on "${name}", which declares no such layer`);
      }
      if (pose.dock) {
        const host = actorByName.get(pose.dock.to);
        if (!actor.satellite) say(`stop "${stop.id}" docks "${name}", which is not a satellite`);
        if (!host || host.satellite) say(`stop "${stop.id}" docks "${name}" to "${pose.dock.to}", which is not a host actor`);
        else if (!stop.actors[pose.dock.to]) say(`stop "${stop.id}" docks "${name}" to "${pose.dock.to}", which this stop does not pose`);
        if (!pose.dock.at || typeof pose.dock.at.x !== 'number' || typeof pose.dock.at.y !== 'number') {
          say(`stop "${stop.id}" docks "${name}" without a numeric at: { x, y }`);
        }
      } else if (typeof pose.w !== 'number' || !(pose.w > 0)) {
        say(`stop "${stop.id}" poses "${name}" without a positive w`);
      }
      // z-order: `z` is a number; `zAt` is a fraction of the travel and needs a `z` to land.
      if (pose.z !== undefined && typeof pose.z !== 'number') say(`stop "${stop.id}" poses "${name}" with a non-numeric z`);
      if (pose.zAt !== undefined) {
        if (pose.z === undefined) say(`stop "${stop.id}" poses "${name}" with zAt but no z`);
        if (typeof pose.zAt !== 'number' || pose.zAt < 0 || pose.zAt > 1) say(`stop "${stop.id}" poses "${name}" with zAt outside 0…1`);
      }
      // Anticipation only shapes a move.
      if (pose.anticipate !== undefined && pose.move === undefined && !pose.dock) {
        say(`stop "${stop.id}" poses "${name}" with anticipate but no move`);
      }
    }

    // Portrait (tablet spec 2026-10-14, D3) and phone (the phone story) blocks: overrides only
    // actors this stop poses, geometry only (a dock follows its host and may not change by
    // orientation), a positive w where given, and a declared slot. A phone block needs a portrait
    // block under it (a phone is a narrower portrait).
    for (const tier of ['portrait', 'phone']) {
      const blk = stop[tier];
      if (blk === undefined) continue;
      if (!blk || typeof blk !== 'object') { say(`stop "${stop.id}" has a ${tier} block that is not an object`); continue; }
      for (const [name, over] of Object.entries(blk.actors ?? {})) {
        if (!stop.actors?.[name]) say(`stop "${stop.id}" overrides "${name}" in ${tier}, which it does not pose`);
        if (!over || typeof over !== 'object') { say(`stop "${stop.id}" has a ${tier} override for "${name}" that is not an object`); continue; }
        if (over.w !== undefined && !(typeof over.w === 'number' && over.w > 0)) say(`stop "${stop.id}" poses "${name}" in ${tier} without a positive w`);
        if (over.dock !== undefined) say(`stop "${stop.id}" re-docks "${name}" in ${tier} — a dock follows its host and may not change by orientation`);
        if (over.dy !== undefined && typeof over.dy !== 'number') say(`stop "${stop.id}" poses "${name}" in ${tier} with a non-numeric dy`);
        if (over.centre !== undefined && typeof over.centre !== 'boolean') say(`stop "${stop.id}" poses "${name}" in ${tier} with a non-boolean centre`);
      }
      if (blk.copy !== undefined && !slots[blk.copy]) say(`stop "${stop.id}" uses ${tier} slot "${blk.copy}", which the chapter does not declare`);
      if (blk.own !== undefined && typeof blk.own !== 'boolean') say(`stop "${stop.id}" has a non-boolean ${tier} own`);
      if (tier === 'phone' && !stop.portrait) say(`stop "${stop.id}" has a phone block but no portrait block under it`);
    }
  });

  return problems;
}
