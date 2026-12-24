// JSX values, not components: data only for fast refresh.
import { SynthPlaceholder, TabletPlaceholder, DawPlaceholder } from './mockups';
import { NATIVE } from './storyboard';

/** DOM order is z-order: heroPhoto behind interactive actors during crossfade, tablet behind synth, DAW card beside. */
export const ACTORS = [
  {
    name: 'heroPhoto',
    native: NATIVE.heroPhoto,
    layers: [],
    render: () => (
      <div className="hero-photo-frame w-full h-full rounded-[10px] overflow-hidden select-none">
        <img
          src="/hero-setup.jpg"
          alt=""
          width={NATIVE.heroPhoto.w}
          height={NATIVE.heroPhoto.h}
          loading="eager"
          decoding="async"
          fetchPriority="high"
          className="w-full h-full object-cover block"
        />
      </div>
    ),
  },
  {
    name: 'tablet',
    native: NATIVE.tablet,
    layers: ['live', 'edit', 'recall'],
    render: () => <TabletPlaceholder />,
  },
  {
    name: 'synth',
    native: NATIVE.synth,
    layers: [],
    render: () => <SynthPlaceholder />,
  },
  {
    name: 'daw',
    native: NATIVE.daw,
    layers: [],
    render: () => <DawPlaceholder />,
  },
];
