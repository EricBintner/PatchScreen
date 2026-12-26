const INK = '#1E2228';
const HAIR = '#737B87';
const RAISE = '#C6CCD4';
const CANVAS = '#D2D7DE';
const ACCENT = '#D94E28';
const CYAN = '#1496B8';
const OLED_CYAN = '#29B6D8';
const OLED = '#0C0F13';
const OLED_INK = '#EEF2F6';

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

function ControllerGlyph({ x, y, w = 172, h = 60, variant = 'keyboard', opacity = 0.5 }) {
  if (variant === 'drumpad') {
    const padCols = 4;
    const padRows = 4;
    const areaX = x + 32;
    const areaW = w - 42;
    const padW = (areaW - 12) / padCols;
    const padH = (h - 20) / padRows;
    return (
      <g opacity={opacity}>
        <rect x={x} y={y} width={w} height={h} rx="4" fill={RAISE} stroke={INK} strokeWidth="1.8" />
        {[0, 1, 2, 3].map((r) => (
          <circle key={`enc-${r}`} cx={x + 15} cy={y + 12 + r * 11} r="2.8" fill={CANVAS} stroke={INK} strokeWidth="1" />
        ))}
        {Array.from({ length: padRows }).map((_, r) =>
          Array.from({ length: padCols }).map((__, c) => (
            <rect
              key={`pad-${r}-${c}`}
              x={areaX + c * (padW + 4)}
              y={y + 6 + r * (padH + 2.8)}
              width={padW}
              height={padH}
              rx="1.2"
              fill={CANVAS}
              stroke={INK}
              strokeWidth="1"
            />
          )),
        )}
      </g>
    );
  }

  return (
    <g opacity={opacity}>
      <rect x={x} y={y} width={w} height={h} rx="4" fill={RAISE} stroke={INK} strokeWidth="1.8" />
      <rect x={x + 9} y={y + 7} width={w - 18} height="8" rx="1.5" fill={CANVAS} stroke={HAIR} strokeWidth="1" />
      <circle cx={x + 17} cy={y + 11} r="2.2" fill={CYAN} />
      <SynthKeysStrip x={x + 9} y={y + 20} w={w - 18} h={h - 26} keysCount={14} />
    </g>
  );
}

