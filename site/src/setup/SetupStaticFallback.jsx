const INK = '#1E2228';
const HAIR = '#737B87';
const GRID = '#B4BBC5';
const RAISE = '#C6CCD4';
const CANVAS = '#D2D7DE';
const ACCENT = '#D94E28';
const CYAN = '#1496B8';
const OLED_CYAN = '#29B6D8';
const OLED = '#0C0F13';
const OLED_INK = '#EEF2F6';

function DraftingGrid() {
  const xs = [60, 120, 180, 240, 300, 360, 420, 480, 540, 600];
  const ys = [60, 120, 180, 240, 300, 360];
  return (
    <g opacity="0.45">
      {xs.map((x) => (
        <line key={`vx-${x}`} x1={x} y1={24} x2={x} y2={396} stroke={GRID} strokeWidth="1" strokeDasharray="3 5" />
      ))}
      {ys.map((y) => (
        <line key={`hy-${y}`} x1={24} y1={y} x2={616} y2={y} stroke={GRID} strokeWidth="1" strokeDasharray="3 5" />
      ))}
    </g>
  );
}

function SynthKeysStrip({ x, y, w, h, keysCount = 12 }) {
  const kw = w / keysCount;
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} rx="1.5" fill={CANVAS} stroke={INK} strokeWidth="1.2" />
      {Array.from({ length: keysCount - 1 }).map((_, i) => (
        <line
          key={`wk-${i}`}
          x1={x + kw * (i + 1)}
          y1={y}
          x2={x + kw * (i + 1)}
          y2={y + h}
          stroke={INK}
          strokeWidth="0.7"
        />
      ))}
      {Array.from({ length: keysCount - 1 }).map((_, i) => {
        const mod = i % 7;
        if (mod === 2 || mod === 6) return null;
        return (
          <rect
            key={`bk-${i}`}
            x={x + kw * (i + 0.68)}
            y={y}
            width={kw * 0.62}
            height={h * 0.56}
            rx="0.8"
            fill={INK}
          />
        );
      })}
    </g>
  );
}

function SynthBox({ x, y, w, h, formFactor, activeCurve = 'none', curveColor = ACCENT }) {
  return (
    <g transform={`translate(${x}, ${y})`}>
      {formFactor === 'rack' && (
        <>
          <rect x="-8" y="6" width="8" height={h - 12} rx="1.5" fill={RAISE} stroke={INK} strokeWidth="1.4" />
          <rect x={w} y="6" width="8" height={h - 12} rx="1.5" fill={RAISE} stroke={INK} strokeWidth="1.4" />
        </>
      )}
      <rect x="0" y="0" width={w} height={h} rx="5" fill={RAISE} stroke={INK} strokeWidth="1.9" />
      <rect x="12" y="12" width={Math.min(72, w * 0.48)} height="20" rx="2" fill={OLED} />
      {activeCurve === 'filter' && (
        <path
          d={`M 18 26 Q 34 15, ${Math.min(68, w * 0.42)} 24`}
          fill="none"
          stroke={curveColor}
          strokeWidth="1.6"
        />
      )}
      {activeCurve === 'adsr' && (
        <path
          d={`M 18 28 L 28 16 L 38 22 L ${Math.min(64, w * 0.38)} 22 L ${Math.min(78, w * 0.46)} 28`}
          fill="none"
          stroke={curveColor}
          strokeWidth="1.6"
        />
      )}
      <circle cx={w - 22} cy="22" r="8" fill={CANVAS} stroke={INK} strokeWidth="1.5" />
      <line x1={w - 22} y1="22" x2={w - 17} y2="16" stroke={curveColor} strokeWidth="1.6" strokeLinecap="round" />
      {formFactor === 'keyboard' ? (
        <SynthKeysStrip x={10} y={h - 32} w={w - 20} h={24} keysCount={14} />
      ) : (
        [0, 1, 2, 3].map((i) => (
          <rect
            key={i}
            x={12 + i * ((w - 30) / 4)}
            y={h - 24}
            width="16"
            height="14"
            rx="1.5"
            fill={CANVAS}
            stroke={INK}
            strokeWidth="1.2"
          />
        ))
      )}
    </g>
  );
}

