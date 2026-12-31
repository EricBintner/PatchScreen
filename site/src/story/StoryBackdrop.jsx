import { useLayoutEffect, useState } from 'react';

/**
 * A chapter's backdrop: one component that stays on the pinned stage behind the copy for the
 * whole chapter (the landing's WebGL scene). `useStory` never re-renders React on scroll; it
 * tells the listener here when the stop changes, so the backdrop alone re-renders, once per stop.
 */
export function StoryBackdrop({ chapter, stage, orientation, listenerRef }) {
  const [stopId, setStopId] = useState(chapter.stops[0].id);

  // A layout effect, so the listener is in place before the parent's timeline is built.
  useLayoutEffect(() => {
    listenerRef.current = setStopId;
    return () => {
      listenerRef.current = null;
    };
  }, [listenerRef]);

  const Backdrop = chapter.Backdrop;
  return <Backdrop stopId={stopId} stage={stage} orientation={orientation} />;
}
