/**
 * Clean schematic actors for the PatchScreen landing storyboard.
 *
 * Physical cabling rule enforced (docs/CUSTOMER-ENTRY-AND-SETUP.md):
 * - Two MIDI cables attach ONLY to the rear panel of SynthPlaceholder and route to the computer.
 * - Audio goes straight to the audio interface / DAW.
 * - TabletPlaceholder is wireless (zero cables, zero dongles).
 */

const KNOB_INDEXES = Array.from({ length: 16 }, (_, i) => i);
const KNOB_LABELS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'O', 'P'];

export function SynthPlaceholder() {
  return (
    <div className="relative w-full h-full flex flex-col justify-end select-none">
      {/* Rear-panel MIDI cables arcing cleanly upward without overlapping the tablet above */}
      <svg
        viewBox="0 0 600 64"
        className="w-full h-[64px] overflow-visible pointer-events-none"
        aria-hidden="true"
      >
        <path
          d="M210 64 C210 34, 285 16, 565 10"
          stroke="#1E2228"
          strokeWidth="6"
          strokeLinecap="round"
          fill="none"
        />
        <path
          d="M242 64 C242 40, 310 26, 588 22"
          stroke="#464E59"
          strokeWidth="6"
          strokeLinecap="round"
          fill="none"
        />
        {/* Connector boots */}
        <rect x="202" y="48" width="16" height="17" rx="2" fill="#1E2228" />
        <rect x="234" y="48" width="16" height="17" rx="2" fill="#1E2228" />
        <text x="366" y="48" fill="#1E2228" fontSize="10.5" fontWeight="600" fontFamily="ui-monospace, monospace" letterSpacing="0.06em">
          MIDI CABLE → COMPUTER
        </text>
      </svg>

      {/* Main synth chassis */}
      <div className="chassis-panel rounded-[8px] w-full h-[244px] px-7 py-5 flex flex-col justify-between relative">
        {/* Corner screw markers */}
        <span className="absolute left-3 top-3 w-2 h-2 rounded-full bg-hairline-strong/60" />
        <span className="absolute right-3 top-3 w-2 h-2 rounded-full bg-hairline-strong/60" />
        <span className="absolute left-3 bottom-3 w-2 h-2 rounded-full bg-hairline-strong/60" />
        <span className="absolute right-3 bottom-3 w-2 h-2 rounded-full bg-hairline-strong/60" />

        {/* Header + small menu display */}
        <div className="flex items-center justify-between border-b border-hairline pb-3">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-accent" />
            <span className="font-mono text-[11px] font-semibold tracking-[0.08em] text-ink">
              Classic Synth
            </span>
          </div>
          <div className="oled-screen rounded-[3px] px-3 py-1 font-mono text-[11px] text-oled-muted tracking-[0.04em]">
            TINY MENU DISPLAY
          </div>
        </div>

        {/* 4×4 rotary knob matrix */}
        <div className="grid grid-cols-8 gap-x-4 gap-y-4 pt-2">
          {KNOB_INDEXES.map((i) => {
            const isKnobA = i === 0;
            return (
              <div key={i} className="flex flex-col items-center gap-1.5">
                <div
                  {...(isKnobA ? { 'data-knob-a': '' } : {})}
                  className={`w-11 h-11 rounded-full border relative flex items-center justify-center ${
                    isKnobA
                      ? 'bg-ink border-accent'
                      : 'bg-[#2B3038] border-hairline-strong'
                  }`}
                >
                  <span
                    className={`absolute top-1.5 w-[3px] h-3 rounded-full ${
                      isKnobA ? 'bg-accent' : 'bg-oled-ink/80'
                    }`}
                  />
                </div>
                <span className="font-mono text-[10px] text-ink-secondary">{KNOB_LABELS[i]}</span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

const LIVE_LEVELS = [
  { label: 'Cutoff', pct: '64%' },
  { label: 'Resonance', pct: '72%' },
  { label: 'Envelope', pct: '56%' },
  { label: 'Modulation', pct: '42%' },
];

function TabletScreenLive() {
  return (
    <div className="w-full h-full flex flex-col justify-between p-6">
      <div className="flex items-center justify-between text-[11px] font-mono text-oled-muted border-b border-oled-border pb-3">
        <span className="text-oled-ink">PatchScreen</span>
        <span className="text-[#52C48A]">● Connected</span>
      </div>

      <div className="flex-1 flex items-center justify-center py-4">
        <svg viewBox="0 0 600 220" className="w-full h-full" aria-hidden="true">
          <g stroke="#242A33" strokeWidth="1">
            <line x1="20" y1="50" x2="580" y2="50" />
            <line x1="20" y1="110" x2="580" y2="110" />
            <line x1="20" y1="170" x2="580" y2="170" />
            <line x1="160" y1="20" x2="160" y2="200" />
            <line x1="300" y1="20" x2="300" y2="200" />
            <line x1="440" y1="20" x2="440" y2="200" />
          </g>
          <path
            data-filter-curve=""
            d="M20 170 L240 170 C310 170, 345 44, 376 44 C405 44, 420 148, 468 172 L580 185"
            stroke="#EEF2F6"
            strokeWidth="3.5"
            fill="none"
            strokeLinecap="round"
          />
          <circle cx="376" cy="44" r="7" fill="#0C0F13" stroke="#D94E28" strokeWidth="3" />
          <text x="24" y="34" fill="#8E98A6" fontSize="11" fontFamily="ui-monospace, monospace">
            Filter
          </text>
        </svg>
      </div>

      <div className="grid grid-cols-4 gap-3 border-t border-oled-border pt-4 font-mono text-[11px]">
        {LIVE_LEVELS.map((item) => (
          <div key={item.label} className="flex flex-col gap-2 px-3 py-2 rounded bg-white/[0.04] border border-oled-border">
            <span className="text-oled-muted text-[10px]">{item.label}</span>
            <div className="w-full h-1.5 rounded-full bg-white/[0.08] overflow-hidden" aria-hidden="true">
              <span className="block h-full rounded-full bg-accent" style={{ width: item.pct }} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function TabletScreenEdit() {
  return (
    <div className="w-full h-full flex flex-col justify-between p-6">
      <div className="flex items-center justify-between text-[11px] font-mono border-b border-oled-border pb-3">
        <span className="text-oled-ink">PatchScreen</span>
        <span className="px-2 py-0.5 rounded bg-white/[0.08] text-oled-muted">Sound Editor</span>
      </div>

      <div className="flex-1 grid grid-cols-2 gap-5 py-5">
        <div className="border border-oled-border rounded p-4 flex flex-col justify-between">
          <span className="font-mono text-[10px] text-oled-muted">Controls</span>
          <div className="grid grid-cols-4 gap-3 my-auto">
            {Array.from({ length: 8 }, (_, i) => (
              <div key={i} className="aspect-square rounded-full border-2 border-oled-border flex items-center justify-center relative">
                <span className="w-[2px] h-1/3 bg-accent rounded-full -translate-y-1/2 origin-bottom rotate-12" />
              </div>
            ))}
          </div>
        </div>

        <div className="border border-oled-border rounded p-4 flex flex-col justify-between">
          <span className="font-mono text-[10px] text-oled-muted">Envelope</span>
          <svg viewBox="0 0 260 120" className="w-full h-full" aria-hidden="true">
            <polyline
              points="10,104 42,104 82,22 128,22 164,66 206,66 248,104"
              fill="none"
              stroke="#EEF2F6"
              strokeWidth="3"
              strokeLinejoin="round"
            />
            {[
              [82, 22],
              [128, 22],
              [164, 66],
            ].map(([cx, cy]) => (
              <circle key={cx} cx={cx} cy={cy} r="5" fill="#D94E28" />
            ))}
          </svg>
        </div>
      </div>

      <div className="text-[11px] font-mono text-oled-muted border-t border-oled-border pt-3 flex justify-between">
        <span>Patch Library</span>
        <span>Synced with Synth</span>
      </div>
    </div>
  );
}

function TabletScreenRecall() {
  return (
    <div className="w-full h-full flex flex-col justify-between p-6">
      <div className="flex items-center justify-between text-[11px] font-mono border-b border-oled-border pb-3">
        <span className="text-oled-ink">PatchScreen</span>
        <span className="px-2.5 py-0.5 rounded bg-[#1F6E56]/30 text-[#7CE3B8]">● Ready</span>
      </div>

      <div className="flex-1 flex flex-col items-center justify-center gap-4 text-center">
        <div className="font-mono text-xs uppercase tracking-[0.12em] text-oled-muted">
          Song Opened
        </div>
        <div className="text-3xl font-semibold tracking-tight text-oled-ink">
          Patch Restored
        </div>
        <div className="font-mono text-xs text-oled-muted">
          Matches your project automatically
        </div>
      </div>

      <div className="border-t border-oled-border pt-3 flex items-center justify-between font-mono text-[11px] text-oled-muted">
        <span>DAW Recall</span>
        <span className="text-[#7CE3B8]">Synced</span>
      </div>
    </div>
  );
}

export function TabletPlaceholder({ screen }) {
  if (screen === 'live') {
    return <TabletShell><TabletScreenLive /></TabletShell>;
  }
  if (screen === 'edit') {
    return <TabletShell><TabletScreenEdit /></TabletShell>;
  }
  if (screen === 'recall') {
    return <TabletShell><TabletScreenRecall /></TabletShell>;
  }

  return (
    <TabletShell>
      <div data-layer="live" className="absolute inset-0"><TabletScreenLive /></div>
      <div data-layer="edit" className="absolute inset-0"><TabletScreenEdit /></div>
      <div data-layer="recall" className="absolute inset-0"><TabletScreenRecall /></div>
    </TabletShell>
  );
}

function TabletShell({ children }) {
  return (
    <div className="w-full h-full rounded-[26px] chassis-panel p-5 flex items-center gap-3 relative select-none">
      {/* Wireless bezel: deliberately zero cables or ports connected */}
      <span className="w-2 h-2 rounded-full bg-hairline-strong/70 shrink-0" aria-hidden="true" />
      <div className="flex-1 h-full oled-screen rounded-[10px] relative overflow-hidden">
        {children}
      </div>
      <span className="w-7 h-7 rounded-full border border-hairline-strong/80 shrink-0" aria-hidden="true" />
    </div>
  );
}

export function DawPlaceholder() {
  return (
    <div className="w-full h-full chassis-panel rounded-[8px] p-5 flex flex-col justify-between select-none">
      <div className="border-b border-hairline pb-3 flex items-center justify-between">
        <span className="font-mono text-[11px] font-semibold tracking-[0.06em] text-ink">
          DAW Track
        </span>
        <span className="font-mono text-[10px] text-sync font-semibold">● Linked</span>
      </div>

      <div className="my-auto flex flex-col gap-3">
        <div className="rounded-[4px] bg-oled text-oled-ink p-3 border border-oled-border">
          <div className="font-mono text-[10px] text-oled-muted mb-1">Optional Plugin</div>
          <div className="text-sm font-semibold">PatchScreen</div>
        </div>

        <div className="rounded-[4px] bg-well/60 border border-hairline p-3 font-mono text-[10px] text-ink-secondary flex flex-col gap-2">
          <div>Saves patch with song</div>
          <div>Restores when opened</div>
        </div>

        <div className="flex items-center gap-1.5 pt-2" aria-hidden="true">
          {[14, 24, 18, 28, 12, 22, 16, 26, 14].map((w, idx) => (
            <span
              key={idx}
              className="h-2 rounded-sm bg-ink/75"
              style={{ width: w }}
            />
          ))}
        </div>
      </div>

      <div className="border-t border-hairline pt-3 font-mono text-[10px] text-ink-secondary">
        Project Recall
      </div>
    </div>
  );
}