function LaptopScreen({ x, y, w = 160, h = 92, mode = 'filter' }) {
  return (
    <g transform={`translate(${x}, ${y})`}>
      <rect x="8" y="0" width={w - 16} height={h - 14} rx="5" fill={RAISE} stroke={INK} strokeWidth="1.9" />
      <rect x="16" y="8" width={w - 32} height={h - 30} rx="2" fill={OLED} stroke={INK} strokeWidth="1" />
      <line x1="24" y1="18" x2={w - 48} y2="18" stroke={OLED_INK} strokeWidth="1.2" opacity="0.55" />
      {mode === 'filter' && (
        <path
          d={`M 26 ${h - 32} Q ${w * 0.42} 22, ${w * 0.68} ${h - 38} L ${w - 26} ${h - 32}`}
          fill="none"
          stroke={ACCENT}
          strokeWidth="2.2"
        />
      )}
      {mode === 'idle' && (
        <line x1="26" y1={(h - 14) / 2 + 4} x2={w - 26} y2={(h - 14) / 2 + 4} stroke={OLED_INK} strokeWidth="1.4" opacity="0.35" />
      )}
      <path d={`M 0 ${h - 14} L ${w} ${h - 14} L ${w - 10} ${h} L 10 ${h} Z`} fill={RAISE} stroke={INK} strokeWidth="1.8" />
    </g>
  );
}

function WirelessTablet({ x, y, w = 136, h = 84 }) {
  // HARD RULE: Zero cables, zero ports, zero dongles attached to tablet — open air on all 4 edges.
  return (
    <g transform={`translate(${x}, ${y})`}>
      <rect x="0" y="0" width={w} height={h} rx="7" fill={RAISE} stroke={INK} strokeWidth="1.9" />
      <rect x="7" y="7" width={w - 14} height={h - 14} rx="3" fill={OLED} stroke={INK} strokeWidth="1" />
      <line x1="16" y1="18" x2={w - 38} y2="18" stroke={OLED_INK} strokeWidth="1.2" opacity="0.6" />
      <path
        d={`M 16 ${h - 20} L 34 26 L 56 42 L ${w - 42} 42 L ${w - 18} ${h - 20}`}
        fill="none"
        stroke={OLED_CYAN}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </g>
  );
}

function WifiLink({ x1, y1, x2, y2 }) {
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  return (
    <g>
      <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={CYAN} strokeWidth="1.8" strokeDasharray="5 4" />
      {[10, 18, 26].map((r) => (
        <path
          key={r}
          d={`M ${mx - r * 0.45} ${my - r * 0.45} A ${r * 0.64} ${r * 0.64} 0 0 1 ${mx + r * 0.45} ${my - r * 0.45}`}
          fill="none"
          stroke={CYAN}
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      ))}
    </g>
  );
}

function DinPort({ cx, cy, r = 15, active = false, color = ACCENT, label }) {
  const stroke = active ? color : INK;
  const angles = [180, 135, 90, 45, 0];
  return (
    <g>
      <circle cx={cx} cy={cy} r={r} fill={CANVAS} stroke={stroke} strokeWidth={active ? 2 : 1.5} />
      {angles.map((deg) => {
        const rad = (deg * Math.PI) / 180;
        return (
          <circle
            key={deg}
            cx={cx + Math.cos(rad) * r * 0.56}
            cy={cy + Math.sin(rad) * r * 0.56}
            r="1.5"
            fill={stroke}
          />
        );
      })}
      {label && (
        <text x={cx} y={cy - r - 6} textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="8.5" fontWeight="700" fill={stroke}>
          {label}
        </text>
      )}
    </g>
  );
}

