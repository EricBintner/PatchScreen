import { SetupGuide } from './setup/SetupGuide';
import { Header } from './components/Header';
import { Footer } from './components/Footer';
import { useSmoothScroll } from './lib/useSmoothScroll';

function NoiseOverlay() {
  return (
    <div className="noise-overlay" aria-hidden="true">
      <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" preserveAspectRatio="none">
        <filter id="ps-noise">
          <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" stitchTiles="stitch" />
        </filter>
        <rect width="100%" height="100%" filter="url(#ps-noise)" />
      </svg>
    </div>
  );
}

function SetupApp() {
  useSmoothScroll();

  return (
    <div className="min-h-screen bg-canvas text-ink font-sans">
      <NoiseOverlay />
      <Header currentPage="setup" />
      <main>
        <SetupGuide />
      </main>
      <Footer />
    </div>
  );
}

export default SetupApp;
