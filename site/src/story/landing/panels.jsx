// JSX values, not components: data only for fast refresh.
import { GITHUB_URL, REQUEST_URL, SETUP_URL } from '../../components/links';
import { ClosingBlock } from './ClosingBlock';
import { COPY } from './copy';
import { StopStill } from './StopStill';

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
        <a href={SETUP_URL} className="btn-secondary h-11 px-6 text-sm">How it connects</a>
        <a href={REQUEST_URL} className="btn-secondary h-11 px-6 text-sm">Request a Synth</a>
      </div>
      <p className="text-xs text-ink-secondary max-w-[50ch] text-pretty m-0">{COPY.hero.note}</p>
    </div>

    <div className="w-full aspect-[4/3]">
      <StopStill stopId="hero" />
    </div>
  </div>
);

/** One static end-state picture per middle stop; the hero and the close are the head and tail. */
export const PANELS = ['sync', 'edit', 'second', 'recall'].map((id) => ({
  id,
  ...COPY[id],
  render: () => <StopStill stopId={id} />,
}));

export const stackedTail = () => <ClosingBlock className="stacked-panel pt-6" />;
