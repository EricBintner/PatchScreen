# Landing page: one WebGL scene

Status: built on branch `site/landing-scene`; plan in [LANDING-SCENE-PLAN.md](LANDING-SCENE-PLAN.md). The source and tests are the reference for current behaviour.

Built differently from the text below, after looking at it in the browser:

- `resolveLandingPose` also takes the scene region's `aspect`. Only the `edit` view uses it, to lift the camera's aim on a tall region so the synth in front of the laptop stays out of frame. `editFraming.test.js` checks this against the real synth and laptop.
- The rule for how much height a narrow stage shows (`effectiveFrustumHeight`) moved from the engine into `scene/sceneState.js`, so the landing's poses and the engine share it.
- The scene region carries one accessible name (`role="img"`); the still and the canvas inside it are hidden from assistive tech.
- The `hero` and `close` stops show 0.74× the resting view's height, and `sync` 0.54×, because one synth and a laptop sat small in the near-square region.
- `SceneCanvas` hands its engine to a parent through an `onEngine` callback, not a ref prop.
- The closing headline uses the hero's size in the story column so it fits at 1024 wide.
Date: 2026-12-31.
Builds on: [SETUP-SCENE-CLARITY-DESIGN.md](SETUP-SCENE-CLARITY-DESIGN.md) (the `/setup/` scene, shipped).

## 1. Goal

The landing page (`/`) should say one thing first: **PatchScreen is a dedicated screen for your
classic synth**, in place of the synth's two-line display. Today the page opens on an AI photo that
shows neither a synth display nor a laptop, then moves through flat mock-up cards drawn in a
different style from `/setup/`.

This design replaces the photo and the mock-up cards with the `/setup/` scene: the same drawn
synth, laptop, tablet and cables, in one canvas that stays on stage for the whole page while the
copy changes beside it. `/setup/` stays as the second page and answers "how does it connect".

## 2. Decisions

| Question | Decision | Decided by |
| --- | --- | --- |
| How far does the WebGL go? | Whole page, one scene | Eric |
| What do the screens show? | Drawn panel at a distance; the real app when the camera is on the laptop | Recommendation, accepted |
| How does scroll drive the scene? | Each stop sets a pose and the scene eases to it. Not scrubbed. | Recommendation |
| Where does the scene sit? | A fixed region of the pinned stage: right 60% on landscape, lower 58% on portrait | Recommendation |
| Phones (under 744px wide) and reduced motion | Stacked page with still drawings, no WebGL, no three.js download | Recommendation |
| Can the visitor rotate the scene? | No. Rotation stays on `/setup/`. | Recommendation |
| Headline | "A dedicated screen for your classic synth." | Recommendation |

## 3. Storyboard

Six stops. Every stop is a cell of the existing scene model (`resolveScenePose`) at detail level
`idea`, with the camera and a few flags overridden. Devices never move between stops that share a
scenario; only the camera does.

| # | Stop id | Scenario | Camera | Laptop screen | Chips |
| --- | --- | --- | --- | --- | --- |
| 1 | `hero` | `one-synth` | Resting one-synth camera, unchanged | Drawn panel | Two-line display, PatchScreen |
| 2 | `sync` | `one-synth` | Same angles, pushed in to frame the synth's display and the laptop screen together | Drawn panel, knob and on-screen knob moving together | Two-line display, PatchScreen |
| 3 | `edit` | `one-synth` | Square on the laptop screen, which fills most of the region | Real app | None |
| 4 | `second` | `two-synths` | Resting two-synth camera, unchanged | Drawn panel | Laptop screen, tablet screen |
| 5 | `recall` | `with-daw` | Resting with-DAW camera, unchanged | Drawn panel | Laptop screen, tablet screen, DAW (muted) |
| 6 | `close` | `one-synth` | Resting one-synth camera | Drawn panel | None |

Notes:

- Stop 2 is the before and after: the two-line display beside the full screen, in one frame.
- Stop 3 is the only place the real app appears. The laptop frame stays a line drawing around it.
- Stop 4 turns the Wi-Fi link on (the scene model shows it only from `connect` up, so the landing
  pose sets `wifiLink.active` itself). No cable reaches the tablet, as on `/setup/`.
- Stop 5 shows the DAW monitor as a 50% graphite ghost with no cable, which is what the scene
  model already does at `idea`. That is the message: the DAW is optional.

Starting camera values for the two new framings, to be tuned by eye:

- `sync`: one-synth resting azimuth and elevation (22°, 27°); target halfway between the synth's
  `top` socket and the laptop's `screen` socket; `frustumHeight` 0.62 × the resting value.
- `edit`: target the laptop's `screen` socket; azimuth 4°, elevation 19° (the lid leans back
  19.5°, so that is square-on); `frustumHeight` 1.2 against a lid 1.62 wide and 1.04 tall. The
  engine already widens the view on a canvas narrower than 1.65:1, so one value serves both
  arrangements.

## 4. Copy

Final wording. Stops 3 and 5 keep today's titles.

