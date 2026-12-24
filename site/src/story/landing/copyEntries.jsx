// JSX values, not components: data only for fast refresh.
import { COPY } from './copy';
import { HeroColumn } from './HeroColumn';
import { ClosingBlock } from './ClosingBlock';

export const COPY_ENTRIES = {
  hero: { frame: (stop) => <HeroColumn stop={stop} /> },
  screen: COPY.screen,
  edit: COPY.edit,
  recall: COPY.recall,
  close: { render: () => <ClosingBlock /> },
};
