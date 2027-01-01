import { LABELS, getDetailAriaClause, getSectionById, normalizeDetailLevel } from './sections';
import { FIT_FRAMES } from './fitFrames';

const INK = '#1E2228';
const HAIR = '#737B87';
const RAISE = '#C6CCD4';
const CANVAS = '#D2D7DE';
const ACCENT = '#D94E28';
const CYAN = '#1496B8';
const OLED_CYAN = '#29B6D8';
const OLED = '#0C0F13';
const OLED_INK = '#EEF2F6';
const MONO = 'ui-monospace, monospace';

function Label({ x, y, color = INK, anchor = 'middle', size = 9, children }) {
  return (
    <text
      x={x}
      y={y}
      textAnchor={anchor}
      fontFamily={MONO}
      fontSize={size}
      fontWeight="700"
      letterSpacing="0.04em"
      fill={color}
    >
      {children}
    </text>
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

/** The synth's own built-in display: a backlit strip with two rows of character blocks. */
function CharLcd({ x, y, w, h, color }) {
  const cols = 10;
  const pitch = (w - 6) / cols;
  const name = [1, 1, 1, 1, 1, 0, 1, 1, 1, 0];
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} rx="2" fill={color} stroke={INK} strokeWidth="1" />
      {Array.from({ length: cols }).map((_, i) =>
        name[i] ? (
          <rect key={`n-${i}`} x={x + 3 + pitch * i} y={y + 3} width={pitch * 0.72} height={h * 0.3} fill={OLED} />
        ) : null,
      )}
      {Array.from({ length: 6 }).map((_, i) => (
        <rect key={`v-${i}`} x={x + 3 + pitch * i} y={y + h * 0.56} width={pitch * 0.72} height={h * 0.3} fill={OLED} />
      ))}
    </g>
  );
}

