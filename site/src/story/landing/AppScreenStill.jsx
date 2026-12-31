import { APP_SCREEN_URL } from './landingPose';

const INK = '#1E2228';
const RAISE = '#C6CCD4';
const OLED = '#0C0F13';

/** The `edit` stop's still: the real app inside a drawn laptop, close up. */
export function AppScreenStill({ className = '' }) {
  return (
    <div className={`relative w-full h-full flex items-center justify-center overflow-hidden ${className}`}>
      <div className="w-full h-full max-w-[680px] max-h-[460px] flex items-center justify-center">
        <svg
          viewBox="0 0 640 420"
          className="w-full h-full"
          role="img"
          aria-label="PatchScreen on a laptop, showing the whole synth on one screen"
          data-still="app-screen"
        >
          <rect x="54" y="22" width="532" height="336" rx="10" fill={RAISE} stroke={INK} strokeWidth="2" />
          <rect x="70" y="38" width="500" height="299" fill={OLED} />
          <image href={APP_SCREEN_URL} x="70" y="38" width="500" height="299" preserveAspectRatio="xMidYMid slice" />
          <path d="M 22 358 L 618 358 L 596 392 L 44 392 Z" fill={RAISE} stroke={INK} strokeWidth="2" />
        </svg>
      </div>
    </div>
  );
}