function Chapter01Diagram({ subsectionId, synthFormFactor, detailActive }) {
  const isLive = subsectionId === 'live-ui';
  return (
    <svg viewBox="0 0 640 420" className="w-full h-full" role="img" aria-label="One hardware synth paired 1 to 1 with its own screen">
      {detailActive && (
        <rect x="26" y="26" width="588" height="368" rx="4" fill="none" stroke={ACCENT} strokeWidth="1.2" strokeDasharray="6 6" opacity="0.5" />
      )}
      <g transform="translate(52, 108)" opacity="0.38">
        <rect x="0" y="0" width="96" height="64" rx="4" fill={RAISE} stroke={HAIR} strokeWidth="1.5" />
        <circle cx="28" cy="32" r="13" fill={CANVAS} stroke={HAIR} strokeWidth="1.3" />
        <circle cx="68" cy="32" r="13" fill={CANVAS} stroke={HAIR} strokeWidth="1.3" />
      </g>
      <path d="M 186 270 L 100 172" stroke={HAIR} strokeWidth="1.6" strokeDasharray="4 4" opacity="0.45" />

      <LaptopScreen x={200} y={66} w={184} h={108} mode={isLive ? 'filter' : 'idle'} />

      <g transform="translate(446, 174)">
        <rect x="0" y="0" width="112" height="58" rx="4" fill={RAISE} stroke={INK} strokeWidth="1.8" />
        <circle cx="18" cy="29" r="3.5" fill={isLive ? INK : ACCENT} />
        <text x="64" y="33" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="9.5" fontWeight="700" fill={INK}>MIDI</text>
      </g>

      <path d="M 384 128 L 446 202" stroke={isLive ? INK : ACCENT} strokeWidth={isLive ? 2.4 : 3.2} />
      <path d="M 378 278 C 436 278, 496 278, 496 232" fill="none" stroke={isLive ? INK : ACCENT} strokeWidth={isLive ? 2.4 : 3.2} />

      <SynthBox
        x={194}
        y={236}
        w={196}
        h={86}
        formFactor={synthFormFactor}
        activeCurve={isLive ? 'filter' : 'none'}
        curveColor={ACCENT}
      />
    </svg>
  );
}

function Chapter02Diagram({ synthFormFactor, synth2FormFactor, detailActive }) {
  return (
    <svg viewBox="0 0 640 420" className="w-full h-full" role="img" aria-label="Two synths each paired with a dedicated screen: laptop and wireless iPad">
      {detailActive && (
        <rect x="26" y="26" width="588" height="368" rx="4" fill="none" stroke={CYAN} strokeWidth="1.2" strokeDasharray="6 6" opacity="0.55" />
      )}
      <LaptopScreen x={56} y={64} w={172} h={102} mode="filter" />
      <SynthBox x={48} y={244} w={188} h={84} formFactor={synthFormFactor} activeCurve="filter" curveColor={ACCENT} />

      <WirelessTablet x={412} y={70} w={164} h={94} />
      <SynthBox x={404} y={244} w={188} h={84} formFactor={synth2FormFactor} activeCurve="adsr" curveColor={OLED_CYAN} />

      <WifiLink x1={232} y1={116} x2={406} y2={116} />

      <g transform="translate(262, 188)">
        <rect x="0" y="0" width="116" height="52" rx="4" fill={RAISE} stroke={INK} strokeWidth="1.9" />
        <circle cx="20" cy="26" r="3.5" fill={ACCENT} />
        <circle cx="96" cy="26" r="3.5" fill={CYAN} />
        <text x="58" y="30" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="9" fontWeight="700" fill={INK}>P1 · P2</text>
      </g>

      <path d="M 236 276 C 254 276, 262 248, 286 240" fill="none" stroke={INK} strokeWidth="2.4" />
      <path d="M 404 276 C 386 276, 378 248, 354 240" fill="none" stroke={INK} strokeWidth="2.4" />
    </svg>
  );
}

