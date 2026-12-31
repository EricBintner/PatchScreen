import { BrandMark } from './BrandMark';
import { DOWNLOAD_URL, GITHUB_URL, SETUP_URL, SYNTHS_URL } from './links';

/** Fixed 64px top bar — logo + wordmark left; Set Up, desktop Synth List and GitHub links, and the Download button right. */
export function Header({ currentPage } = {}) {
  const isSetup = currentPage === 'setup';

  return (
    <header className="fixed inset-x-0 top-0 z-50 h-[var(--header-h)] bg-canvas/90 backdrop-blur-sm border-b border-hairline">
      <div className="max-w-7xl mx-auto h-full px-6 flex items-center justify-between gap-4">
        <a
          href="/"
          className="inline-flex items-center gap-2 text-ink hover:opacity-80 transition-opacity shrink-0"
          aria-label="PatchScreen home"
        >
          <BrandMark className="w-7 h-7 shrink-0" showTicks={false} />
          <span className="text-sm sm:text-[15px] font-bold tracking-[0.06em] uppercase whitespace-nowrap">
            PatchScreen
          </span>
        </a>

        <nav className="flex items-center gap-4 sm:gap-6 shrink-0" aria-label="Primary">
          <a
            href={SETUP_URL}
            aria-current={isSetup ? 'page' : undefined}
            className={`text-sm transition-colors whitespace-nowrap ${
              isSetup
                ? 'text-ink font-semibold'
                : 'font-medium text-ink-secondary hover:text-ink'
            }`}
          >
            Set Up
          </a>
          <a
            href={SYNTHS_URL}
            className="hidden sm:inline text-sm font-medium text-ink-secondary hover:text-ink transition-colors whitespace-nowrap"
          >
            Synth List
          </a>
          <a
            href={GITHUB_URL}
            className="hidden sm:inline text-sm font-medium text-ink-secondary hover:text-ink transition-colors whitespace-nowrap"
          >
            GitHub
          </a>
          <a
            href={DOWNLOAD_URL}
            className="btn-primary h-9 px-3.5 sm:px-4 text-sm whitespace-nowrap"
          >
            Download
          </a>
        </nav>
      </div>
    </header>
  );
}
