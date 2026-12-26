# Build My Synth — Zero-Terminal AI Prompt Guide

Own a hardware synth that isn't in PatchScreen yet? You **do not** need Rust, Git, a terminal, or coding experience. Use **Claude** or **ChatGPT** in your browser to generate both files, preview the faceplate live in our **Browser Panel Sandbox**, and submit them on GitHub.

> **Using Claude Code, Codex, Cursor, Gemini CLI, or Antigravity locally?**  
> Point it straight at **[`AGENTS.md`](../AGENTS.md)** instead — it includes full CLI validation and PR automation instructions.

---

## Step 1 — Copy This Prompt Into Claude or ChatGPT

Attach or paste pages from your synth's public **MIDI Implementation Chart** (and/or describe the front-panel sections you see on your synth), then send this exact prompt:

````text
You are drafting TWO clean-room declarative YAML files for PatchScreen:
1. profiles/<manufacturer>_<model>.synth.yaml  (MIDI/SysEx truth — schema: patchscreen.profile/v0.1)
2. panels/<manufacturer>_<model>.panel.yaml    (Front-panel layout — schema: patchscreen.panel/v1)

Synthesizer to build: [REPLACE WITH MANUFACTURER & MODEL, e.g., Korg MS2000]

=== STRICT RULES ===
- Output ONLY two clean YAML code blocks labeled with their filenames. Zero JavaScript, zero CSS, zero HTML, zero inline SVG.
- Strict clean-room hygiene: NO copyrighted factory preset banks, NO ROM/firmware data, NO external http(s):// URLs inside panel strings, NO <script>/<svg>/onerror=/data:image/ tags.
- Put public MIDI chart / upstream open-source citations in YAML # comments only.
- NEVER fabricate unknown CC numbers, NRPNs, or SysEx byte offsets. Mark anything uncertain `# UNVERIFIED` and set:
  - In .synth.yaml: `storage.verification: draft` (or omit `storage:` for CC-only live editing) and `rom_disclaimer: "No factory ROM waveforms, firmware, or copyrighted banks bundled."`
  - In .panel.yaml: `verification.panel_fidelity: ai_draft`
- Every `param` (and `display.params.<role>`) in `.panel.yaml` MUST exactly match a parameter `id` defined in `.synth.yaml` (except the 3 reserved display meta keys below).

=== .synth.yaml RULES ===
- Include: `schema: patchscreen.profile/v0.1`, `meta` (`id`, `manufacturer`, `model`, `rom_disclaimer`), `capabilities`, `addressing`, `codecs`, `semantic_blocks`, `parameters`, and `golden_tests[]` with hand-verified hex bytes.
- If using `storage:` (bulk dump / write), keep `preserve_unknown_bytes: true`, set `verification: draft`, and add at least one clean-room `storage_golden_tests[]` round-trip test.

=== .panel.yaml EXACT COMPONENT WHITELIST (patchscreen.panel/v1) ===
Top-level fields:
- `schema: patchscreen.panel/v1`
- `id`: `[a-z0-9._-]+` (e.g., `community.korg_ms2000.hardware`)
- `profile_id`: must match `meta.id` in `.synth.yaml`
- `name`, `description`, `author`
- `verification: { panel_fidelity: ai_draft, notes: "..." }`
- `chassis: { columns: 12, default_skin: hardware, show_part_strip: false }`
  - `columns`: 1..24 (default 12)
  - `default_skin`: hardware | metal | vector
  - `part_strip_mode` (optional): compact | tracks
- `sections`: list of `section` or `tab_group`

Section / TabGroup common fields:
- `id`, `title`, `type` (`section` default | `tab_group`), `col?`, `row?`, `colSpan` (1..columns), `rowSpan` (>=1), `accent?` (tone | mod | space | neutral), `collapsible?`, `visibleByDefault?`
- `section` has: `grid: { cols: 1..24, rows: 1..24 }`, `controls: [...]`
- `tab_group` has: `tabs: [{ id, label, bindContext?, sections: [...] }]`

Allowed `controls[]` types (NO OTHER types/styles allowed):
1. `knob` (requires `param`)
   - `style`: skirted (default) | pointer | miniknob | encoder
   - `mode`: unipolar (default) | bipolar | stepped
   - `size`: sm | md (default) | lg
2. `fader` (requires `param`)
   - `style`: vertical (default) | horizontal | compact_bank
   - `mode`: unipolar (default) | bipolar
   - `capStyle?`: bar | led_slit
3. `selector` (requires `param`)
   - `style`: rotary_detent (default) | segmented | led_cycle
   - `options?`: list of short labels
   - `iconSet?`: subset of these EXACT 14 IDs only:
     wave_saw, wave_sqr, wave_tri, wave_sin, wave_vox, wave_dwgs, wave_noise, wave_sh, wave_ext, flt_lpf24, flt_lpf12, flt_lpf, flt_bpf, flt_hpf
4. `toggle` (requires `param`)
   - `style`: bat_vertical (default) | rocker | slide_switch
   - `positions`: 2 (default) | 3
   - `positionLabels?`: list of labels