function Chapter03Diagram({ subsectionId, detailActive, synthFormFactor, synth2FormFactor }) {
  const isRearDetail = subsectionId === 'rear-hub-3d' || detailActive;
  return (
    <svg viewBox="0 0 640 420" className="w-full h-full" role="img" aria-label="One central computer serves as the MIDI Hub for synths, DAW recall, and wireless UI">
      {isRearDetail ? (
        <>
          <rect x="24" y="24" width="592" height="372" rx="4" fill="none" stroke={ACCENT} strokeWidth="1.2" strokeDasharray="6 6" opacity="0.55" />
          <g transform="translate(46, 74)">
            <rect x="0" y="0" width="234" height="106" rx="5" fill={RAISE} stroke={INK} strokeWidth="2" />
            <DinPort cx={74} cy={66} r={18} active color={ACCENT} label="IN" />
            <DinPort cx={158} cy={66} r={18} active color={INK} label="OUT" />
          </g>
          <g transform="translate(360, 74)">
            <rect x="0" y="0" width="234" height="106" rx="5" fill={RAISE} stroke={INK} strokeWidth="2" />
            <DinPort cx={76} cy={66} r={18} active color={ACCENT} label="IN" />
            <DinPort cx={160} cy={66} r={18} active color={INK} label="OUT" />
          </g>
          <g transform="translate(132, 276)">
            <rect x="0" y="0" width="376" height="86" rx="5" fill={RAISE} stroke={INK} strokeWidth="2" />
            <DinPort cx={54} cy={46} r={14} active color={ACCENT} />
            <DinPort cx={124} cy={46} r={14} active color={INK} />
            <line x1="188" y1="16" x2="188" y2="70" stroke={HAIR} strokeWidth="1" strokeDasharray="3 3" />
            <DinPort cx={252} cy={46} r={14} active color={ACCENT} />
            <DinPort cx={322} cy={46} r={14} active color={INK} />
            <text x="89" y="20" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="9" fontWeight="700" fill={INK}>P1</text>
            <text x="287" y="20" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="9" fontWeight="700" fill={INK}>P2</text>
          </g>
          <path d="M 186 308 L 120 158" stroke={ACCENT} strokeWidth="2.8" />
          <path d="M 256 308 L 204 158" stroke={INK} strokeWidth="2.6" />
          <path d="M 384 308 L 436 158" stroke={ACCENT} strokeWidth="2.8" />
          <path d="M 454 308 L 520 158" stroke={INK} strokeWidth="2.6" />
        </>
      ) : (
        <>
          <LaptopScreen x={232} y={54} w={176} h={104} mode="filter" />
          <g transform="translate(46, 86)">
            <rect x="0" y="0" width="132" height="68" rx="5" fill={RAISE} stroke={INK} strokeWidth="1.8" />
            <rect x="12" y="14" width="108" height="8" rx="2" fill={CANVAS} stroke={HAIR} strokeWidth="1" />
            <rect x="12" y="29" width="76" height="8" rx="2" fill={CYAN} />
            <rect x="26" y="44" width="94" height="8" rx="2" fill={CANVAS} stroke={HAIR} strokeWidth="1" />
            <text x="66" y="84" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="8.5" fontWeight="700" fill={INK}>DAW</text>
          </g>
          <line x1="178" y1="118" x2="238" y2="118" stroke={CYAN} strokeWidth="2.2" strokeDasharray="5 4" />

          <WirelessTablet x={464} y={70} w={132} h={82} />
          <WifiLink x1={408} y1={112} x2={460} y2={112} />

          <g transform="translate(260, 188)">
            <rect x="0" y="0" width="120" height="48" rx="4" fill={RAISE} stroke={INK} strokeWidth="1.9" />
            <text x="60" y="28" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="9" fontWeight="700" fill={INK}>P1 · P2</text>
          </g>
          <line x1="320" y1="158" x2="320" y2="188" stroke={INK} strokeWidth="2.6" />

          <SynthBox x={56} y={266} w={184} h={80} formFactor={synthFormFactor} activeCurve="filter" curveColor={ACCENT} />
          <SynthBox x={400} y={266} w={184} h={80} formFactor={synth2FormFactor} activeCurve="adsr" curveColor={OLED_CYAN} />
          <path d="M 240 296 C 272 296, 286 266, 294 236" fill="none" stroke={ACCENT} strokeWidth="2.4" />
          <path d="M 400 296 C 368 296, 354 266, 346 236" fill="none" stroke={ACCENT} strokeWidth="2.4" />
        </>
      )}
    </svg>
  );
}

