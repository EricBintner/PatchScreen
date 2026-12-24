import { GITHUB_URL, REQUEST_URL, SETUP_URL } from '../../components/links';
import { COPY } from './copy';

/**
 * Stop 0 (hero) copy frame — asymmetric split layout on desktop (left column paired with
 * the photographic heroPhoto actor on the right), stacked above the photo on portrait/phone.
 */
export function HeroColumn({ stop }) {
  const c = COPY.hero;
  return (
    <div className="hero-frame absolute">
      <div
        data-copy={stop.id}
        className="story-copy flex flex-col gap-4 sm:gap-5 items-start text-left w-full"
        aria-hidden="false"
      >
        {c.eyebrow ? <p className="eyebrow m-0">{c.eyebrow}</p> : null}
        <h1 className="hero-headline font-semibold tracking-display text-ink text-balance m-0">
          {c.title}
        </h1>
        <p className="text-base sm:text-lg lg:text-xl text-ink-secondary max-w-[44ch] text-pretty m-0">
          {c.body}
        </p>
        <div className="flex flex-wrap items-center justify-start gap-3 mt-1">
          <a href={GITHUB_URL} className="btn-primary h-11 px-6 text-sm sm:text-base">
            View on GitHub
          </a>
          <a href={SETUP_URL} className="btn-secondary h-11 px-6 text-sm sm:text-base">
            Set Up Guide
          </a>
          <a href={REQUEST_URL} className="btn-secondary h-11 px-6 text-sm sm:text-base">
            Request a Synth
          </a>
        </div>
        <p className="text-xs sm:text-[13px] text-ink-secondary max-w-[48ch] text-pretty m-0">
          {c.note}
        </p>
      </div>
    </div>
  );
}
