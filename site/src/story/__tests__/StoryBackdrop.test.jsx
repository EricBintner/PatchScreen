import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { StoryBackdrop } from '../StoryBackdrop.jsx';

function Backdrop({ stopId, stage, orientation }) {
  return <div data-backdrop={stopId} data-size={`${stage.width}x${stage.height}`} data-orientation={String(orientation)} />;
}

const chapter = { id: 'c', stops: [{ id: 'first' }, { id: 'second' }], Backdrop };
const stage = { width: 1000, height: 700 };

describe('StoryBackdrop', () => {
  let host;
  let root;

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it('renders the chapter backdrop at the first stop, with the field size and orientation', () => {
    const listenerRef = { current: null };
    act(() => {
      root.render(<StoryBackdrop chapter={chapter} stage={stage} orientation="portrait" listenerRef={listenerRef} />);
    });
    const el = host.querySelector('[data-backdrop]');
    expect(el.dataset.backdrop).toBe('first');
    expect(el.dataset.size).toBe('1000x700');
    expect(el.dataset.orientation).toBe('portrait');
  });

  it('follows the stop its listener is told about, and lets go of the listener on unmount', () => {
    const listenerRef = { current: null };
    act(() => {
      root.render(<StoryBackdrop chapter={chapter} stage={stage} orientation={false} listenerRef={listenerRef} />);
    });
    expect(typeof listenerRef.current).toBe('function');

    act(() => listenerRef.current('second'));
    expect(host.querySelector('[data-backdrop]').dataset.backdrop).toBe('second');

    act(() => root.unmount());
    expect(listenerRef.current).toBeNull();
    root = createRoot(host);
  });
});
