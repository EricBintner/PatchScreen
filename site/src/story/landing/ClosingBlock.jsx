import { GITHUB_URL, REQUEST_URL, SETUP_URL } from '../../components/links';
import { COPY } from './copy';

/**
 * `align="start"` sets it flush left for the story's copy column, with the headline at the hero's
 * size so it fits that column; the stacked page centres it at the larger closing size.
 */
export function ClosingBlock({ className = '', align = 'center' }) {
  const c = COPY.close;
  const start = align === 'start';
  return (
    <div className={`flex flex-col ${start ? 'text-left items-start' : 'text-center items-center'} ${className}`}>
      {c.eyebrow ? <p className="eyebrow mb-3">{c.eyebrow}</p> : null}
      <h2 className={`${start ? 'hero-headline' : 'closing-headline leading-[1.08]'} font-semibold text-ink tracking-display mb-4 text-balance`}>
        {c.title}
      </h2>
      <p className="text-base sm:text-lg text-ink-secondary max-w-[44ch] mb-3 text-pretty">
        {c.body}
      </p>
      <p className="text-xs font-mono text-ink-secondary max-w-[48ch] mb-6 text-pretty">{c.meta}</p>
      <div className={`flex flex-wrap items-center gap-3 ${start ? 'justify-start' : 'justify-center'}`}>
        <a href={GITHUB_URL} className="btn-primary h-11 px-6 text-sm">
          View on GitHub
        </a>
        <a href={SETUP_URL} className="btn-secondary h-11 px-6 text-sm">
          See how it connects
        </a>
        <a href={REQUEST_URL} className="btn-secondary h-11 px-6 text-sm">
          Request a Synth
        </a>
      </div>
    </div>
  );
}
