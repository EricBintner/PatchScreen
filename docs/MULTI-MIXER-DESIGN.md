# Multi Mixer — Console Strip Design

> **Status:** Approved 2026-12-28
> **Scope:** the multitimbral `Mixer` view (`multi_mixer` stage)
> **Files:** `ui/stages/multi-mixer.js` · `ui/components/components.css` (mixer block) · `ui/shell/store.js` (mute and solo) · `ui/tests/smoke-jsc.js`
> **Out of scope:** the Hub, synth profiles, panels, multi-setup save and recall

## Why

The mixer was a 4-column grid of cards. Each card held a native select and two identical horizontal sliders. On the XL-7 at 1024×768 it was a 1182px scrolling page, and no two parts' levels could be compared on one line. On the 32-part Proteus 2000 it was twice as long.

Two mute bugs sat underneath it:

1. Moving the fader of a muted part sent its volume, so the part became audible while the button still read `Muted`.
2. Unmuting after a Hub restart restored volume 100 instead of the fader's value, because the Hub's volume cache starts empty and the UI sent only `mute: false`.

## What the mixer controls

Only what the Hub's `POST /v1/instruments/{id}/mixer` endpoint sends today: bank select and program change, `CC 7` volume and `CC 10` pan, per MIDI channel. Parts 1–16 go to Port A and parts 17–32 to Port B.

The XL-7 profile declares three multi-scope parameters (channel select, channel enable, ROM id). It declares no multi-level submix or FX send, so the mixer shows none. Adding them needs verified protocol facts first (`AGENTS.md` rule 3).

## Screen

- The patch bar stays at the top, unchanged.
- The heading card is removed. It repeated the synth name already in the header.
- A single bank row carries the part count as plain legend text, a one-line hint, and bank tabs when the strips do not all fit.
- Below it, one row of vertical strips.

### Banks

Every strip is always in the markup. The stage shows one bank by toggling a class on the strips outside it, so DOM hooks and in-place sync keep working for hidden strips.

| Parts | Room for 16 strips | Not enough room |
| :--- | :--- | :--- |
| 2 or 8 | One row; strip width is capped so strips do not stretch | Same |
| 16 | One row of 16 | Banks of 8: `1–8`, `9–16` |
| 32 | `Port A` (1–16), `Port B` (17–32) | Four banks of 8 |

A strip needs 56px. The stage measures its container on mount and on window resize; when the width is unknown (the headless test runner) it assumes there is room. The opening bank is the one that holds the active part. When a resize changes the bank size, the first strip that was on screen stays in view. Bank tabs are text with an accent underline, like the view tabs.

## Strip, top to bottom

1. **Part number.** A button. Tapping it selects the part and opens it in Standard — what the old `Edit` button did. On synths with more than 16 parts the bank tabs name the MIDI port; the button carries it as a tooltip and a `data-sm-mixer-port` hook.
2. **Patch readout.** A recessed two-line LCD window, about 16 characters. A transparent native `<select>` covers it, so tapping opens the system picker.
3. **Pan.** The shared bipolar knob drawing with a `C` / `L12` / `R30` readout. Double-tap centres it.
4. **Volume.** A vertical fader built from the shared `.sm-hw-fader-*` track, fill and cap, so all three skins apply. It grows to fill the height available. A 0–127 readout sits under it.
5. **Mute, then Solo.** Stacked full-width buttons, each with an LED dot. Side by side they would fall under the 44px touch minimum.

No pills, badges or chips: state is an LED plus legend text.

### Input

The shared fader and knob bindings write synth parameters through `store.setParam`, so the mixer reuses their look and has its own drag code.

- Dragging is relative, not jump-to-touch. The fader cap tracks the finger (full travel equals the track height); the knob turns on vertical drag. Holding Shift, or pulling more than 40px sideways, switches to fine movement.
- A visually hidden native `<input type="range">` stays inside each control. It carries the `data-sm-mixer-vol` / `data-sm-mixer-pan` hook and gives keyboard and screen-reader access. The drawn fader and knob follow its value.

## Behaviour

All of this lives in `ui/shell/store.js`. The Hub is unchanged.

A part is **silenced** when it is muted, or when any part is soloed and it is not one of them.

- **Silenced parts send no volume.** `setChannelVolume` on a silenced part stores the value and sends nothing.
- **Un-silencing sends the volume.** When a part becomes audible the store sends `{ mute: false, volume: <current> }`. The Hub then sends that volume and caches it, whatever its cache held before.
- **Solo is additive.** Several parts can be soloed at once. Toggling solo sends messages only for parts whose silenced state changed, and never alters mute settings.
- **Solo is session-only.** It is not written to local storage. Mute still is.

New store calls: `isChannelSoloed(ch)`, `setChannelSoloed(ch, soloed)`, `isChannelSilenced(ch)`, `hasSoloedChannels()`.

The Hardware view's `Mixer Vol` knobs call `setChannelVolume`, so they follow the same rules.

## DOM hooks

Kept: `data-sm-stage="multi_mixer"`, `data-sm-mixer-strip`, `-vol`, `-vol-val`, `-pan`, `-pan-val`, `-mute`, `-patch`, `-edit`, `-port`, `-back`.

Added: `data-sm-mixer-solo`, `data-sm-mixer-bank` (a bank tab), `data-sm-mixer-fader` and `data-sm-mixer-knob` (drag surfaces).

## Tests

`ui/tests/smoke-jsc.js` gains checks for:

- a volume change on a muted part sends nothing;
- unmuting sends the current volume;
- solo silences the other parts, spares the soloed ones, restores volumes on release, and leaves mutes alone;
- solo does not survive a reload;
- the stage renders solo buttons and bank tabs, and keeps all 32 strips in the markup on the Proteus 2000.

## Verification

```zsh
/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc ui/tests/smoke-jsc.js
```

Then by eye in the demo shell: the `hardware`, `metal` and `vector` skins, at 1024×768 and at a narrow width, on the XL-7 (16 parts), Proteus 2000 (32) and Prophet Rev2 (2).

## Known limits

- Mixer state is per browser. The Hub stores neither pan nor mute, so a second screen does not see the first one's mix.
- Mute is `CC 7 = 0`. A DAW or controller that sends `CC 7` to a muted channel will make it audible.
- The mixer treats part N as MIDI channel N. That holds for the E-MU units; it is not checked for every profile.
