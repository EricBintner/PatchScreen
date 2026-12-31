import { DOWNLOAD_URL, SETUP_URL, SYNTHS_URL } from '../../components/links';
import { COPY } from './copy';

/**
 * Stop 0 (hero) copy frame. It sits in the landing's copy column (`.landing-copy`, index.css):
 * left of the scene on landscape stages, above it on portrait ones.
 */
export function HeroColumn({ stop }) {
  const c = COPY.hero;
  return (
    <div className="landing-copy absolute">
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
          <a href={DOWNLOAD_URL} className="btn-primary h-11 px-6 text-sm sm:text-base">
            Download
          </a>
          <a href={SETUP_URL} className="btn-secondary h-11 px-6 text-sm sm:text-base">
            How it connects
          </a>
          <a href={SYNTHS_URL} className="btn-secondary h-11 px-6 text-sm sm:text-base">
            Synth List
          </a>
        </div>
        <p className="text-xs sm:text-[13px] text-ink-secondary max-w-[48ch] text-pretty m-0">
          {c.note}
        </p>
      </div>
    </div>
  );
}
