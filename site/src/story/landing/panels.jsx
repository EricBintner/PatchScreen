// JSX values, not components: data only for fast refresh.
import { DOWNLOAD_URL, SETUP_URL, SYNTHS_URL } from '../../components/links';
import { ClosingBlock } from './ClosingBlock';
import { CtaRow } from '../../components/CtaRow';
import { COPY } from './copy';
import { StopStill } from './StopStill';
import { stillAspect } from './landingPose';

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
      <CtaRow className="mt-1">
        <a href={DOWNLOAD_URL} className="btn-primary">Download</a>
        <a href={SETUP_URL} className="btn-secondary">How it connects</a>
        <a href={SYNTHS_URL} className="btn-secondary">Synth List</a>
      </CtaRow>
      <p className="text-xs text-ink-secondary max-w-[50ch] text-pretty m-0">{COPY.hero.note}</p>
    </div>

    {/* A phone's box hugs the drawing; wider, the shared 4:3 box. Never taller than the screen. */}
    <div
      className="w-full aspect-[var(--still-aspect)] sm:aspect-[4/3] max-h-[calc(100svh-var(--header-h)-2rem)]"
      style={{ '--still-aspect': stillAspect('hero') }}
    >
      <StopStill stopId="hero" fit />
    </div>
  </div>
);

/** One static end-state picture per middle stop; the hero and the close are the head and tail. */
export const PANELS = ['sync', 'edit', 'second', 'recall'].map((id) => ({
  id,
  ...COPY[id],
  aspect: stillAspect(id),
  render: () => <StopStill stopId={id} fit />,
}));

export const stackedTail = () => <ClosingBlock className="stacked-panel pt-6" />;