function SynthBox({ x, y, w, h, formFactor, activeCurve = 'filter', curveColor = ACCENT }) {
  return (
    <g transform={`translate(${x}, ${y})`}>
      {formFactor === 'rack' && (
        <>
          <rect x="-8" y="6" width="8" height={h - 12} rx="1.5" fill={RAISE} stroke={INK} strokeWidth="1.4" />
          <rect x={w} y="6" width="8" height={h - 12} rx="1.5" fill={RAISE} stroke={INK} strokeWidth="1.4" />
        </>
      )}
      <rect x="0" y="0" width={w} height={h} rx="5" fill={RAISE} stroke={INK} strokeWidth="1.9" />
      <rect x="12" y="10" width={Math.min(72, w * 0.48)} height="18" rx="2" fill={OLED} />
      {activeCurve === 'filter' && (
        <path
          d={`M 18 23 Q 34 13, ${Math.min(68, w * 0.42)} 21`}
          fill="none"
          stroke={curveColor}
          strokeWidth="1.6"
        />
      )}
      {activeCurve === 'adsr' && (
        <path
          d={`M 18 24 L 28 14 L 38 19 L ${Math.min(64, w * 0.38)} 19 L ${Math.min(78, w * 0.46)} 24`}
          fill="none"
          stroke={curveColor}
          strokeWidth="1.6"
        />
      )}
      <circle cx={w - 22} cy="19" r="7.5" fill={CANVAS} stroke={INK} strokeWidth="1.5" />
      <line x1={w - 22} y1="19" x2={w - 17} y2="14" stroke={curveColor} strokeWidth="1.6" strokeLinecap="round" />
      {formFactor === 'keyboard' ? (
        <SynthKeysStrip x={10} y={h - 28} w={w - 20} h={21} keysCount={14} />
      ) : (
        [0, 1, 2, 3].map((i) => (
          <rect
            key={i}
            x={12 + i * ((w - 30) / 4)}
            y={h - 21}
            width="16"
            height="12"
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

function LaptopScreen({ x, y, w = 160, h = 92 }) {
  return (
    <g transform={`translate(${x}, ${y})`}>
      <rect x="8" y="0" width={w - 16} height={h - 14} rx="5" fill={RAISE} stroke={INK} strokeWidth="1.9" />
      <rect x="16" y="8" width={w - 32} height={h - 30} rx="2" fill={OLED} stroke={INK} strokeWidth="1" />
      <line x1="24" y1="18" x2={w - 48} y2="18" stroke={OLED_INK} strokeWidth="1.2" opacity="0.55" />
      <path
        d={`M 26 ${h - 32} Q ${w * 0.42} 22, ${w * 0.68} ${h - 38} L ${w - 26} ${h - 32}`}
        fill="none"
        stroke={ACCENT}
        strokeWidth="2.2"
      />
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

function DinPort({ cx, cy, r = 15, color = ACCENT, label }) {
  const angles = [180, 135, 90, 45, 0];
  return (
    <g>
      <circle cx={cx} cy={cy} r={r} fill={CANVAS} stroke={color} strokeWidth="2" />
      {angles.map((deg) => {
        const rad = (deg * Math.PI) / 180;
        return (
          <circle
            key={deg}
            cx={cx + Math.cos(rad) * r * 0.56}
            cy={cy + Math.sin(rad) * r * 0.56}
            r="1.5"
            fill={color}
          />
        );
      })}
      {label && (
        <text x={cx} y={cy - r - 6} textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="8.5" fontWeight="700" fill={color}>
          {label}
        </text>
      )}
    </g>
  );
}

function ClassicSynthScenario({ detailActive }) {
  return (
    <svg viewBox="0 0 640 420" className="w-full h-full" role="img" aria-label="Classic main synth connected to the computer MIDI hub with direct audio">
      {detailActive && (
        <rect x="26" y="26" width="588" height="368" rx="4" fill="none" stroke={ACCENT} strokeWidth="1.2" strokeDasharray="6 6" opacity="0.5" />
      )}
      {/* 50% Direct Audio */}
      <g transform="translate(52, 96)" opacity="0.5">
        <rect x="0" y="0" width="96" height="62" rx="4" fill={RAISE} stroke={INK} strokeWidth="1.5" />
        <circle cx="28" cy="31" r="13" fill={CANVAS} stroke={INK} strokeWidth="1.3" />
        <circle cx="68" cy="31" r="13" fill={CANVAS} stroke={INK} strokeWidth="1.3" />
      </g>
      <path d="M 194 252 L 100 158" stroke={HAIR} strokeWidth="1.6" strokeDasharray="4 4" opacity="0.5" />

      {/* 1:1 Laptop Screen directly behind Main Synth */}
      <LaptopScreen x={200} y={66} w={184} h={104} />
      <text x={292} y={50} textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="9.5" fontWeight="700" letterSpacing="0.04em" fill={ACCENT}>
        Main Synth · MIDI Hub
      </text>

      {/* Single USB-MIDI Interface */}
      <g transform="translate(446, 166)">
        <rect x="0" y="0" width="112" height="54" rx="4" fill={RAISE} stroke={INK} strokeWidth="1.8" />
        <circle cx="18" cy="27" r="3.5" fill={ACCENT} />
        <text x="64" y="31" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="9.5" fontWeight="700" fill={INK}>MIDI</text>
      </g>

      <path d="M 384 126 L 446 192" stroke={INK} strokeWidth="2.4" />
      <path d="M 384 258 C 446 258, 496 258, 496 220" fill="none" stroke={ACCENT} strokeWidth="2.8" />

      {/* Fixed Hero Main Synth */}
      <SynthBox x={194} y={226} w={196} h={84} formFactor="keyboard" activeCurve="filter" curveColor={ACCENT} />
    </svg>
  );
}

function LocalDevicesScenario({ controllerVariant, detailActive }) {
  return (
    <svg viewBox="0 0 640 420" className="w-full h-full" role="img" aria-label="Main Synth on computer MIDI Hub paired with Aux Synth on a cable-free wireless iPad">
      {detailActive && (
        <rect x="26" y="26" width="588" height="368" rx="4" fill="none" stroke={CYAN} strokeWidth="1.2" strokeDasharray="6 6" opacity="0.5" />
      )}

      {/* Left 1:1 Station: Main Synth · MIDI Hub */}
      <LaptopScreen x={56} y={54} w={172} h={98} />
      <text x={142} y={40} textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="9" fontWeight="700" letterSpacing="0.04em" fill={ACCENT}>
        Main Synth · MIDI Hub
      </text>
      <SynthBox x={48} y={206} w={188} h={78} formFactor="keyboard" activeCurve="filter" curveColor={ACCENT} />

      {/* Right 1:1 Station: Aux Synth · Wireless (shifted up/right for wide open-air clearance) */}
      <WirelessTablet x={426} y={44} w={164} h={90} />
      <text x={508} y={32} textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="9" fontWeight="700" letterSpacing="0.04em" fill={CYAN}>
        Aux Synth · Wireless
      </text>
      <SynthBox x={404} y={206} w={188} h={74} formFactor="rack" activeCurve="adsr" curveColor={OLED_CYAN} />

      <WifiLink x1={232} y1={100} x2={420} y2={92} />

      <g transform="translate(262, 174)">
        <rect x="0" y="0" width="116" height="48" rx="4" fill={RAISE} stroke={INK} strokeWidth="1.9" />
        <circle cx="20" cy="24" r="3.5" fill={ACCENT} />
        <circle cx="96" cy="24" r="3.5" fill={CYAN} />
        <text x="58" y="28" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="9" fontWeight="700" fill={INK}>P1 · P2</text>
      </g>

      <path d="M 236 248 C 254 248, 262 228, 286 222" fill="none" stroke={ACCENT} strokeWidth="2.4" />
      <path d="M 404 248 C 386 248, 378 228, 354 222" fill="none" stroke={ACCENT} strokeWidth="2.4" />

      {/* 50% front controller routing in front of P1/P2 (zero labels covering keys/pads) */}
      <path d="M 404 336 L 320 336 L 320 256 L 228 118" fill="none" stroke={CYAN} strokeWidth="2" opacity="0.5" />
      <ControllerGlyph x={404} y={306} w={188} h={62} variant={controllerVariant} opacity={0.5} />
    </svg>
  );
}

function DawWorkflowScenario({ subsectionId, controllerVariant, detailActive }) {
  if (subsectionId === 'rear-ports-3d') {
    return (
      <svg viewBox="0 0 640 420" className="w-full h-full" role="img" aria-label="Symmetric rear 5-pin DIN ports for Main Synth and Aux Synth into one 2-port MIDI interface">
        <rect x="24" y="24" width="592" height="372" rx="4" fill="none" stroke={ACCENT} strokeWidth="1.2" strokeDasharray="6 6" opacity="0.55" />
        <g transform="translate(46, 74)">
          <rect x="0" y="0" width="234" height="106" rx="5" fill={RAISE} stroke={INK} strokeWidth="2" />
          <DinPort cx={74} cy={66} r={18} color={ACCENT} label="IN" />
          <DinPort cx={158} cy={66} r={18} color={INK} label="OUT" />
          <text x="117" y="-12" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="9.5" fontWeight="700" fill={ACCENT}>
            Main Synth
          </text>
        </g>
        <g transform="translate(360, 74)">
          <rect x="0" y="0" width="234" height="106" rx="5" fill={RAISE} stroke={INK} strokeWidth="2" />
          <DinPort cx={76} cy={66} r={18} color={ACCENT} label="IN" />
          <DinPort cx={160} cy={66} r={18} color={INK} label="OUT" />
          <text x="117" y="-12" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="9.5" fontWeight="700" fill={ACCENT}>
            Aux Synth
          </text>
        </g>
        <g transform="translate(132, 276)">
          <rect x="0" y="0" width="376" height="86" rx="5" fill={RAISE} stroke={INK} strokeWidth="2" />
          <DinPort cx={54} cy={46} r={14} color={ACCENT} />
          <DinPort cx={124} cy={46} r={14} color={INK} />
          <line x1="188" y1="16" x2="188" y2="70" stroke={HAIR} strokeWidth="1" strokeDasharray="3 3" />
          <DinPort cx={252} cy={46} r={14} color={ACCENT} />
          <DinPort cx={322} cy={46} r={14} color={INK} />
          <text x="89" y="20" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="9" fontWeight="700" fill={INK}>P1</text>
          <text x="287" y="20" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="9" fontWeight="700" fill={INK}>P2</text>
        </g>
        <path d="M 186 308 L 120 158" stroke={ACCENT} strokeWidth="2.8" />
        <path d="M 256 308 L 204 158" stroke={INK} strokeWidth="2.6" />
        <path d="M 384 308 L 436 158" stroke={ACCENT} strokeWidth="2.8" />
        <path d="M 454 308 L 520 158" stroke={INK} strokeWidth="2.6" />
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 640 420" className="w-full h-full" role="img" aria-label="DAW workflow keeping the Main Synth MIDI Hub and Aux Synth wireless iPad live together">
      {detailActive && (
        <rect x="26" y="26" width="588" height="368" rx="4" fill="none" stroke={CYAN} strokeWidth="1.2" strokeDasharray="6 6" opacity="0.5" />
      )}

      {/* 50% DAW */}
      <g transform="translate(24, 72)" opacity="0.5">
        <rect x="0" y="0" width="98" height="62" rx="4" fill={RAISE} stroke={INK} strokeWidth="1.6" />
        <rect x="10" y="12" width="78" height="7" rx="1.5" fill={CANVAS} stroke={HAIR} strokeWidth="1" />
        <rect x="10" y="26" width="54" height="7" rx="1.5" fill={CYAN} />
        <rect x="22" y="40" width="66" height="7" rx="1.5" fill={CANVAS} stroke={HAIR} strokeWidth="1" />
        <text x="49" y="76" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="8.5" fontWeight="700" fill={INK}>DAW</text>
      </g>
      <line x1="122" y1="104" x2="152" y2="104" stroke={CYAN} strokeWidth="2" strokeDasharray="5 4" opacity="0.5" />

      {/* Main Synth · MIDI Hub + Aux Synth · Wireless (shifted up/right for wide open-air clearance) */}
      <LaptopScreen x={148} y={54} w={156} h={94} />
      <text x={226} y={40} textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="8.5" fontWeight="700" letterSpacing="0.04em" fill={ACCENT}>
        Main Synth · MIDI Hub
      </text>
      <WirelessTablet x={442} y={44} w={152} h={86} />
      <text x={518} y={32} textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="8.5" fontWeight="700" letterSpacing="0.04em" fill={CYAN}>
        Aux Synth · Wireless
      </text>
      <WifiLink x1={308} y1={98} x2={436} y2={90} />

      {/* P1/P2 MIDI Hub */}
      <g transform="translate(296, 174)">
        <rect x="0" y="0" width="96" height="44" rx="4" fill={RAISE} stroke={INK} strokeWidth="1.9" />
        <text x="48" y="26" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="8.5" fontWeight="700" fill={INK}>P1 · P2</text>
      </g>

      {/* Fixed Hero Cast: Main Synth + Aux Synth */}
      <SynthBox x={96} y={206} w={172} h={76} formFactor="keyboard" activeCurve="filter" curveColor={ACCENT} />
      <SynthBox x={416} y={206} w={172} h={74} formFactor="rack" activeCurve="adsr" curveColor={OLED_CYAN} />
      <path d="M 268 238 L 296 202" stroke={ACCENT} strokeWidth="2.4" />
      <path d="M 416 238 L 392 202" stroke={ACCENT} strokeWidth="2.4" />

      {/* 50% front controller carrying over Scenario 2 choice (zero labels covering keys/pads) */}
      <path d="M 416 336 L 344 336 L 344 256 L 304 118" fill="none" stroke={CYAN} strokeWidth="2" opacity="0.5" />
      <ControllerGlyph x={416} y={306} w={172} h={62} variant={controllerVariant} opacity={0.5} />
    </svg>
  );
}

/**
 * Minimal World B inline SVG diagrams for the fixed-cast 3 Studio Scenarios.
 * Used for SSR prerendering, prefers-reduced-motion users, and no-WebGL fallback.
 */
export function SetupStaticFallback({
  sectionId = 'classic-synth',
  subsectionId,
  detailActive = false,
  controllerVariant = 'keyboard',
  className = '',
}) {
  let diagram;
  if (sectionId === 'local-devices') {
    diagram = (
      <LocalDevicesScenario
        controllerVariant={controllerVariant}
        detailActive={detailActive}
      />
    );
  } else if (sectionId === 'daw-workflow') {
    diagram = (
      <DawWorkflowScenario
        subsectionId={subsectionId}
        controllerVariant={controllerVariant}
        detailActive={detailActive}
      />
    );
  } else {
    diagram = <ClassicSynthScenario detailActive={detailActive} />;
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