5. `button` (requires `param`)
   - `style`: latching (default) | momentary | step_key
   - `ledColor?`: accent (default) | green | amber | red
   - `activeValue?`, `inactiveValue?`
6. `display` (uses `params: { <role>: <param_id> }`)
   - `style`: lcd_2line (default) | seven_seg | curve_filter | curve_env | fm_algo | mod_matrix
   - Reserved meta keys allowed in `params`: `meta.patch_name`, `meta.active_param_readout`, `meta.mod_routes`
7. `wheel` (v1.5 — 1D wheel or 2D XY pad / joystick)
   - `style`: pitch_wheel (default) | mod_wheel | xy_pad | joystick
   - `mode`: unipolar | bipolar
   - `springReturn?`: boolean (defaults true for pitch_wheel/joystick, false for mod_wheel/xy_pad)
   - `pitch_wheel`/`mod_wheel` require `param`; `xy_pad`/`joystick` accept either `param` (+ optional `paramY`) OR `params: { x, y }`
8. `patch_bay` (v1.5 — semi-modular jack bay / routing pills)
   - `style`: jack_grid (default) | virtual_cords
   - Optional `param`, optional `params` map
   - Optional `jacks`: list of `{ id, label, kind: in | out, role?: tone | mod | space | neutral }`
9. Framing (no `param` required):
   - `divider` (`style`: hairline | groove)
   - `spacer` (`style`: empty)
   - `silkscreen_label` (`style`: plain | badge | header, `text`, `muted?`)
   - `signal_arrow` (`style`: inline, `direction`: right | left | down | up, `text?`)
   - `led_indicator` (`style`: jewel, `label`, `ledColor?`: accent | green | amber | red, `bindStatus?`: online | two_way | one_way | dirty | midi_activity)

Shared optional control fields: `id`, `label`, `subLabel`, `role` (tone | mod | space | neutral), `col`, `row`, `colSpan` (default 1), `rowSpan` (default 1), `unit`, `showValue`, `ticks`, `stopLabels`, `orientation` (vertical | horizontal), `lines`, `digits`.

Check every grid coordinate so `col + colSpan - 1 <= grid.cols`, `row + rowSpan - 1 <= grid.rows`, and NO two controls overlap inside a section. Place sections left-to-right mirroring the physical synth front panel.
````

---

## Step 2 — Preview & Validate in the Browser Panel Sandbox (No Install Needed)

1. Open PatchScreen's **Control Catalog & Panel Sandbox** ([`ui/showcase/index.html`](../ui/showcase/index.html) locally in any browser, or `/showcase/` on a hosted PatchScreen instance).
2. Click the **Panel Sandbox** tab.
3. Paste your generated `.panel.yaml` (or drag and drop the file).
4. Review the **live interactive faceplate** across all 3 skins (`hardware`, `metal`, `vector`) and viewport widths (`Desktop`, `iPad`, `Compact`).
5. Check the validation badge panel:
   - If any error appears (e.g., `UNKNOWN_STYLE`, `GRID_OVERLAP`, `PARAM_NOT_FOUND`, `HYGIENE_VIOLATION`), **copy the error text back into Claude/ChatGPT** and say: *"Fix these exact validation errors and resend the corrected YAML."*
   - Repeat until the sandbox reports **0 errors**.
6. *(Optional — 90/10 visual polish)* Click **`Edit Visually`** inside the Panel Sandbox (or **`Edit Layout`** inside the live Hardware View) to drag or nudge controls with `← ↑ ↓ →`, swap knob styles/labels, resize sections, or align against a local memory-only Trace Photo overlay (never uploaded or saved), then click **`Export .panel.yaml`** or **`Copy YAML`**.

> **Tip:** Do **not** attach copyrighted PDF manuals or photos of commercial manuals to GitHub. Your personal reference copy stays strictly between you and your browser session.

---

## Step 3 — Submit Your Synth (Pick Either Easy Option)

### Option A — Zero-Git Submission (Recommended for Non-Developers)
1. Open the **[Panel Submission Issue Form](../.github/ISSUE_TEMPLATE/panel_submission.yml)** on GitHub (`Issues → New issue → Submit AI-Drafted Synth Profile & Panel`).
2. Paste your validated `.synth.yaml` and `.panel.yaml` contents into their labeled boxes.
3. Cite your public MIDI Implementation Chart source (link or document title + revision).
4. Check whether you own the physical synth and can help test it.
5. Submit! A maintainer will run CI validation and open the PR on your behalf.

### Option B — GitHub Web Upload (No Terminal Required)
1. Fork this repository on GitHub in your browser.
2. Open `profiles/` → **Add file → Upload files** (or **Create new file**) and save `<manufacturer>_<model>.synth.yaml`.
3. Open `panels/` → **Add file → Upload files** (or **Create new file**) and save `<manufacturer>_<model>.panel.yaml`.
4. Click **Contribute → Open pull request**. Our automated GitHub Actions check ([`validate-synth-pr.yml`](../.github/workflows/validate-synth-pr.yml)) will automatically validate your profile, panel, grid collisions, and clean-room rules!