function SynthBox({ x, y, w, h, formFactor, color }) {
  return (
    <g transform={`translate(${x}, ${y})`}>
      {formFactor === 'rack' && (
        <>
          <rect x="-8" y="6" width="8" height={h - 12} rx="1.5" fill={RAISE} stroke={INK} strokeWidth="1.4" />
          <rect x={w} y="6" width="8" height={h - 12} rx="1.5" fill={RAISE} stroke={INK} strokeWidth="1.4" />
        </>
      )}
      <rect x="0" y="0" width={w} height={h} rx="5" fill={RAISE} stroke={INK} strokeWidth="1.9" />
      <CharLcd x={12} y={9} w={Math.min(72, w * 0.42)} h={20} color={color} />
      <circle cx={w - 22} cy="19" r="7.5" fill={CANVAS} stroke={INK} strokeWidth="1.5" />
      <line x1={w - 22} y1="19" x2={w - 17} y2="14" stroke={color} strokeWidth="1.6" strokeLinecap="round" />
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

function KnobRow({ x, y, w, count, color }) {
  return (
    <g>
      {Array.from({ length: count }).map((_, i) => (
        <circle
          key={i}
          cx={x + (w * (i + 0.5)) / count}
          cy={y}
          r="3.4"
          fill="none"
          stroke={i === 0 ? color : OLED_INK}
          strokeWidth="1.3"
        />
      ))}
    </g>
  );
}

/** The keyboard synth's screen: header in its pair colour, filter curve, six knobs. */
function LaptopScreen({ x, y, w = 160, h = 92 }) {
  const sw = w - 32;
  const sh = h - 30;
  return (
    <g transform={`translate(${x}, ${y})`}>
      <rect x="8" y="0" width={w - 16} height={h - 14} rx="5" fill={RAISE} stroke={INK} strokeWidth="1.9" />
      <rect x="16" y="8" width={sw} height={sh} rx="2" fill={OLED} stroke={INK} strokeWidth="1" />
      <rect x="16" y="8" width={sw} height="6" fill={ACCENT} />
      <path
        d={`M 24 ${8 + sh * 0.62} L ${16 + sw * 0.42} ${8 + sh * 0.62} Q ${16 + sw * 0.56} ${8 + sh * 0.18}, ${16 + sw * 0.66} ${8 + sh * 0.5} L ${w - 24} ${8 + sh * 0.7}`}
        fill="none"
        stroke={ACCENT}
        strokeWidth="2"
      />
      <KnobRow x={22} y={8 + sh - 8} w={sw - 12} count={6} color={ACCENT} />
      <path
        data-part="laptop-base"
        d={`M 0 ${h - 14} L ${w} ${h - 14} L ${w - 10} ${h} L 10 ${h} Z`}
        fill={RAISE}
        stroke={INK}
        strokeWidth="1.8"
      />
    </g>
  );
}

/** The rack synth's screen. HARD RULE: nothing ever touches the tablet on any edge. */
function WirelessTablet({ x, y, w = 136, h = 84 }) {
  const sw = w - 14;
  const sh = h - 14;
  return (
    <g data-part="tablet" transform={`translate(${x}, ${y})`}>
      <rect x="0" y="0" width={w} height={h} rx="7" fill={RAISE} stroke={INK} strokeWidth="1.9" />
      <rect x="7" y="7" width={sw} height={sh} rx="3" fill={OLED} stroke={INK} strokeWidth="1" />
      <rect x="7" y="7" width={sw} height="6" fill={OLED_CYAN} />
      <path
        d={`M 16 ${7 + sh * 0.68} L ${7 + sw * 0.2} ${7 + sh * 0.26} L ${7 + sw * 0.38} ${7 + sh * 0.46} L ${7 + sw * 0.7} ${7 + sh * 0.46} L ${w - 16} ${7 + sh * 0.68}`}
        fill="none"
        stroke={OLED_CYAN}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <KnobRow x={14} y={7 + sh - 8} w={sw - 14} count={4} color={OLED_CYAN} />
    </g>
  );
}

function WifiLink({ x1, y1, x2, y2 }) {
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  return (
    <g data-part="wifi">
      <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={CYAN} strokeWidth="1.6" strokeDasharray="5 4" />
      {[10, 18, 26].map((r) => (
        <path
          key={r}
          d={`M ${mx - r * 0.45} ${my - r * 0.45} A ${r * 0.64} ${r * 0.64} 0 0 1 ${mx + r * 0.45} ${my - r * 0.45}`}
          fill="none"
          stroke={CYAN}
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      ))}
    </g>
  );
}

function InterfaceBox({ x, y, w, h }) {
  return (
    <g data-part="interface">
      <rect x={x} y={y} width={w} height={h} rx="4" fill={RAISE} stroke={INK} strokeWidth="1.8" />
      <text x={x + w / 2} y={y + h / 2 + 3} textAnchor="middle" fontFamily={MONO} fontSize="9" fontWeight="700" fill={INK}>
        MIDI
      </text>
      <Label x={x + w / 2} y={y - 8} color={HAIR}>
        {LABELS.iface}
      </Label>
    </g>
  );
}

/** Ghost: speakers, with audio going straight from the synth. */
function Speakers({ x, y, fromX, fromY }) {
  return (
    <g data-part="speakers" opacity="0.5">
      <path d={`M ${fromX} ${fromY} L ${x + 70} ${y + 8}`} stroke={HAIR} strokeWidth="1.5" strokeDasharray="4 4" />
      <rect x={x} y={y} width="96" height="56" rx="4" fill={RAISE} stroke={INK} strokeWidth="1.5" />
      <circle cx={x + 28} cy={y + 28} r="12" fill={CANVAS} stroke={INK} strokeWidth="1.3" />
      <circle cx={x + 68} cy={y + 28} r="12" fill={CANVAS} stroke={INK} strokeWidth="1.3" />
      <Label x={x + 48} y={y + 70} color={INK}>
        {LABELS.audio}
      </Label>
    </g>
  );
}

/**
 * Ghost: one fixed controller keyboard in front of the rack synth. Unlabelled.
 * Like the synths it plays through, it plugs into the computer: its cable runs up between the
 * MIDI interface and the rack synth and into the side of the laptop's base at (plugX, plugY).
 */
function ControllerKeys({ x, y, w, h, plugX, plugY }) {
  const riseX = x - 16;
  return (
    <g data-part="controller" opacity="0.5">
      <path
        d={`M ${x} ${y + h / 2} L ${riseX} ${y + h / 2} L ${riseX} ${plugY} L ${plugX} ${plugY}`}
        fill="none"
        stroke={HAIR}
        strokeWidth="1.5"
      />
      <rect x={x} y={y} width={w} height={h} rx="4" fill={RAISE} stroke={INK} strokeWidth="1.8" />
      <rect x={x + 9} y={y + 7} width={w - 18} height="8" rx="1.5" fill={CANVAS} stroke={HAIR} strokeWidth="1" />
      <SynthKeysStrip x={x + 9} y={y + 20} w={w - 18} h={h - 26} keysCount={14} />
    </g>
  );
}

/** Ghost: the DAW. Not wired to anything unless the wiring is being shown. */
function Daw({ linked, labelSize }) {
  return (
    <g>
      <g opacity="0.5">
        <rect x="24" y="72" width="98" height="62" rx="4" fill={RAISE} stroke={INK} strokeWidth="1.6" />
        <rect x="34" y="84" width="78" height="7" rx="1.5" fill={CANVAS} stroke={HAIR} strokeWidth="1" />
        <rect x="34" y="98" width="54" height="7" rx="1.5" fill={HAIR} />
        <rect x="46" y="112" width="66" height="7" rx="1.5" fill={CANVAS} stroke={HAIR} strokeWidth="1" />
        <Label x={73} y={150} color={INK} size={labelSize}>
          {LABELS.daw}
        </Label>
      </g>
      {linked && (
        <line
          data-part="daw-link"
          x1="122"
          y1="104"
          x2="152"
          y2="104"
          stroke={HAIR}
          strokeWidth="1.8"
          strokeDasharray="5 4"
          opacity="0.5"
        />
      )}
    </g>
  );
}

function OneSynth({ wiring, studio, labelSize }) {
  return (
    <g>
      {studio && <Speakers x={40} y={300} fromX={194} fromY={290} />}

      <LaptopScreen x={200} y={66} w={184} h={104} />
      <Label x={292} y={50} color={ACCENT} size={labelSize}>
        {LABELS.screenA}
      </Label>

      {!wiring && <path data-part="direct-cable" d="M 292 226 L 292 170" stroke={INK} strokeWidth="2" />}
      {wiring && (
        <>
          <InterfaceBox x={446} y={166} w={112} h={54} />
          <path d="M 376 126 L 446 192" stroke={INK} strokeWidth="2" />
          <path d="M 390 258 C 446 258, 496 258, 496 220" fill="none" stroke={INK} strokeWidth="2" />
        </>
      )}

      <SynthBox x={194} y={226} w={196} h={84} formFactor="keyboard" color={ACCENT} />
      <line x1="186" y1="245" x2="204" y2="245" stroke={HAIR} strokeWidth="1" />
      <Label x={182} y={248} color={INK} anchor="end" size={labelSize}>
        {LABELS.lcd}
      </Label>
    </g>
  );
}

/** Shared by `two-synths` and `with-daw`: the two pairs sit in the same place in both. */
function TwoSynths({ withDaw, wiring, studio, wifi, labelSize, dawLabelSize }) {
  return (
    <g transform={withDaw ? undefined : 'translate(-40 0)'}>
      {withDaw && <Daw linked={wiring} labelSize={dawLabelSize} />}
      {/* Without the DAW the group is shifted left, so the speakers move right to stay on the sheet. */}
      {studio && <Speakers x={withDaw ? 40 : 80} y={312} fromX={150} fromY={282} />}

      <LaptopScreen x={148} y={54} w={156} h={94} />
      <Label x={226} y={40} color={ACCENT} size={labelSize}>
        {LABELS.screenA}
      </Label>
      <WirelessTablet x={442} y={44} w={152} h={86} />
      <Label x={518} y={32} color={CYAN} size={labelSize}>
        {LABELS.screenB}
      </Label>

      {(wiring || wifi) && <WifiLink x1={308} y1={98} x2={424} y2={90} />}
      {!wiring && (
        <g data-part="direct-cable">
          <path d="M 200 206 L 200 148" stroke={INK} strokeWidth="2" />
          <path d="M 440 206 L 440 180 L 280 180 L 280 148" fill="none" stroke={INK} strokeWidth="2" />
        </g>
      )}
      {wiring && (
        <>
          <InterfaceBox x={296} y={174} w={96} h={44} />
          <path d="M 296 188 L 280 188 L 280 148" fill="none" stroke={INK} strokeWidth="2" />
          <path d="M 268 238 L 296 202" stroke={INK} strokeWidth="2" />
          <path d="M 416 238 L 392 202" stroke={INK} strokeWidth="2" />
        </>
      )}

      <SynthBox x={96} y={206} w={172} h={76} formFactor="keyboard" color={ACCENT} />
      <SynthBox x={416} y={206} w={172} h={74} formFactor="rack" color={CYAN} />

      {/* (299, 141) is half-way down the right edge of the laptop's base. */}
      {studio && <ControllerKeys x={416} y={306} w={172} h={62} plugX={299} plugY={141} />}
    </g>
  );
}

/**
 * Inline SVG version of the scenario × detail grid. Used for SSR prerendering,
 * prefers-reduced-motion, and when WebGL is unavailable.
 *  - `bare`: no sheet colour, padding or corner ticks (the landing page lays it on its own stage).
 *  - `wifi`: draw the Wi-Fi link even at the `idea` level, where `/setup/` leaves it out.
 *  - `fit`: crop to the drawing's own bounds (see fitFrames.js). `idea` level only; the other levels draw
 *    past those bounds and keep the full sheet.
 */
export function SceneStaticFallback({
  sectionId = 'one-synth',
  detailLevel = 'idea',
  bare = false,
  wifi = false,
  fit = false,
  className = '',
}) {
  const level = normalizeDetailLevel(detailLevel);
  // An unknown scenario is drawn, and described, as the first one.
  const section = getSectionById(sectionId);
  const scenario = section.id;
  const wiring = level !== 'idea';
  const studio = level === 'studio';
  const frame = fit && level === 'idea' ? FIT_FRAMES[scenario] : null;

  return (
    <div
      className={`relative w-full h-full flex items-center justify-center overflow-hidden ${bare ? '' : 'bg-canvas p-4 sm:p-6'} ${className}`}
    >
      {!bare && (
        <div aria-hidden="true" className="pointer-events-none absolute inset-3">
          <span className="absolute top-0 left-0 w-3 h-3 border-t border-l border-hairline-strong/60" />
          <span className="absolute top-0 right-0 w-3 h-3 border-t border-r border-hairline-strong/60" />
          <span className="absolute bottom-0 left-0 w-3 h-3 border-b border-l border-hairline-strong/60" />
          <span className="absolute bottom-0 right-0 w-3 h-3 border-b border-r border-hairline-strong/60" />
        </div>
      )}

      <div className="w-full h-full max-w-[680px] max-h-[460px] flex items-center justify-center">
        <svg
          viewBox={frame ? frame.viewBox : '0 0 640 420'}
          className="w-full h-full"
          role="img"
          aria-label={`${section.ariaLabel}, ${getDetailAriaClause(level)}`}
          data-cell={`${scenario}:${level}`}
        >
          {scenario === 'one-synth' ? (
            <OneSynth wiring={wiring} studio={studio} labelSize={frame?.label} />
          ) : (
            <TwoSynths
              withDaw={scenario === 'with-daw'}
              wiring={wiring}
              studio={studio}
              wifi={wifi}
              labelSize={frame?.label}
              dawLabelSize={frame?.dawLabel}
            />
          )}
        </svg>
      </div>
    </div>
  );
}
