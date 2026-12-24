const INK = '#1E2228';
const MUTED = '#464E59';
const HAIR = '#737B87';
const GRID = '#B4BBC5';
const RAISE = '#C6CCD4';
const CANVAS = '#D2D7DE';
const ACCENT = '#D94E28';
const OLED = '#0C0F13';
const OLED_INK = '#EEF2F6';
const OK = '#1F6E56';

function getSynthTag(synthFormFactor) {
  if (synthFormFactor === 'rack') return '19" RACK';
  if (synthFormFactor === 'keyboard') return 'KEYBOARD';
  return 'GROOVEBOX';
}

function SynthKeysStrip({ x, y, w, h }) {
  const count = 12;
  const kw = w / count;
  const blackIdx = [0, 1, 3, 4, 5, 7, 8, 10];
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} rx="1.5" fill={CANVAS} stroke={INK} strokeWidth="1.2" />
      {Array.from({ length: count - 1 }).map((_, i) => (
        <line
          key={`wk-${i}`}
          x1={x + kw * (i + 1)}
          y1={y}
          x2={x + kw * (i + 1)}
          y2={y + h}
          stroke={INK}
          strokeWidth="0.8"
        />
      ))}
      {blackIdx.map((idx) => (
        <rect
          key={`bk-${idx}`}
          x={x + kw * (idx + 0.68)}
          y={y}
          width={kw * 0.64}
          height={h * 0.58}
          rx="1"
          fill={INK}
        />
      ))}
    </g>
  );
}

function SynthRackEars({ w, h }) {
  return (
    <g>
      <rect x="-10" y="6" width="10" height={h - 12} rx="2" fill={RAISE} stroke={INK} strokeWidth="1.6" />
      <circle cx="-5" cy="18" r="2.2" fill={CANVAS} stroke={INK} strokeWidth="1" />
      <circle cx="-5" cy={h - 18} r="2.2" fill={CANVAS} stroke={INK} strokeWidth="1" />
      <rect x={w} y="6" width="10" height={h - 12} rx="2" fill={RAISE} stroke={INK} strokeWidth="1.6" />
      <circle cx={w + 5} cy="18" r="2.2" fill={CANVAS} stroke={INK} strokeWidth="1" />
      <circle cx={w + 5} cy={h - 18} r="2.2" fill={CANVAS} stroke={INK} strokeWidth="1" />
    </g>
  );
}

