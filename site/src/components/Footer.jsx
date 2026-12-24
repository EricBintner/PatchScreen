import { GITHUB_URL, SYNTHS_URL, REQUEST_URL, SETUP_URL } from './links';

/** Compact machined hairline footer bar. */
export function Footer() {
  return (
    <footer className="w-full bg-raised border-t border-hairline">
      <div className="max-w-7xl mx-auto px-6 py-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs font-mono text-ink-secondary">
        <div className="flex items-center gap-2">
          <span className="inline-block w-2 h-2 rounded-full bg-accent" aria-hidden="true" />
          <span className="text-ink font-medium tracking-[0.05em] uppercase">PatchScreen</span>
        </div>
        <nav className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2" aria-label="Footer">
          <a href={SETUP_URL} className="hover:text-ink transition-colors">Set Up</a>
          <a href={SYNTHS_URL} className="hover:text-ink transition-colors">Synth Profiles</a>
          <a href={REQUEST_URL} className="hover:text-ink transition-colors">Request a Synth</a>
          <a href={GITHUB_URL} className="hover:text-ink transition-colors">GitHub</a>
        </nav>
      </div>
    </footer>
  );
}
