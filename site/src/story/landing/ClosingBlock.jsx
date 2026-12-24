import { GITHUB_URL, REQUEST_URL, SETUP_URL } from '../../components/links';
import { COPY } from './copy';

export function ClosingBlock({ className = '' }) {
  const c = COPY.close;
  return (
    <div className={`text-center flex flex-col items-center ${className}`}>
      {c.eyebrow ? <p className="eyebrow mb-3">{c.eyebrow}</p> : null}
      <h2 className="closing-headline font-semibold text-ink tracking-display leading-[1.08] mb-4 text-balance">
        {c.title}
      </h2>
      <p className="text-base sm:text-lg text-ink-secondary max-w-[44ch] mb-3 text-pretty">
        {c.body}
      </p>
      <p className="text-xs font-mono text-ink-secondary max-w-[48ch] mb-6 text-pretty">{c.meta}</p>
      <div className="flex flex-wrap items-center justify-center gap-3">
        <a href={GITHUB_URL} className="btn-primary h-11 px-6 text-sm">
          View on GitHub
        </a>
        <a href={SETUP_URL} className="btn-secondary h-11 px-6 text-sm">
          Set Up Guide
        </a>
        <a href={REQUEST_URL} className="btn-secondary h-11 px-6 text-sm">
          Request a Synth
        </a>
      </div>
    </div>
  );
}