1. `hero`
   - Title: A dedicated screen for your classic synth.
   - Body (unchanged): Connect your synth to your computer with a MIDI cable and control the whole
     instrument on screen—no more paging through a tiny display.
   - Note (unchanged): Free and open source for Mac, Windows, and Linux. Optional $9.99 iPad and
     Android apps coming soon — no subscription.
   - Buttons: View on GitHub (primary) · How it connects (to `/setup/`, replaces "Set Up Guide") ·
     Request a Synth.
2. `sync`
   - Title: Two lines on the synth. The whole sound on screen.
   - Body: Your synth shows one value at a time on a small display. PatchScreen shows all of it on
     your computer. Turn a knob on the hardware or drag on screen—both stay in sync.
3. `edit`
   - Title: See the whole sound at once.
   - Body: Shape filters, envelopes, and modulation visually, and browse all your patches in one
     place.
4. `second`
   - Title: A screen for every synth.
   - Body: Add a second synth and give it its own screen—a spare computer, or an iPad or tablet
     over Wi-Fi. No cable runs to the tablet.
5. `recall`
   - Title: Save patches with your song.
   - Body: PatchScreen runs on its own—no DAW needed. If you use one, drop the optional plugin onto
     a track, and your hardware synth jumps back to the sound you used when you reopen the project.
6. `close`
   - Title, body and meta unchanged. The "Set Up Guide" button becomes "See how it connects".

The header and footer keep their "Set Up" label.

## 5. Architecture

### 5.1 Shared scene module

The scene code moves out of `site/src/setup/` so two pages can use it without one importing the
other's folder. One mechanical commit, tests moved with it, no behaviour change:

| From | To |
| --- | --- |
| `setup/webgl/` | `scene/webgl/` |
| `setup/sceneState.js` | `scene/sceneState.js` |
| `setup/SetupStaticFallback.jsx` | `scene/SceneStaticFallback.jsx` |
| `setup/sections.js` | `scene/sections.js` |

`SetupCanvas.jsx` (494 lines) does two jobs: it runs the engine (dynamic import, context loss,
resize, chips from anchors, fallback switch) and it handles the `/setup/` gestures. The first job
becomes `scene/SceneCanvas.jsx`, which takes a `pose` and a `fallback` element. `SetupCanvas`
becomes `SceneCanvas` plus the orbit gesture.

### 5.2 Landing pose

New pure module `story/landing/landingPose.js`:

```js
resolveLandingPose({ stopId, spread })
// → the same pose shape resolveScenePose returns, plus `stopId` and `screens`
```

It calls `resolveScenePose` for the stop's scenario at `idea`, then overrides `camera`,
`callouts`, `wifiLink` and `screens` as section 3 says. Unknown stop ids resolve to `hero`.

### 5.3 Engine change

One addition to the pose: `screens: { computer: 'panel' | 'app' }` (absent means `panel`).

In the laptop actor, a second plane of the screen's size carries the app image as a texture. The
engine fades it in over the drawn panel when the pose says `app`, and out again otherwise, with
the pose's normal easing. The image is requested as soon as the engine has drawn its first frame,
so it is ready before the visitor reaches stop 3. If it fails to load, the drawn panel stays.

A second addition: `engine.setActive(false)` stops the frame loop and `setActive(true)` restarts
it with one fresh frame. The landing page calls it when the pinned stage leaves and re-enters the
viewport. Browsers already pause the loop in a hidden tab.

Nothing else in the engine changes. `/setup/` never sets `screens` and never calls `setActive`.

### 5.4 Story framework

The landing page keeps the pinned story (`Story`, `useStory`, stops, copy frames). Two small
additions:

- `chapter.Backdrop`: an optional component `Story` renders inside the pinned field, behind the
  copy. It receives the current stop id and the field size. The landing chapter's `actors` list
  becomes empty.
- `useStory` reports stop changes to a listener ref, from the same place it already writes
  `data-stop`.
- `STORY_MIN_WIDTH` goes from 0 back to 744, so a phone gets the stacked page. The prerender's
  pre-JavaScript rules are built from the same query and follow without a change.

`story/landing/LandingScene.jsx` is the backdrop: it lays out the region, computes `spread` from
the region's width, resolves the pose for the stop and hands it to `SceneCanvas`.

The stops keep `dwell` and `travel`. They lose `dir`, their `portrait` and `phone` blocks and all
actor poses. Copy and scene are placed by two CSS classes, `.landing-copy` and `.landing-scene`,
which switch between the landscape and portrait arrangements with a container query on the field
(the same query `.hero-frame` uses today). `actions.js` only moves actors and is deleted.

### 5.5 Stills

`scene/SceneStaticFallback.jsx` already draws every scenario at every detail level. It gains two
options: `bare` (no sheet colour, no corner ticks) and `wifi` (draw the Wi-Fi link at `idea`).
Stop 3's still is its own drawing, `story/landing/AppScreenStill.jsx`: the app image inside a
drawn laptop, close up. `story/landing/StopStill.jsx` picks the still for a stop, and
`story/landing/panels.jsx` is rewritten so each stacked panel renders it. `LandingScene` shows
the same still for the current stop until the engine's first frame.