function Chapter04Diagram({ subsectionId, synthFormFactor, synth2FormFactor }) {
  const isOverhead = subsectionId === 'overhead-map' || subsectionId === 'overhead-with-ipad';
  const showIpad = subsectionId === 'overhead-with-ipad';

  return (
    <svg viewBox="0 0 640 420" className="w-full h-full" role="img" aria-label="Dual full-size keyboard studio rig routed through one central MIDI Hub">
      {isOverhead && <DraftingGrid />}

      <LaptopScreen x={246} y={48} w={148} h={88} mode="filter" />

      <g transform="translate(262, 160)">
        <rect x="0" y="0" width="116" height="42" rx="4" fill={RAISE} stroke={INK} strokeWidth="1.8" />
        <text x="58" y="25" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="8.5" fontWeight="700" fill={INK}>P1 · P2</text>
      </g>
      <line x1="320" y1="136" x2="320" y2="160" stroke={INK} strokeWidth="2.4" />

      <SynthBox x={64} y={178} w={156} h={72} formFactor={synthFormFactor} activeCurve="filter" curveColor={ACCENT} />
      <SynthBox x={420} y={178} w={156} h={72} formFactor={synth2FormFactor} activeCurve="adsr" curveColor={OLED_CYAN} />
      <line x1="220" y1="202" x2="262" y2="188" stroke={INK} strokeWidth="2.2" />
      <line x1="420" y1="202" x2="378" y2="188" stroke={INK} strokeWidth="2.2" />

      <g transform="translate(46, 294)">
        <rect x="0" y="0" width="224" height="72" rx="5" fill={RAISE} stroke={INK} strokeWidth="2" />
        <rect x="10" y="8" width="204" height="10" rx="2" fill={CANVAS} stroke={HAIR} strokeWidth="1" />
        <circle cx="20" cy="13" r="3" fill={CYAN} />
        <SynthKeysStrip x={10} y={24} w={204} h={38} keysCount={16} />
      </g>
      <g transform="translate(370, 294)">
        <rect x="0" y="0" width="224" height="72" rx="5" fill={RAISE} stroke={INK} strokeWidth="2" />
        <rect x="10" y="8" width="204" height="10" rx="2" fill={CANVAS} stroke={HAIR} strokeWidth="1" />
        <circle cx="20" cy="13" r="3" fill={CYAN} />
        <SynthKeysStrip x={10} y={24} w={204} h={38} keysCount={16} />
      </g>

      <path d="M 46 322 L 26 322 L 26 98 L 246 98" fill="none" stroke={CYAN} strokeWidth="2.4" />
      <path d="M 594 322 L 614 322 L 614 98 L 394 98" fill="none" stroke={CYAN} strokeWidth="2.4" />

      {showIpad && (
        <g>
          <WirelessTablet x={464} y={46} w={122} h={72} />
          <WifiLink x1={398} y1={84} x2={458} y2={84} />
        </g>
      )}
    </svg>
  );
}

/**
 * Minimal World B inline SVG diagrams.
 * Used for SSR prerendering, prefers-reduced-motion users, and no-WebGL fallback.
 */
export function SetupStaticFallback({
  sectionId = 'one-to-one',
  subsectionId,
  detailActive = false,
  synthFormFactor = 'groovebox',
  synth2FormFactor = 'rack',
  className = '',
}) {
  let diagram;
  if (sectionId === 'one-to-one') {
    diagram = (
      <Chapter01Diagram
        subsectionId={subsectionId}
        synthFormFactor={synthFormFactor}
        detailActive={detailActive}
      />
    );
  } else if (sectionId === 'dual-screens') {
    diagram = (
      <Chapter02Diagram
        synthFormFactor={synthFormFactor}
        synth2FormFactor={synth2FormFactor}
        detailActive={detailActive}
      />
    );
  } else if (sectionId === 'hub-routing') {
    diagram = (
      <Chapter03Diagram
        subsectionId={subsectionId}
        detailActive={detailActive}
        synthFormFactor={synthFormFactor}
        synth2FormFactor={synth2FormFactor}
      />
    );
  } else if (sectionId === 'studio-scale') {
    diagram = (
      <Chapter04Diagram
        subsectionId={subsectionId}
        synthFormFactor={synthFormFactor}
        synth2FormFactor={synth2FormFactor}
      />
    );
  } else {
    diagram = (
      <Chapter01Diagram
        subsectionId="simple-link"
        synthFormFactor={synthFormFactor}
        detailActive={false}
      />
    );
  }

  return (
    <div className={`relative w-full h-full flex items-center justify-center bg-canvas p-4 sm:p-6 overflow-hidden ${className}`}>
      <div aria-hidden="true" className="pointer-events-none absolute inset-3">
        <span className="absolute top-0 left-0 w-3 h-3 border-t border-l border-hairline-strong/60" />
        <span className="absolute top-0 right-0 w-3 h-3 border-t border-r border-hairline-strong/60" />
        <span className="absolute bottom-0 left-0 w-3 h-3 border-b border-l border-hairline-strong/60" />
        <span className="absolute bottom-0 right-0 w-3 h-3 border-b border-r border-hairline-strong/60" />
      </div>

      <div className="pointer-events-none absolute top-4 left-4 flex items-center gap-2">
        <span className="inline-flex items-center px-2 py-0.5 rounded-[3px] border border-hairline-strong/80 bg-canvas/90 font-mono text-[10px] tracking-[0.06em] uppercase text-ink-secondary">
          {detailActive ? '3D' : '2D'}
        </span>
      </div>

      <div className="w-full h-full max-w-[680px] max-h-[460px] flex items-center justify-center">
        {diagram}
      </div>
    </div>
  );
}
