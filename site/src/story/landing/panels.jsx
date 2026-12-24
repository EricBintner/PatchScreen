// JSX values, not components: data only for fast refresh.
import { GITHUB_URL, REQUEST_URL } from '../../components/links';
import { SynthPlaceholder, TabletPlaceholder, DawPlaceholder } from './mockups';
import { ClosingBlock } from './ClosingBlock';
import { COPY } from './copy';

export const stackedHead = () => (
  <div className="grid grid-cols-1 lg:grid-cols-2 lg:items-center gap-10 lg:gap-12 pt-4">
    <div className="flex flex-col items-start text-left gap-4 sm:gap-5">
      {COPY.hero.eyebrow ? <p className="eyebrow m-0">{COPY.hero.eyebrow}</p> : null}
      <h1 className="hero-headline font-semibold tracking-display text-ink text-balance m-0">
        {COPY.hero.title}
      </h1>
      <p className="text-base sm:text-lg text-ink-secondary max-w-[46ch] text-pretty m-0">
        {COPY.hero.body}
      </p>
      <div className="flex flex-wrap items-center justify-start gap-3 mt-1">
        <a href={GITHUB_URL} className="btn-primary h-11 px-6 text-sm">View on GitHub</a>
        <a href={REQUEST_URL} className="btn-secondary h-11 px-6 text-sm">Request a Synth</a>
      </div>
      <p className="text-xs text-ink-secondary max-w-[50ch] text-pretty m-0">{COPY.hero.note}</p>
    </div>

    <div className="hero-photo-frame w-full rounded-[10px] overflow-hidden aspect-[748/584]">
      <img
        src="/hero-setup.jpg"
        alt="Brushed-aluminum hardware synthesizer with two MIDI cables attached to its rear panel beside a wireless silver tablet displaying a dark filter curve and rotary dials."
        width={748}
        height={584}
        loading="eager"
        decoding="async"
        fetchPriority="high"
        className="w-full h-full object-cover block"
      />
    </div>
  </div>
);

export const PANELS = [
  {
    id: 'screen',
    ...COPY.screen,
    render: () => (
      <div className="w-full h-full flex flex-col items-center justify-center gap-6 p-4">
        <div className="w-[72%] aspect-[760/520]"><TabletPlaceholder screen="live" /></div>
        <div className="w-[62%] aspect-[600/308]"><SynthPlaceholder /></div>
      </div>
    ),
  },
  {
    id: 'edit',
    ...COPY.edit,
    render: () => (
      <div className="w-[92%] aspect-[760/520]"><TabletPlaceholder screen="edit" /></div>
    ),
  },
  {
    id: 'recall',
    ...COPY.recall,
    render: () => (
      <div className="w-full flex items-center justify-center gap-4 px-2">
        <div className="w-[32%] aspect-[320/380]"><DawPlaceholder /></div>
        <div className="w-[64%] aspect-[760/520]"><TabletPlaceholder screen="recall" /></div>
      </div>
    ),
  },
];

export const stackedTail = () => <ClosingBlock className="stacked-panel pt-6" />;