## 6. The app image

- File: `site/public/app-screen.webp`, 1600 × 956 (the laptop screen is 1.44 × 0.86).
- Source: the UI's demo mode (`ui/shell/?demo=1`, the `ui-demo` launch entry), captured at that
  size with the E-MU XL-7 profile showing the quick-edit knobs and the filter panel.
- It is a committed picture of an app that is still changing. `site/README.md` gets the recapture
  steps. No capture script.
- The app's amber accents appear only at stop 3, where the screen fills the view. Vermilion and
  cyan keep their meaning (which synth pairs with which screen) everywhere else.

## 7. Loading and fallbacks

- The prerendered HTML for `/` works as today. Where the pinned story will run it holds a blank,
  stage-sized placeholder until React mounts; everywhere else it is the stacked page's head (the
  headline and the hero still) with the panels' pictures left out. Neither contains a canvas.
- three.js stays out of the landing entry chunk. `SceneCanvas` imports the engine inside an
  effect, as on `/setup/`, and the canvas fades in over the SVG on its first frame.
- The engine stops drawing while the pinned stage is off screen (section 5.3).
- No WebGL, a lost context that does not come back, or reduced motion: the still SVG for the
  stop's scenario. Stop 3's still is the app image inside the drawn laptop.
- Screens under 744px wide and reduced motion use the stacked page (`StackedChapter`). Each
  section shows its still. The engine is never imported there.

## 8. Removed

- `site/public/hero-setup.jpg`.
- `story/landing/actors.jsx`, `mockups.jsx`, `actions.js` and the actor poses in `storyboard.js`.
- The `.hero-frame` and `.hero-photo-frame` rules in `index.css`.
- Actor-only code in the story framework stays; other chapters may use it.

## 9. Invariants and tests

Unit tests for `resolveLandingPose`, at spreads 0, 0.35, 0.75 and 1.25:

- Every stop id resolves; an unknown id resolves to `hero`.
- Stops that share a scenario have identical actors and cables. Only the camera, chips and
  `screens` differ.
- `screens.computer` is `app` at `edit` and nowhere else.
- No cable ends at the tablet at any stop.
- The DAW has no cable at any stop, and every ghost is graphite.
- `hero` and `close` return the same camera.

Also:

- The existing scene tests pass unchanged after the move (200 tests today).
- A render test: the backdrop host renders the chapter's `Backdrop` with the first stop id and
  again with each id its listener is given. `useStory`'s one-line call to that listener runs only
  under ScrollTrigger, which jsdom cannot drive, so it is checked in the browser.
- A stills test: every stop has a still, the stacked head has the `h1` and the hero still, and
  nothing renders a `<canvas>` or the old photo.
- After a build: `dist/index.html` has the hero still and no `<canvas>`.
- An engine test: after `setActive(false)` no frame is requested; `setActive(true)` requests one.
- A build check: the landing entry chunk does not contain three.js.
- `npm test`, `npx eslint .` and `npm run build` pass.

## 10. Checks by eye

At 1440 × 900, 1024 × 768 and 768 × 1024, for all six stops:

- Nothing is clipped by the region's edge, and no chip overlaps the copy or another chip.
- At stop 3 the app image is sharp, square to the camera and readable.
- Scrolling fast through all stops and back leaves the scene in the right pose.
- With reduced motion on, and with WebGL off, every section shows its still.

Phones: the stacked page does not break. No further phone work.

## 11. Out of scope

- A camera scrubbed by scroll position.
- Rotating the scene on the landing page.
- New actors, or changes to what `/setup/` shows.
- Changes to the app's own UI.
- Header and footer labels, and the `/setup/` page title.

## 12. Alternatives considered

- **Scrubbed camera.** The scene would follow the scroll position exactly. It needs pose
  interpolation in the engine, which eases between poses today and has no notion of a halfway
  pose. More work and more ways to go wrong for a difference most visitors will not notice. It can
  be added later without changing the storyboard.
- **Rendered stills or video of the scene.** No three.js on `/`, but a second set of assets to
  regenerate every time the scene changes, and the two pages would drift.
- **Full-bleed canvas behind the copy.** No region edge, but copy would sit over cables and
  ghosts, and the camera would need a sideways shift for every pose.

## 13. Risks

- **Narrow region.** The scene sizes its layout from the canvas width. In a 60% region, a 1440
  stage gets the layout tuned for tablet stages and a 1024 stage the one tuned for phones. Both
  were checked on `/setup/`, but stops 4 and 5 at 1024 × 768 are the tightest. If they do not fit,
  those two stops take the portrait arrangement (copy on top, full-width region) at that size.
- **Stale app image.** Accepted. See section 6.
- **Copy at stop 4.** "A screen for every synth" follows the two-synth scenario `/setup/` already
  shows. It should be checked against what the app supports today before it ships.