function DraftingGrid({ visible = false }) {
  if (!visible) return null;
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

function DinPort({ cx, cy, r = 16, active = false, label }) {
  const stroke = active ? ACCENT : INK;
  // 5 pins arranged in a 180-degree semicircle along the bottom half
  const angles = [180, 135, 90, 45, 0];
  const pinR = r * 0.56;
  return (
    <g>
      <circle cx={cx} cy={cy} r={r} fill={CANVAS} stroke={stroke} strokeWidth={active ? 2.2 : 1.7} />
      <circle cx={cx} cy={cy} r={r * 0.78} fill={RAISE} stroke={stroke} strokeWidth="1" />
      {angles.map((deg) => {
        const rad = (deg * Math.PI) / 180;
        const px = cx + Math.cos(rad) * pinR;
        const py = cy + Math.sin(rad) * pinR;
        return <circle key={deg} cx={px} cy={py} r={Math.max(1.4, r * 0.1)} fill={stroke} />;
      })}
      {label && (
        <text
          x={cx}
          y={cy - r - 8}
          textAnchor="middle"
          fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
          fontSize="10"
          fontWeight="600"
          letterSpacing="0.06em"
          fill={active ? ACCENT : INK}
        >
          {label}
        </text>
      )}
    </g>
  );
}

function WirelessTabletGlyph({ x, y, w = 92, h = 68, active = true }) {
  // HARD RULE: Zero cables, zero ports, zero dongles attached to tablet — open air on all 4 edges.
  return (
    <g transform={`translate(${x}, ${y})`}>
      <rect x="0" y="0" width={w} height={h} rx="7" fill={RAISE} stroke={INK} strokeWidth="1.8" />
      <rect x="7" y="7" width={w - 14} height={h - 14} rx="3" fill={OLED} stroke={INK} strokeWidth="1" />
      {/* Simple filter curve readout */}
      <path
        d={`M ${14} ${h - 18} L ${w * 0.34} ${h - 28} Q ${w * 0.56} ${14} ${w * 0.68} ${h - 24} L ${w - 14} ${h - 18}`}
        fill="none"
        stroke={active ? ACCENT : OLED_INK}
        strokeWidth="1.6"
      />
      <line x1="14" y1="16" x2="34" y2="16" stroke={OLED_INK} strokeWidth="1.5" opacity="0.8" />
      <line x1={w - 28} y1="16" x2={w - 14} y2="16" stroke={OLED_INK} strokeWidth="1.5" opacity="0.45" />
      <text
        x={w / 2}
        y={h + 15}
        textAnchor="middle"
        fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
        fontSize="9.5"
        fontWeight="600"
        letterSpacing="0.06em"
        fill={INK}
      >
        WIRELESS TABLET
      </text>
    </g>
  );
}

function WifiArcs({ x1, y1, x2, y2 }) {
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  const angle = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI;
  return (
    <g>
      <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={ACCENT} strokeWidth="1.5" strokeDasharray="4 4" opacity="0.7" />
      <g transform={`translate(${mx}, ${my}) rotate(${angle})`}>
        {[10, 18, 26].map((r) => (
          <path
            key={r}
            d={`M ${-r * 0.35} ${-r * 0.72} A ${r} ${r} 0 0 1 ${-r * 0.35} ${r * 0.72}`}
            fill="none"
            stroke={ACCENT}
            strokeWidth="1.7"
            strokeLinecap="round"
          />
        ))}
      </g>
      <text
        x={mx}
        y={my - 18}
        textAnchor="middle"
        fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
        fontSize="9"
        fontWeight="600"
        letterSpacing="0.08em"
        fill={ACCENT}
      >
        LOCAL WI-FI
      </text>
    </g>
  );
}

function PartsDiagram({ subsectionId, synthFormFactor }) {
  const synthTag = getSynthTag(synthFormFactor);
  if (subsectionId === 'adapter-check') {
    return (
      <svg viewBox="0 0 640 420" className="w-full h-full" role="img" aria-label="Adapter check comparing buffered USB-MIDI interface against generic unbranded cable">
        {/* Good card */}
        <rect x="44" y="54" width="256" height="304" rx="6" fill={RAISE} stroke={INK} strokeWidth="2" />
        <rect x="64" y="72" width="44" height="22" rx="3" fill={OK} />
        <text x="86" y="87" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="12" fontWeight="700" fill="#FFFFFF">✓</text>
        <text x="120" y="87" fontFamily="ui-monospace, monospace" fontSize="11" fontWeight="700" letterSpacing="0.06em" fill={INK}>BUFFERED USB-MIDI</text>

        <rect x="98" y="148" width="148" height="72" rx="5" fill={CANVAS} stroke={INK} strokeWidth="2" />
        <circle cx="122" cy="184" r="4" fill={ACCENT} />
        <circle cx="138" cy="184" r="4" fill={INK} />
        <text x="184" y="180" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="10" fontWeight="700" fill={INK}>MIDI</text>
        <text x="184" y="194" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="9" fill={MUTED}>FULL BUFFER</text>
        {/* Two DIN leads */}
        <path d="M 134 220 L 134 268" stroke={INK} strokeWidth="2.4" />
        <path d="M 210 220 L 210 268" stroke={INK} strokeWidth="2.4" />
        <DinPort cx={134} cy={284} r={14} />
        <DinPort cx={210} cy={284} r={14} />
        {/* USB lead */}
        <path d="M 172 148 L 172 118" stroke={ACCENT} strokeWidth="2.4" />
        <rect x="160" y="106" width="24" height="14" rx="2" fill={CANVAS} stroke={ACCENT} strokeWidth="1.8" />
        <text x="172" y="330" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="10" fill={MUTED}>Handles full patch dumps</text>

        {/* Bad card */}
        <rect x="340" y="54" width="256" height="304" rx="6" fill={CANVAS} stroke={ACCENT} strokeWidth="2" strokeDasharray="6 4" />
        <rect x="360" y="72" width="44" height="22" rx="3" fill={ACCENT} />
        <text x="382" y="87" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="12" fontWeight="700" fill="#FFFFFF">✗</text>
        <text x="416" y="87" fontFamily="ui-monospace, monospace" fontSize="11" fontWeight="700" letterSpacing="0.06em" fill={INK}>$5 GENERIC CABLE</text>

        <circle cx="468" cy="184" r="34" fill={RAISE} stroke={HAIR} strokeWidth="1.8" />
        <text x="468" y="191" textAnchor="middle" fontFamily="sans-serif" fontSize="24" fill={MUTED}>♪</text>
        <path d="M 438 206 C 414 238, 414 256, 428 282" fill="none" stroke={HAIR} strokeWidth="2" strokeDasharray="4 4" />
        <path d="M 498 206 C 522 238, 522 256, 508 282" fill="none" stroke={HAIR} strokeWidth="2" strokeDasharray="4 4" />
        <path d="M 468 150 L 468 118" stroke={HAIR} strokeWidth="2" strokeDasharray="4 4" />
        {/* Big clean X */}
        <line x1="418" y1="138" x2="518" y2="232" stroke={ACCENT} strokeWidth="3.2" strokeLinecap="round" />
        <line x1="518" y1="138" x2="418" y2="232" stroke={ACCENT} strokeWidth="3.2" strokeLinecap="round" />
        <text x="468" y="330" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="10" fill={MUTED}>Drops patch data silently</text>
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 640 420" className="w-full h-full" role="img" aria-label="Knolled parts list: synthesizer, computer, buffered USB-MIDI interface, and two 5-pin DIN MIDI cables">
      {/* 1. Synth */}
      <g transform="translate(52, 68)">
        {synthFormFactor === 'rack' && <SynthRackEars w={236} h={108} />}
        <rect
          x="0"
          y={synthFormFactor === 'rack' ? 14 : 0}
          width="236"
          height={synthFormFactor === 'rack' ? 84 : 148}
          rx="6"
          fill={RAISE}
          stroke={INK}
          strokeWidth="2"
        />
        <rect x="20" y={synthFormFactor === 'rack' ? 28 : 20} width="110" height="32" rx="3" fill={OLED} stroke={INK} strokeWidth="1.2" />
        <line x1="30" y1={synthFormFactor === 'rack' ? 44 : 36} x2="88" y2={synthFormFactor === 'rack' ? 44 : 36} stroke={OLED_INK} strokeWidth="1.5" opacity="0.8" />
        {[0, 1, 2, 3].map((i) => (
          <circle
            key={i}
            cx={164 + (i % 2) * 34}
            cy={(synthFormFactor === 'rack' ? 40 : 36) + Math.floor(i / 2) * (synthFormFactor === 'rack' ? 26 : 34)}
            r="10"
            fill={CANVAS}
            stroke={INK}
            strokeWidth="1.6"
          />
        ))}
        {synthFormFactor === 'keyboard' ? (
          <SynthKeysStrip x={18} y={84} w={200} h={48} />
        ) : synthFormFactor === 'rack' ? (
          [0, 1, 2, 3].map((i) => (
            <rect key={i} x={20 + i * 28} y={68} width="20" height="16" rx="2" fill={CANVAS} stroke={INK} strokeWidth="1.5" />
          ))
        ) : (
          <>
            {[0, 1, 2, 3].map((i) => (
              <rect key={i} x={20 + i * 28} y={76} width="20" height="20" rx="2" fill={CANVAS} stroke={INK} strokeWidth="1.5" />
            ))}
            {[0, 1, 2, 3].map((i) => (
              <rect key={i} x={20 + i * 28} y={106} width="20" height="20" rx="2" fill={CANVAS} stroke={INK} strokeWidth="1.5" />
            ))}
          </>
        )}
        <text x="0" y="-12" fontFamily="ui-monospace, monospace" fontSize="11" fontWeight="700" letterSpacing="0.06em" fill={INK}>
          1× SYNTH · {synthTag}
        </text>
      </g>

      {/* 2. Computer */}
      <g transform="translate(348, 68)">
        <rect x="24" y="0" width="196" height="122" rx="6" fill={RAISE} stroke={INK} strokeWidth="2" />
        <rect x="36" y="12" width="172" height="98" rx="3" fill={CANVAS} stroke={INK} strokeWidth="1.4" />
        <rect x="48" y="24" width="148" height="22" rx="2" fill={OLED} />
        <path d="M 60 88 Q 108 42, 160 80 L 190 88" fill="none" stroke={INK} strokeWidth="1.8" />
        <path d="M 6 122 L 238 122 L 222 146 L 22 146 Z" fill={RAISE} stroke={INK} strokeWidth="2" />
        <text x="24" y="-12" fontFamily="ui-monospace, monospace" fontSize="11" fontWeight="700" letterSpacing="0.06em" fill={INK}>1× COMPUTER</text>
      </g>

      {/* 3. USB-MIDI Interface */}
      <g transform="translate(76, 276)">
        <rect x="0" y="0" width="176" height="74" rx="5" fill={RAISE} stroke={INK} strokeWidth="2" />
        <circle cx="24" cy="37" r="4.5" fill={ACCENT} />
        <text x="98" y="34" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="11" fontWeight="700" fill={INK}>USB-MIDI</text>
        <text x="98" y="50" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="9.5" fill={MUTED}>BUFFERED</text>
        <text x="0" y="-12" fontFamily="ui-monospace, monospace" fontSize="11" fontWeight="700" letterSpacing="0.06em" fill={INK}>1× MIDI INTERFACE</text>
      </g>

      {/* 4. 2x DIN Cables */}
      <g transform="translate(348, 276)">
        <rect x="0" y="0" width="232" height="74" rx="5" fill={CANVAS} stroke={HAIR} strokeWidth="1.4" strokeDasharray="4 4" />
        <path d="M 32 24 C 82 24, 150 24, 200 24" stroke={INK} strokeWidth="2.8" fill="none" />
        <path d="M 32 50 C 82 50, 150 50, 200 50" stroke={ACCENT} strokeWidth="2.8" fill="none" />
        <circle cx="32" cy="24" r="6" fill={CANVAS} stroke={INK} strokeWidth="1.8" />
        <circle cx="200" cy="24" r="6" fill={CANVAS} stroke={INK} strokeWidth="1.8" />
        <circle cx="32" cy="50" r="6" fill={CANVAS} stroke={ACCENT} strokeWidth="1.8" />
        <circle cx="200" cy="50" r="6" fill={CANVAS} stroke={ACCENT} strokeWidth="1.8" />
        <text x="0" y="-12" fontFamily="ui-monospace, monospace" fontSize="11" fontWeight="700" letterSpacing="0.06em" fill={INK}>2× 5-PIN DIN CABLES</text>
      </g>
    </svg>
  );
}

function UsbDiagram() {
  return (
    <svg viewBox="0 0 640 420" className="w-full h-full" role="img" aria-label="Connect buffered USB-MIDI interface to the computer USB port">
      {/* Computer */}
      <g transform="translate(324, 96)">
        <rect x="20" y="0" width="212" height="138" rx="6" fill={RAISE} stroke={INK} strokeWidth="2" />
        <rect x="34" y="14" width="184" height="110" rx="3" fill={CANVAS} stroke={INK} strokeWidth="1.5" />
        <rect x="46" y="28" width="160" height="24" rx="2" fill={OLED} />
        <text x="58" y="44" fontFamily="ui-monospace, monospace" fontSize="10" fill={OLED_INK}>PATCHSCREEN HUB</text>
        <path d="M 4 138 L 248 138 L 230 166 L 22 166 Z" fill={RAISE} stroke={INK} strokeWidth="2" />
        {/* USB port highlight */}
        <rect x="0" y="147" width="12" height="10" rx="2" fill={ACCENT} />
        <text x="126" y="200" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="11" fontWeight="700" letterSpacing="0.06em" fill={INK}>COMPUTER (HUB)</text>
      </g>

      {/* USB-MIDI Interface */}
      <g transform="translate(68, 178)">
        <rect x="0" y="0" width="144" height="84" rx="5" fill={RAISE} stroke={INK} strokeWidth="2" />
        <circle cx="24" cy="42" r="5" fill={ACCENT} />
        <text x="82" y="39" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="11" fontWeight="700" fill={INK}>USB-MIDI</text>
        <text x="82" y="55" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="9.5" fill={MUTED}>BUFFERED</text>
        <text x="72" y="114" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="10.5" fontWeight="700" letterSpacing="0.06em" fill={INK}>MIDI INTERFACE</text>
      </g>

      {/* Active USB Cable */}
      <path d="M 212 220 C 266 220, 272 248, 326 248" fill="none" stroke={ACCENT} strokeWidth="4" strokeLinecap="round" />
      <polygon points="318,242 330,248 318,254" fill={ACCENT} />
      <rect x="234" y="192" width="60" height="22" rx="3" fill={ACCENT} />
      <text x="264" y="207" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="10" fontWeight="700" letterSpacing="0.06em" fill="#FFFFFF">USB</text>
    </svg>
  );
}

function MidiDiagram({ subsectionId, detailActive, synthFormFactor }) {
  const showSecond = subsectionId === 'in-to-out' || subsectionId === 'pin-check-3d';
  const isDetail = detailActive || subsectionId === 'pin-check-3d';
  const synthTag = getSynthTag(synthFormFactor);
  return (
    <svg
      viewBox="0 0 640 420"
      className="w-full h-full"
      role="img"
      aria-label={
        showSecond
          ? `Rear panel of ${synthTag} showing both 5-pin DIN crossover MIDI cables for two-way sync`
          : `Rear panel of ${synthTag} showing first 5-pin DIN MIDI cable from interface OUT to synth IN`
      }
    >
      {/* Detail frame accent */}
      {isDetail && (
        <rect x="26" y="26" width="588" height="368" rx="4" fill="none" stroke={ACCENT} strokeWidth="1.2" strokeDasharray="6 6" opacity="0.55" />
      )}

      {/* Synth Rear Panel */}
      <g transform="translate(86, 54)">
        {synthFormFactor === 'rack' && <SynthRackEars w={468} h={148} />}
        <rect x="0" y="0" width="468" height="148" rx="6" fill={RAISE} stroke={INK} strokeWidth="2.2" />
        <text x="22" y="26" fontFamily="ui-monospace, monospace" fontSize="10.5" fontWeight="700" letterSpacing="0.08em" fill={MUTED}>
          {isDetail ? `${synthTag} REAR PANEL — PINOUT DETAIL` : `${synthTag} REAR PANEL`}
        </text>
        <line x1="20" y1="36" x2="448" y2="36" stroke={HAIR} strokeWidth="1" />

        <DinPort cx={128} cy={92} r={isDetail ? 28 : 22} active={!showSecond} label="MIDI IN" />
        <DinPort cx={238} cy={92} r={isDetail ? 28 : 22} active={showSecond} label="MIDI OUT" />

        {/* ¼" audio */}
        <g opacity="0.55">
          <circle cx="332" cy={92} r="10" fill={CANVAS} stroke={HAIR} strokeWidth="1.6" />
          <circle cx="332" cy={92} r="4" fill={HAIR} />
          <circle cx="362" cy={92} r="10" fill={CANVAS} stroke={HAIR} strokeWidth="1.6" />
          <circle cx="362" cy={92} r="4" fill={HAIR} />
          <text x="347" y="64" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="9" fill={MUTED}>¼" OUT</text>
        </g>

        {/* Legacy USB 1.0 crossed out */}
        <g transform="translate(402, 78)">
          <rect x="0" y="0" width="32" height="28" rx="3" fill={CANVAS} stroke={ACCENT} strokeWidth="1.6" />
          <rect x="8" y="8" width="16" height="12" rx="1" fill={RAISE} stroke={HAIR} strokeWidth="1.2" />
          <line x1="-4" y1="-4" x2="36" y2="32" stroke={ACCENT} strokeWidth="2.4" />
          <line x1="36" y1="-4" x2="-4" y2="32" stroke={ACCENT} strokeWidth="2.4" />
          <text x="16" y="-14" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="9" fontWeight="700" fill={ACCENT}>SKIP USB</text>
        </g>
      </g>

      {/* USB-MIDI Interface below */}
      <g transform="translate(158, 286)">
        <rect x="0" y="0" width="324" height="86" rx="5" fill={RAISE} stroke={INK} strokeWidth="2" />
        <DinPort cx={56} cy={46} r={16} active={!showSecond} />
        <DinPort cx={166} cy={46} r={16} active={showSecond} />
        <text x="56" y="76" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="9.5" fontWeight="700" fill={!showSecond ? ACCENT : INK}>OUT</text>
        <text x="166" y="76" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="9.5" fontWeight="700" fill={showSecond ? ACCENT : INK}>IN</text>
        <text x="258" y="42" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="10.5" fontWeight="700" fill={INK}>MIDI</text>
        <text x="258" y="56" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="9.5" fill={MUTED}>INTERFACE</text>
      </g>

      {/* Cable 1: Interface OUT -> Synth IN */}
      <path
        d="M 214 316 C 214 254, 214 230, 214 170"
        fill="none"
        stroke={showSecond ? INK : ACCENT}
        strokeWidth={showSecond ? 3 : 4}
        strokeLinecap="round"
      />
      <polygon points="208,180 214,166 220,180" fill={showSecond ? INK : ACCENT} />

      {/* Cable 2: Synth OUT -> Interface IN */}
      <path
        d="M 324 170 C 324 230, 324 254, 324 316"
        fill="none"
        stroke={showSecond ? ACCENT : HAIR}
        strokeWidth={showSecond ? 4 : 2}
        strokeDasharray={showSecond ? undefined : '5 5'}
        opacity={showSecond ? 1 : 0.45}
        strokeLinecap="round"
      />
      {showSecond && <polygon points="318,304 324,318 330,304" fill={ACCENT} />}

      {/* Callout badge */}
      <rect x="234" y="226" width="70" height="22" rx="3" fill={showSecond ? INK : ACCENT} />
      <text x="269" y="241" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="9.5" fontWeight="700" letterSpacing="0.04em" fill="#FFFFFF">
        {showSecond ? '2-WAY' : 'OUT → IN'}
      </text>
    </svg>
  );
}

function LiveDiagram({ subsectionId, synthFormFactor }) {
  const isOpenScreen = subsectionId === 'open-screen';
  const synthTag = getSynthTag(synthFormFactor);
  return (
    <svg
      viewBox="0 0 640 420"
      className="w-full h-full"
      role="img"
      aria-label={
        isOpenScreen
          ? 'Open PatchScreen browser view synced live with synth knobs over two-way MIDI'
          : 'Audio stays direct from synth quarter-inch outputs to speakers or mixer'
      }
    >
      {/* Synth */}
      <g transform="translate(52, 134)">
        {synthFormFactor === 'rack' && <SynthRackEars w={196} h={108} />}
        <rect x="0" y="0" width="196" height={synthFormFactor === 'rack' ? 92 : 128} rx="6" fill={RAISE} stroke={INK} strokeWidth="2" />
        <rect x="18" y="18" width="96" height="28" rx="3" fill={OLED} />
        <path d="M 28 38 Q 64 20, 102 36" fill="none" stroke={isOpenScreen ? ACCENT : OLED_INK} strokeWidth="1.6" />
        <circle cx="152" cy="34" r="14" fill={CANVAS} stroke={isOpenScreen ? ACCENT : INK} strokeWidth={isOpenScreen ? 2.4 : 1.8} />
        <line x1="152" y1="34" x2="160" y2="24" stroke={isOpenScreen ? ACCENT : INK} strokeWidth="2" strokeLinecap="round" />
        {synthFormFactor === 'keyboard' ? (
          <SynthKeysStrip x={16} y={70} w={164} h={42} />
        ) : (
          [0, 1, 2, 3].map((i) => (
            <rect key={i} x={18 + i * 38} y={62} width="26" height="18" rx="2" fill={CANVAS} stroke={INK} strokeWidth="1.4" />
          ))
        )}
        <text x="98" y="152" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="10.5" fontWeight="700" letterSpacing="0.06em" fill={INK}>
          {synthTag}
        </text>
      </g>

      {/* Speakers / Audio Block (bottom center) */}
      <g transform="translate(362, 266)" opacity={isOpenScreen ? 0.45 : 1}>
        <rect x="0" y="0" width="212" height="84" rx="6" fill={RAISE} stroke={isOpenScreen ? HAIR : INK} strokeWidth="2" />
        <circle cx="52" cy="42" r="24" fill={CANVAS} stroke={isOpenScreen ? HAIR : INK} strokeWidth="1.8" />
        <circle cx="52" cy="42" r="9" fill={isOpenScreen ? HAIR : INK} />
        <circle cx="160" cy="42" r="24" fill={CANVAS} stroke={isOpenScreen ? HAIR : INK} strokeWidth="1.8" />
        <circle cx="160" cy="42" r="9" fill={isOpenScreen ? HAIR : INK} />
        <text x="106" y="106" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="10" fontWeight="700" letterSpacing="0.06em" fill={isOpenScreen ? MUTED : INK}>SPEAKERS / MIXER</text>
      </g>

      {/* Computer Screen (top right) */}
      <g transform="translate(362, 62)" opacity={isOpenScreen ? 1 : 0.45}>
        <rect x="14" y="0" width="184" height="114" rx="6" fill={RAISE} stroke={isOpenScreen ? INK : HAIR} strokeWidth="2" />
        <rect x="26" y="12" width="160" height="90" rx="3" fill={isOpenScreen ? OLED : CANVAS} stroke={INK} strokeWidth="1.2" />
        {isOpenScreen && (
          <>
            <path d="M 42 80 Q 86 24, 140 72 L 170 80" fill="none" stroke={ACCENT} strokeWidth="2.4" />
            <circle cx="96" cy="46" r="4" fill={ACCENT} />
            <line x1="40" y1="24" x2="94" y2="24" stroke={OLED_INK} strokeWidth="1.6" opacity="0.85" />
          </>
        )}
        <path d="M 0 114 L 212 114 L 198 134 L 14 134 Z" fill={RAISE} stroke={isOpenScreen ? INK : HAIR} strokeWidth="2" />
        <text x="106" y="-12" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="10" fontWeight="700" letterSpacing="0.06em" fill={isOpenScreen ? INK : MUTED}>PATCHSCREEN</text>
      </g>

      {/* Direct Audio path */}
      <path
        d="M 248 228 C 296 228, 304 308, 362 308"
        fill="none"
        stroke={isOpenScreen ? HAIR : ACCENT}
        strokeWidth={isOpenScreen ? 2.2 : 3.8}
        strokeDasharray={isOpenScreen ? '5 5' : undefined}
      />
      {!isOpenScreen && (
        <>
          <polygon points="350,302 364,308 350,314" fill={ACCENT} />
          <rect x="262" y="256" width="88" height="22" rx="3" fill={ACCENT} />
          <text x="306" y="271" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="9.5" fontWeight="700" fill="#FFFFFF">¼" DIRECT</text>
        </>
      )}

      {/* 2-way MIDI sync path */}
      <path
        d="M 248 168 C 296 168, 306 122, 362 122"
        fill="none"
        stroke={isOpenScreen ? ACCENT : HAIR}
        strokeWidth={isOpenScreen ? 3.4 : 2}
      />
      {isOpenScreen && (
        <>
          <polygon points="350,116 364,122 350,128" fill={ACCENT} />
          <polygon points="260,162 246,168 260,174" fill={ACCENT} />
          <rect x="264" y="132" width="76" height="22" rx="3" fill={ACCENT} />
          <text x="302" y="147" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="9.5" fontWeight="700" fill="#FFFFFF">LIVE SYNC</text>
        </>
      )}
    </svg>
  );
}

function OverheadDiagram({ scenarioId, variationId, synthFormFactor }) {
  const isWorkstation = scenarioId === 'workstation';
  const showTablet = variationId === 'wireless-tablet' || variationId === 'studio-tablet';
  const isCompactHost = variationId === 'dedicated-host';
  const synthTag = getSynthTag(synthFormFactor);

  return (
    <svg
      viewBox="0 0 640 420"
      className="w-full h-full"
      role="img"
      aria-label={`Overhead studio diagram for ${isWorkstation ? 'Workstation plus DAW' : 'Simple Rig'} setup`}
    >
      <DraftingGrid visible />

      {/* Synth (top-left anchored) */}
      <g transform="translate(56, 72)">
        {synthFormFactor === 'rack' && <SynthRackEars w={184} h={96} />}
        <rect x="0" y="0" width="184" height={synthFormFactor === 'rack' ? 88 : 106} rx="6" fill={RAISE} stroke={INK} strokeWidth="2" />
        <rect x="16" y="16" width="84" height="24" rx="2" fill={OLED} />
        {synthFormFactor === 'keyboard' ? (
          <SynthKeysStrip x={14} y={56} w={156} h={36} />
        ) : (
          [0, 1, 2, 3, 4].map((i) => (
            <circle key={i} cx={24 + i * 32} cy={64} r="8" fill={CANVAS} stroke={INK} strokeWidth="1.5" />
          ))
        )}
        <text x="92" y="-10" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="10" fontWeight="700" letterSpacing="0.06em" fill={INK}>
          SYNTH · {synthTag}
        </text>
      </g>

      {/* USB-MIDI Interface */}
      <g transform="translate(278, 92)">
        <rect x="0" y="0" width="84" height="58" rx="4" fill={RAISE} stroke={INK} strokeWidth="1.8" />
        <circle cx="16" cy="29" r="3.5" fill={ACCENT} />
        <text x="46" y="27" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="9" fontWeight="700" fill={INK}>MIDI</text>
        <text x="46" y="40" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="8" fill={MUTED}>USB I/F</text>
      </g>

      {/* Hub Computer or Compact Spare Host */}
      {isCompactHost ? (
        <g transform="translate(412, 84)">
          <rect x="0" y="0" width="96" height="86" rx="10" fill={RAISE} stroke={INK} strokeWidth="2" />
          <circle cx="48" cy="43" r="10" fill={CANVAS} stroke={INK} strokeWidth="1.4" />
          <circle cx="76" cy="68" r="3.5" fill={ACCENT} />
          <text x="48" y="-10" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="9.5" fontWeight="700" letterSpacing="0.06em" fill={INK}>SPARE MAC / PI</text>
        </g>
      ) : (
        <g transform="translate(402, 74)">
          <rect x="0" y="0" width="142" height="96" rx="5" fill={RAISE} stroke={INK} strokeWidth="2" />
          <rect x="12" y="10" width="118" height="62" rx="2" fill={OLED} />
          <path d="M 24 58 Q 62 22, 108 54" fill="none" stroke={ACCENT} strokeWidth="2" />
          <text x="71" y="-10" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="9.5" fontWeight="700" letterSpacing="0.06em" fill={INK}>
            {isWorkstation ? 'PATCHSCREEN HUB' : 'COMPUTER (HUB)'}
          </text>
        </g>
      )}

      {/* Wired 2-way DIN cables */}
      <line x1="240" y1="114" x2="278" y2="114" stroke={INK} strokeWidth="2.4" />
      <line x1="240" y1="128" x2="278" y2="128" stroke={ACCENT} strokeWidth="2.4" />
      {/* Wired USB cable */}
      <line x1="362" y1="121" x2={isCompactHost ? 412 : 402} y2="121" stroke={INK} strokeWidth="2.6" />

      {/* Direct Audio Block (bottom-left) */}
      <g transform="translate(56, 266)">
        <rect x="0" y="0" width="184" height="74" rx="5" fill={RAISE} stroke={HAIR} strokeWidth="1.8" />
        <circle cx="52" cy="37" r="18" fill={CANVAS} stroke={HAIR} strokeWidth="1.5" />
        <circle cx="132" cy="37" r="18" fill={CANVAS} stroke={HAIR} strokeWidth="1.5" />
        <text x="92" y="92" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="9.5" fontWeight="700" letterSpacing="0.06em" fill={MUTED}>
          {isWorkstation ? 'AUDIO INTERFACE' : 'SPEAKERS / MIXER'}
        </text>
      </g>
      <line x1="148" y1="178" x2="148" y2="266" stroke={HAIR} strokeWidth="2.2" strokeDasharray="5 5" />
      <text x="158" y="226" fontFamily="ui-monospace, monospace" fontSize="9" fill={MUTED}>¼" DIRECT</text>

      {/* Workstation DAW Block (Scenario B) */}
      {isWorkstation && (
        <g>
          <g transform="translate(278, 256)">
            <rect x="0" y="0" width="152" height="84" rx="5" fill={RAISE} stroke={INK} strokeWidth="2" />
            <rect x="14" y="14" width="124" height="10" rx="2" fill={CANVAS} stroke={HAIR} strokeWidth="1" />
            <rect x="14" y="32" width="84" height="10" rx="2" fill={ACCENT} opacity="0.85" />
            <rect x="34" y="50" width="104" height="10" rx="2" fill={CANVAS} stroke={HAIR} strokeWidth="1" />
            <text x="76" y="102" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="9.5" fontWeight="700" letterSpacing="0.06em" fill={INK}>DAW + NOTES</text>
          </g>
          {/* Audio I/F -> DAW */}
          <line x1="240" y1="303" x2="278" y2="303" stroke={HAIR} strokeWidth="2" strokeDasharray="4 4" />
          {/* Virtual MIDI link between Hub and DAW */}
          <path d="M 462 170 L 462 214 L 354 214 L 354 256" fill="none" stroke={ACCENT} strokeWidth="2.2" strokeDasharray="5 4" />
          <text x="412" y="206" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="8.5" fontWeight="700" fill={ACCENT}>VIRTUAL MIDI</text>
        </g>
      )}

      {/* Wireless Tablet — ALWAYS 100% open air on all 4 edges, zero wires */}
      {showTablet && (
        <g>
          <WirelessTabletGlyph x={isWorkstation ? 482 : 418} y={266} w={106} h={74} active />
          <WifiArcs
            x1={isWorkstation ? 500 : 472}
            y1={174}
            x2={isWorkstation ? 530 : 472}
            y2={260}
          />
        </g>
      )}
    </svg>
  );
}

function DualPartsDiagram({ subsectionId, synthFormFactor, synth2FormFactor }) {
  const s1Tag = getSynthTag(synthFormFactor);
  const s2Tag = getSynthTag(synth2FormFactor);
  if (subsectionId === 'adapter-check') {
    return (
      <svg viewBox="0 0 640 420" className="w-full h-full" role="img" aria-label="Adapter check comparing 2-port buffered USB-MIDI interface against generic unbranded splitters and cables">
        {/* Good card */}
        <rect x="44" y="54" width="256" height="304" rx="6" fill={RAISE} stroke={INK} strokeWidth="2" />
        <rect x="64" y="72" width="44" height="22" rx="3" fill={OK} />
        <text x="86" y="87" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="12" fontWeight="700" fill="#FFFFFF">✓</text>
        <text x="120" y="87" fontFamily="ui-monospace, monospace" fontSize="11" fontWeight="700" letterSpacing="0.06em" fill={INK}>2-PORT BUFFERED</text>

        <rect x="78" y="148" width="188" height="72" rx="5" fill={CANVAS} stroke={INK} strokeWidth="2" />
        <circle cx="106" cy="176" r="4" fill={ACCENT} />
        <circle cx="106" cy="194" r="4" fill={INK} />
        <text x="182" y="179" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="10" fontWeight="700" fill={INK}>2-PORT MIDI</text>
        <text x="182" y="195" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="9" fill={MUTED}>P1 + P2 BUFFERS</text>
        <path d="M 108 220 L 108 266" stroke={INK} strokeWidth="2.2" />
        <path d="M 136 220 L 136 266" stroke={INK} strokeWidth="2.2" />
        <path d="M 208 220 L 208 266" stroke={ACCENT} strokeWidth="2.2" />
        <path d="M 236 220 L 236 266" stroke={ACCENT} strokeWidth="2.2" />
        <text x="122" y="284" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="9" fontWeight="700" fill={INK}>PORT 1</text>
        <text x="222" y="284" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="9" fontWeight="700" fill={ACCENT}>PORT 2</text>
        <path d="M 172 148 L 172 118" stroke={ACCENT} strokeWidth="2.4" />
        <rect x="160" y="106" width="24" height="14" rx="2" fill={CANVAS} stroke={ACCENT} strokeWidth="1.8" />
        <text x="172" y="330" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="10" fill={MUTED}>Dedicated 2-way sync per synth</text>

        {/* Bad card */}
        <rect x="340" y="54" width="256" height="304" rx="6" fill={CANVAS} stroke={ACCENT} strokeWidth="2" strokeDasharray="6 4" />
        <rect x="360" y="72" width="44" height="22" rx="3" fill={ACCENT} />
        <text x="382" y="87" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="12" fontWeight="700" fill="#FFFFFF">✗</text>
        <text x="416" y="87" fontFamily="ui-monospace, monospace" fontSize="11" fontWeight="700" letterSpacing="0.06em" fill={INK}>$5 SPLITTER / CABLE</text>

        <circle cx="468" cy="184" r="34" fill={RAISE} stroke={HAIR} strokeWidth="1.8" />
        <text x="468" y="191" textAnchor="middle" fontFamily="sans-serif" fontSize="24" fill={MUTED}>♪</text>
        <path d="M 438 206 C 414 238, 414 256, 428 282" fill="none" stroke={HAIR} strokeWidth="2" strokeDasharray="4 4" />
        <path d="M 498 206 C 522 238, 522 256, 508 282" fill="none" stroke={HAIR} strokeWidth="2" strokeDasharray="4 4" />
        <line x1="418" y1="138" x2="518" y2="232" stroke={ACCENT} strokeWidth="3.2" strokeLinecap="round" />
        <line x1="518" y1="138" x2="418" y2="232" stroke={ACCENT} strokeWidth="3.2" strokeLinecap="round" />
        <text x="468" y="330" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="10" fill={MUTED}>Drops patch data silently</text>
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 640 420" className="w-full h-full" role="img" aria-label="Dual-synth parts list: two hardware synths, 2-port buffered USB-MIDI interface, computer hub, and wireless iPad">
      {/* Synth 1 */}
      <g transform="translate(42, 68)">
        {synthFormFactor === 'rack' && <SynthRackEars w={162} h={92} />}
        <rect x="0" y="0" width="162" height={synthFormFactor === 'rack' ? 80 : 102} rx="6" fill={RAISE} stroke={INK} strokeWidth="2" />
        <rect x="14" y="14" width="74" height="22" rx="2" fill={OLED} />
        {synthFormFactor === 'keyboard' ? (
          <SynthKeysStrip x={12} y={54} w={138} h={34} />
        ) : (
          [0, 1, 2].map((i) => <circle key={i} cx={108 + i * 18} cy={26} r="6.5" fill={CANVAS} stroke={INK} strokeWidth="1.4" />)
        )}
        <text x="0" y="-10" fontFamily="ui-monospace, monospace" fontSize="10" fontWeight="700" letterSpacing="0.06em" fill={INK}>SYNTH 1 · {s1Tag}</text>
      </g>

      {/* Synth 2 */}
      <g transform="translate(238, 68)">
        {synth2FormFactor === 'rack' && <SynthRackEars w={162} h={92} />}
        <rect x="0" y="0" width="162" height={synth2FormFactor === 'rack' ? 80 : 102} rx="6" fill={RAISE} stroke={INK} strokeWidth="2" />
        <rect x="14" y="14" width="74" height="22" rx="2" fill={OLED} />
        {synth2FormFactor === 'keyboard' ? (
          <SynthKeysStrip x={12} y={54} w={138} h={34} />
        ) : (
          [0, 1, 2].map((i) => <circle key={i} cx={108 + i * 18} cy={26} r="6.5" fill={CANVAS} stroke={INK} strokeWidth="1.4" />)
        )}
        <text x="0" y="-10" fontFamily="ui-monospace, monospace" fontSize="10" fontWeight="700" letterSpacing="0.06em" fill={INK}>SYNTH 2 · {s2Tag}</text>
      </g>

      {/* Computer Hub */}
      <g transform="translate(436, 68)">
        <rect x="16" y="0" width="136" height="84" rx="5" fill={RAISE} stroke={INK} strokeWidth="2" />
        <rect x="26" y="10" width="116" height="64" rx="2" fill={CANVAS} stroke={INK} strokeWidth="1.4" />
        <rect x="34" y="18" width="100" height="16" rx="2" fill={OLED} />
        <path d="M 4 84 L 164 84 L 152 102 L 16 102 Z" fill={RAISE} stroke={INK} strokeWidth="1.8" />
        <text x="16" y="-10" fontFamily="ui-monospace, monospace" fontSize="10" fontWeight="700" letterSpacing="0.06em" fill={INK}>1× HUB COMPUTER</text>
      </g>

      {/* 2-Port USB-MIDI Interface */}
      <g transform="translate(48, 258)">
        <rect x="0" y="0" width="212" height="78" rx="5" fill={RAISE} stroke={INK} strokeWidth="2" />
        <circle cx="24" cy="28" r="4.5" fill={ACCENT} />
        <circle cx="24" cy="50" r="4.5" fill={INK} />
        <text x="116" y="36" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="11" fontWeight="700" fill={INK}>2-PORT MIDI</text>
        <text x="116" y="52" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="9.5" fill={MUTED}>P1 + P2 BUFFERED</text>
        <text x="0" y="-12" fontFamily="ui-monospace, monospace" fontSize="10" fontWeight="700" letterSpacing="0.06em" fill={INK}>1× 2-PORT INTERFACE</text>
      </g>

      {/* 4x DIN Cables */}
      <g transform="translate(292, 258)">
        <rect x="0" y="0" width="136" height="78" rx="5" fill={CANVAS} stroke={HAIR} strokeWidth="1.4" strokeDasharray="4 4" />
        {[18, 32, 46, 60].map((cy, idx) => (
          <line key={cy} x1="18" y1={cy} x2="118" y2={cy} stroke={idx < 2 ? INK : ACCENT} strokeWidth="2.4" />
        ))}
        <text x="0" y="-12" fontFamily="ui-monospace, monospace" fontSize="10" fontWeight="700" letterSpacing="0.06em" fill={INK}>4× DIN CABLES</text>
      </g>

      {/* Wireless iPad (100% open air, zero wires) */}
      <WirelessTabletGlyph x={474} y={258} w={110} h={74} active />
    </svg>
  );
}

function DualUsbDiagram() {
  return (
    <svg viewBox="0 0 640 420" className="w-full h-full" role="img" aria-label="One USB cable connects the 2-port buffered MIDI interface to the computer hub">
      <g transform="translate(324, 96)">
        <rect x="20" y="0" width="212" height="138" rx="6" fill={RAISE} stroke={INK} strokeWidth="2" />
        <rect x="34" y="14" width="184" height="110" rx="3" fill={CANVAS} stroke={INK} strokeWidth="1.5" />
        <rect x="46" y="28" width="160" height="24" rx="2" fill={OLED} />
        <text x="58" y="44" fontFamily="ui-monospace, monospace" fontSize="10" fill={OLED_INK}>2-PORT HUB READY</text>
        <path d="M 4 138 L 248 138 L 230 166 L 22 166 Z" fill={RAISE} stroke={INK} strokeWidth="2" />
        <rect x="0" y="147" width="12" height="10" rx="2" fill={ACCENT} />
        <text x="126" y="200" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="11" fontWeight="700" letterSpacing="0.06em" fill={INK}>COMPUTER (HUB)</text>
      </g>

      <g transform="translate(56, 174)">
        <rect x="0" y="0" width="166" height="92" rx="5" fill={RAISE} stroke={INK} strokeWidth="2" />
        <circle cx="24" cy="34" r="4.5" fill={ACCENT} />
        <circle cx="24" cy="58" r="4.5" fill={INK} />
        <text x="92" y="42" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="11" fontWeight="700" fill={INK}>2-PORT MIDI</text>
        <text x="92" y="58" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="9.5" fill={MUTED}>P1 + P2</text>
        <text x="83" y="120" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="10.5" fontWeight="700" letterSpacing="0.06em" fill={INK}>ONE USB LINK</text>
      </g>

      <path d="M 222 220 C 272 220, 276 248, 326 248" fill="none" stroke={ACCENT} strokeWidth="4" strokeLinecap="round" />
      <polygon points="318,242 330,248 318,254" fill={ACCENT} />
      <rect x="240" y="192" width="60" height="22" rx="3" fill={ACCENT} />
      <text x="270" y="207" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="10" fontWeight="700" letterSpacing="0.06em" fill="#FFFFFF">USB</text>
    </svg>
  );
}

function DualMidiDiagram({ subsectionId, detailActive, synthFormFactor, synth2FormFactor }) {
  const showSynth2 = subsectionId === 'synth2-port2' || subsectionId === 'pin-check-3d';
  const isDetail = detailActive || subsectionId === 'pin-check-3d';
  const s1Tag = getSynthTag(synthFormFactor);
  const s2Tag = getSynthTag(synth2FormFactor);
  return (
    <svg viewBox="0 0 640 420" className="w-full h-full" role="img" aria-label="Dual synth rear panels wired to Port 1 and Port 2 on a 2-port USB-MIDI interface">
      {isDetail && (
        <rect x="24" y="24" width="592" height="372" rx="4" fill="none" stroke={ACCENT} strokeWidth="1.2" strokeDasharray="6 6" opacity="0.55" />
      )}

      {/* Synth 1 Rear Panel (left -> Port 1) */}
      <g transform="translate(46, 56)">
        <rect x="0" y="0" width="256" height="122" rx="6" fill={RAISE} stroke={INK} strokeWidth="2" />
        <text x="14" y="22" fontFamily="ui-monospace, monospace" fontSize="9.5" fontWeight="700" letterSpacing="0.06em" fill={MUTED}>
          SYNTH 1 · {s1Tag}
        </text>
        <DinPort cx={76} cy={78} r={isDetail ? 22 : 18} active={!showSynth2} label="IN" />
        <DinPort cx={166} cy={78} r={isDetail ? 22 : 18} active={!showSynth2} label="OUT" />
      </g>

      {/* Synth 2 Rear Panel (right -> Port 2) */}
      <g transform="translate(338, 56)" opacity={showSynth2 ? 1 : 0.45}>
        <rect x="0" y="0" width="256" height="122" rx="6" fill={RAISE} stroke={showSynth2 ? INK : HAIR} strokeWidth="2" />
        <text x="14" y="22" fontFamily="ui-monospace, monospace" fontSize="9.5" fontWeight="700" letterSpacing="0.06em" fill={MUTED}>
          SYNTH 2 · {s2Tag}
        </text>
        <DinPort cx={90} cy={78} r={isDetail ? 22 : 18} active={showSynth2} label="IN" />
        <DinPort cx={180} cy={78} r={isDetail ? 22 : 18} active={showSynth2} label="OUT" />
      </g>

      {/* 2-Port MIDI Interface below */}
      <g transform="translate(96, 286)">
        <rect x="0" y="0" width="448" height="86" rx="5" fill={RAISE} stroke={INK} strokeWidth="2" />
        <DinPort cx={58} cy={46} r={14} active={!showSynth2} />
        <DinPort cx={142} cy={46} r={14} active={!showSynth2} />
        <line x1="224" y1="16" x2="224" y2="70" stroke={HAIR} strokeWidth="1" strokeDasharray="3 3" />
        <DinPort cx={306} cy={46} r={14} active={showSynth2} />
        <DinPort cx={390} cy={46} r={14} active={showSynth2} />
        <text x="100" y="20" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="9" fontWeight="700" fill={!showSynth2 ? ACCENT : INK}>PORT 1 (OUT / IN)</text>
        <text x="348" y="20" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="9" fontWeight="700" fill={showSynth2 ? ACCENT : MUTED}>PORT 2 (OUT / IN)</text>
      </g>

      {/* Port 1 -> Synth 1 */}
      <path d="M 154 316 C 154 252, 122 232, 122 156" fill="none" stroke={showSynth2 ? INK : ACCENT} strokeWidth="3" />
      <path d="M 238 316 C 238 252, 212 232, 212 156" fill="none" stroke={showSynth2 ? INK : ACCENT} strokeWidth="3" />

      {/* Port 2 -> Synth 2 */}
      <path
        d="M 402 316 C 402 252, 428 232, 428 156"
        fill="none"
        stroke={showSynth2 ? ACCENT : HAIR}
        strokeWidth={showSynth2 ? 3.2 : 2}
        strokeDasharray={showSynth2 ? undefined : '4 4'}
        opacity={showSynth2 ? 1 : 0.4}
      />
      <path
        d="M 486 316 C 486 252, 518 232, 518 156"
        fill="none"
        stroke={showSynth2 ? ACCENT : HAIR}
        strokeWidth={showSynth2 ? 3.2 : 2}
        strokeDasharray={showSynth2 ? undefined : '4 4'}
        opacity={showSynth2 ? 1 : 0.4}
      />

      <rect x="252" y="220" width="136" height="22" rx="3" fill={isDetail ? INK : ACCENT} />
      <text x="320" y="235" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="9.5" fontWeight="700" letterSpacing="0.04em" fill="#FFFFFF">
        {isDetail ? 'DUAL 2-WAY PINOUT' : showSynth2 ? 'P1 + P2 ACTIVE' : 'PORT 1 → SYNTH 1'}
      </text>
    </svg>
  );
}

function DualIpadDiagram({ subsectionId }) {
  const isAutoFollow = subsectionId === 'auto-follow';
  return (
    <svg viewBox="0 0 640 420" className="w-full h-full" role="img" aria-label="Wirelessly connect an iPad over local Wi-Fi with zero cables to control both synths">
      {/* Synth 1 + Synth 2 (left) */}
      <g transform="translate(52, 74)">
        <rect x="0" y="0" width="160" height="86" rx="5" fill={RAISE} stroke={isAutoFollow ? ACCENT : INK} strokeWidth="2" />
        <rect x="14" y="14" width="76" height="22" rx="2" fill={OLED} />
        <circle cx="124" cy="36" r="12" fill={CANVAS} stroke={isAutoFollow ? ACCENT : INK} strokeWidth="2" />
        <text x="80" y="70" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="9.5" fontWeight="700" fill={INK}>SYNTH 1</text>
      </g>
      <g transform="translate(52, 238)">
        <rect x="0" y="0" width="160" height="86" rx="5" fill={RAISE} stroke={isAutoFollow ? ACCENT : INK} strokeWidth="2" />
        <rect x="14" y="14" width="76" height="22" rx="2" fill={OLED} />
        <circle cx="124" cy="36" r="12" fill={CANVAS} stroke={isAutoFollow ? ACCENT : INK} strokeWidth="2" />
        <text x="80" y="70" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="9.5" fontWeight="700" fill={INK}>SYNTH 2</text>
      </g>

      {/* Hub Computer (center) */}
      <g transform="translate(268, 150)">
        <rect x="0" y="0" width="122" height="96" rx="5" fill={RAISE} stroke={INK} strokeWidth="2" />
        <rect x="12" y="12" width="98" height="58" rx="2" fill={OLED} />
        <text x="61" y="46" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="9" fill={OLED_INK}>HUB</text>
        <text x="61" y="114" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="9.5" fontWeight="700" fill={INK}>PATCHSCREEN</text>
      </g>

      {/* Wired 2-way MIDI links into Hub */}
      <path d="M 212 117 L 268 182" stroke={INK} strokeWidth="2.4" />
      <path d="M 212 281 L 268 214" stroke={INK} strokeWidth="2.4" />

      {/* Cable-free iPad (right — open air on ALL 4 edges!) */}
      <WirelessTabletGlyph x={472} y={160} w={118} h={82} active />
      <WifiArcs x1={394} y1={198} x2={466} y2={198} />

      {isAutoFollow && (
        <g>
          <rect x="466" y="118" width="130" height="22" rx="3" fill={ACCENT} />
          <text x="531" y="133" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="9" fontWeight="700" fill="#FFFFFF">AUTO-FOLLOW LIVE</text>
        </g>
      )}
    </svg>
  );
}

function DualOverheadDiagram({ scenarioId, variationId, synthFormFactor, synth2FormFactor }) {
  const isWorkstation = scenarioId === 'dual-workstation';
  const isCompactHost = variationId === 'compact-hub-ipad' || variationId === 'daw-compact-ipad';
  const s1Tag = getSynthTag(synthFormFactor);
  const s2Tag = getSynthTag(synth2FormFactor);

  return (
    <svg
      viewBox="0 0 640 420"
      className="w-full h-full"
      role="img"
      aria-label={`Overhead dual-synth diagram for ${isWorkstation ? 'DAW plus two synths and iPad' : 'two synths and iPad'}`}
    >
      <DraftingGrid visible />

      {/* Synth 1 (top-left) */}
      <g transform="translate(46, 56)">
        <rect x="0" y="0" width="150" height="82" rx="5" fill={RAISE} stroke={INK} strokeWidth="2" />
        <rect x="12" y="12" width="68" height="20" rx="2" fill={OLED} />
        <text x="75" y="-8" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="9.5" fontWeight="700" fill={INK}>SYNTH 1 · {s1Tag}</text>
      </g>

      {/* Synth 2 (top-center) */}
      <g transform="translate(228, 56)">
        <rect x="0" y="0" width="150" height="82" rx="5" fill={RAISE} stroke={INK} strokeWidth="2" />
        <rect x="12" y="12" width="68" height="20" rx="2" fill={OLED} />
        <text x="75" y="-8" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="9.5" fontWeight="700" fill={INK}>SYNTH 2 · {s2Tag}</text>
      </g>

      {/* 2-Port MIDI Interface */}
      <g transform="translate(174, 178)">
        <rect x="0" y="0" width="128" height="52" rx="4" fill={RAISE} stroke={INK} strokeWidth="1.8" />
        <circle cx="18" cy="20" r="3" fill={ACCENT} />
        <circle cx="18" cy="32" r="3" fill={INK} />
        <text x="72" y="30" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="9" fontWeight="700" fill={INK}>2-PORT MIDI</text>
      </g>

      {/* Wired 2-way DIN loops */}
      <path d="M 121 138 L 204 178" stroke={INK} strokeWidth="2.2" />
      <path d="M 303 138 L 268 178" stroke={ACCENT} strokeWidth="2.2" />

      {/* Hub Computer or Spare Mac / Pi */}
      {isCompactHost ? (
        <g transform="translate(350, 166)">
          <rect x="0" y="0" width="90" height="72" rx="9" fill={RAISE} stroke={INK} strokeWidth="2" />
          <circle cx="45" cy="36" r="8" fill={CANVAS} stroke={INK} strokeWidth="1.4" />
          <text x="45" y="90" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="9" fontWeight="700" fill={INK}>SPARE MAC / PI</text>
        </g>
      ) : (
        <g transform="translate(342, 162)">
          <rect x="0" y="0" width="114" height="80" rx="5" fill={RAISE} stroke={INK} strokeWidth="2" />
          <rect x="10" y="10" width="94" height="48" rx="2" fill={OLED} />
          <text x="57" y="96" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="9" fontWeight="700" fill={INK}>HUB COMPUTER</text>
        </g>
      )}
      <line x1="302" y1="204" x2={isCompactHost ? 350 : 342} y2="204" stroke={INK} strokeWidth="2.4" />

      {/* Audio I/F (bottom-left) */}
      <g transform="translate(46, 290)">
        <rect x="0" y="0" width="166" height="68" rx="5" fill={RAISE} stroke={HAIR} strokeWidth="1.8" />
        <circle cx="46" cy="34" r="15" fill={CANVAS} stroke={HAIR} strokeWidth="1.5" />
        <circle cx="120" cy="34" r="15" fill={CANVAS} stroke={HAIR} strokeWidth="1.5" />
        <text x="83" y="86" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="9" fontWeight="700" fill={MUTED}>
          {isWorkstation ? 'AUDIO INTERFACE' : 'SPEAKERS / MIXER'}
        </text>
      </g>
      <path d="M 88 138 L 88 290" stroke={HAIR} strokeWidth="1.8" strokeDasharray="4 4" />
      <path d="M 244 138 L 154 290" stroke={HAIR} strokeWidth="1.8" strokeDasharray="4 4" />

      {/* Optional DAW block */}
      {isWorkstation && (
        <g>
          <g transform="translate(260, 286)">
            <rect x="0" y="0" width="144" height="72" rx="5" fill={RAISE} stroke={INK} strokeWidth="2" />
            <rect x="12" y="14" width="120" height="9" rx="2" fill={CANVAS} stroke={HAIR} strokeWidth="1" />
            <rect x="12" y="30" width="84" height="9" rx="2" fill={ACCENT} opacity="0.85" />
            <rect x="28" y="46" width="104" height="9" rx="2" fill={CANVAS} stroke={HAIR} strokeWidth="1" />
            <text x="72" y="88" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="9" fontWeight="700" fill={INK}>DAW + NOTES</text>
          </g>
          <line x1="212" y1="324" x2="260" y2="324" stroke={HAIR} strokeWidth="2" strokeDasharray="4 4" />
          <line x1="388" y1="242" x2="360" y2="286" stroke={ACCENT} strokeWidth="2" strokeDasharray="4 4" />
        </g>
      )}

      {/* Wireless iPad (100% cable-free, open air on all 4 sides) */}
      <WirelessTabletGlyph x={488} y={264} w={106} h={74} active />
      <WifiArcs x1={isCompactHost ? 442 : 458} y1={212} x2={528} y2={258} />
    </svg>
  );
}

/**
 * Crisp 2-color World B IKEA inline SVG technical diagrams.
 * Used for SSR prerendering, prefers-reduced-motion users, and no-WebGL fallback.
 */
export function SetupStaticFallback({
  guideId = 'single-synth',
  sectionId = 'parts',
  subsectionId,
  scenarioId = 'simple',
  variationId = 'single-computer',
  detailActive = false,
  synthFormFactor = 'groovebox',
  synth2FormFactor = 'rack',
  className = '',
}) {
  let diagram;
  if (guideId === 'dual-synth-ipad') {
    if (sectionId === 'parts') {
      diagram = (
        <DualPartsDiagram
          subsectionId={subsectionId}
          synthFormFactor={synthFormFactor}
          synth2FormFactor={synth2FormFactor}
        />
      );
    } else if (sectionId === 'usb') {
      diagram = <DualUsbDiagram />;
    } else if (sectionId === 'midi') {
      diagram = (
        <DualMidiDiagram
          subsectionId={subsectionId}
          detailActive={detailActive}
          synthFormFactor={synthFormFactor}
          synth2FormFactor={synth2FormFactor}
        />
      );
    } else if (sectionId === 'ipad') {
      diagram = <DualIpadDiagram subsectionId={subsectionId} />;
    } else if (sectionId === 'overhead') {
      diagram = (
        <DualOverheadDiagram
          scenarioId={scenarioId}
          variationId={variationId}
          synthFormFactor={synthFormFactor}
          synth2FormFactor={synth2FormFactor}
        />
      );
    } else {
      diagram = (
        <DualPartsDiagram
          subsectionId="inventory"
          synthFormFactor={synthFormFactor}
          synth2FormFactor={synth2FormFactor}
        />
      );
    }
  } else if (sectionId === 'parts') {
    diagram = <PartsDiagram subsectionId={subsectionId} synthFormFactor={synthFormFactor} />;
  } else if (sectionId === 'usb') {
    diagram = <UsbDiagram />;
  } else if (sectionId === 'midi') {
    diagram = <MidiDiagram subsectionId={subsectionId} detailActive={detailActive} synthFormFactor={synthFormFactor} />;
  } else if (sectionId === 'live') {
    diagram = <LiveDiagram subsectionId={subsectionId} synthFormFactor={synthFormFactor} />;
  } else if (sectionId === 'overhead') {
    diagram = <OverheadDiagram scenarioId={scenarioId} variationId={variationId} synthFormFactor={synthFormFactor} />;
  } else {
    diagram = <PartsDiagram subsectionId="inventory" synthFormFactor={synthFormFactor} />;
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
        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[3px] border border-hairline-strong/80 bg-canvas/90 font-mono text-[10px] tracking-[0.08em] uppercase text-ink-secondary">
          <span className="w-1.5 h-1.5 rounded-full bg-hairline-strong" aria-hidden="true" />
          {detailActive ? 'Detail View' : '2D Diagram'}
        </span>
      </div>

      <div className="w-full h-full max-w-[680px] max-h-[460px] flex items-center justify-center">
        {diagram}
      </div>
    </div>
  );
}
