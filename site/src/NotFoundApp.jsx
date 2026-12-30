import { Header } from './components/Header';
import { Footer } from './components/Footer';
import { GITHUB_URL, SETUP_URL } from './components/links';

export default function NotFoundApp() {
  return (
    <div className="min-h-screen bg-canvas text-ink font-sans flex flex-col">
      <Header />
      <main className="flex-1 flex items-center justify-center px-6 pt-[var(--header-h)]">
        <div className="max-w-md w-full text-center py-16">
          <p className="eyebrow mb-3">404 · Route Not Found</p>
          <h1 className="text-3xl sm:text-4xl font-semibold tracking-display text-ink mb-3">
            Nothing plugged into this jack.
          </h1>
          <p className="text-base text-ink-secondary mb-8 text-pretty">
            That page does not exist on patchscreen.app. Head back to the overview or check the studio wiring guide.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <a href="/" className="btn-primary h-11 px-6 text-sm">
              Back to Overview
            </a>
            <a href={SETUP_URL} className="btn-secondary h-11 px-6 text-sm">
              Set Up Guide
            </a>
            <a href={GITHUB_URL} className="btn-secondary h-11 px-6 text-sm">
              GitHub
            </a>
          </div>
        </div>
      </main>
      <Footer />
    </div>
  );
}
