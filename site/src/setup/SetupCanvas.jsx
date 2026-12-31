import { useCallback, useEffect, useRef, useState } from 'react';
import { classifyDragStart } from './orbitGesture.js';
import { getDetailAriaClause, getSectionAriaLabel } from '../scene/sections.js';
import { SceneCanvas } from '../scene/SceneCanvas.jsx';

const YAW_LIMIT = 38;
const PITCH_LIMIT = 22;
const DRAG_SENSITIVITY_YAW = 0.28;
const DRAG_SENSITIVITY_PITCH = 0.22;
// Lenis leaves touches alone while their target sits inside an element carrying this.
const LENIS_PREVENT_TOUCH = 'data-lenis-prevent-touch';

const IDLE_DRAG = Object.freeze({
  phase: 'idle',
  pointerId: null,
  startX: 0,
  startY: 0,
  startYaw: 0,
  startPitch: 0,
});

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function getSceneKey(pose) {
  return pose ? `${pose.sectionId}|${pose.detailLevel}` : '';
}

function getPoseKey(pose) {
  return pose ? `${getSceneKey(pose)}|${Boolean(pose.orbiting)}` : '';
}

/**
 * The `/setup/` stage: SceneCanvas plus drag-to-rotate, offered while the wiring is on show.
 */
export function SetupCanvas({ pose, onError, onOrbitStart, onOrbitReset, className = '' }) {
  const containerRef = useRef(null);
  const engineRef = useRef(null);
  const poseRef = useRef(pose);
  const prevSceneKeyRef = useRef(getSceneKey(pose));
  const orbitRef = useRef({ yawDeg: 0, pitchDeg: 0 });
  // phase: 'idle' → 'armed' (pressed, not yet a drag) → 'active' (orbiting, pointer captured)
  const dragStateRef = useRef(IDLE_DRAG);
  // True while a live drag has asked for orbit and its orbiting pose (a render later) is still due.
  const orbitRequestedRef = useRef(false);

  const [isDragging, setIsDragging] = useState(false);

  const handleEngine = useCallback((engine) => {
    engineRef.current = engine;
  }, []);

  // Orbit is offered only while the wiring is on show; it begins on the first drag.
  const canOrbit = pose?.detailLevel === 'connect';
  const orbiting = Boolean(pose?.orbiting);

  const endDrag = useCallback(() => {
    const { phase, pointerId } = dragStateRef.current;
    dragStateRef.current = IDLE_DRAG;
    orbitRequestedRef.current = false;
    if (phase === 'active') {
      const container = containerRef.current;
      if (container?.hasPointerCapture?.(pointerId)) container.releasePointerCapture(pointerId);
      container?.removeAttribute(LENIS_PREVENT_TOUCH);
    }
    setIsDragging(false);
  }, []);

  // The engine adds the orbit offset in every pose, so it has to be back at zero whenever the
  // scene is not orbiting. The engine eases it there.
  const squareUpView = useCallback(() => {
    if (orbitRef.current.yawDeg === 0 && orbitRef.current.pitchDeg === 0) return;
    orbitRef.current = { yawDeg: 0, pitchDeg: 0 };
    engineRef.current?.setOrbitOffset({ yawDeg: 0, pitchDeg: 0 });
  }, []);

  useEffect(() => {
    poseRef.current = pose;
  }, [pose]);

  // End a drag the new pose no longer supports. SceneCanvas has already forwarded the pose:
  // a child's effects run before its parent's.
  useEffect(() => {
    const sceneKey = getSceneKey(pose);
    const sceneChanged = prevSceneKeyRef.current !== sceneKey;
    prevSceneKeyRef.current = sceneKey;
    if (orbiting || sceneChanged) orbitRequestedRef.current = false;
    // A drag that has just asked for orbit is still waiting for its pose: leave it be.
    const orbitOff = !orbiting && !orbitRequestedRef.current;
    if (sceneChanged || orbitOff) endDrag();
    if (orbitOff && engineRef.current && pose) squareUpView();
  }, [pose, orbiting, endDrag, squareUpView]);

  // Pressing only arms a drag: a click or tap must not tip the scene into perspective.
  const handlePointerDown = (event) => {
    if (poseRef.current?.detailLevel !== 'connect') return;
    if (event.button !== undefined && event.button !== 0 && event.pointerType === 'mouse') return;
    if (dragStateRef.current.phase === 'active') return;
    dragStateRef.current = {
      phase: 'armed',
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startYaw: orbitRef.current.yawDeg,
      startPitch: orbitRef.current.pitchDeg,
    };
  };

  const handlePointerMove = (event) => {
    const state = dragStateRef.current;
    if (state.phase === 'idle' || state.pointerId !== event.pointerId) return;

    if (state.phase === 'armed') {
      // Nothing is captured yet, so a mouse or pen released outside the stage never told us.
      if (event.pointerType !== 'touch' && event.buttons === 0) {
        endDrag();
        return;
      }
      const start = classifyDragStart({
        dx: event.clientX - state.startX,
        dy: event.clientY - state.startY,
        pointerType: event.pointerType,
      });
      if (start === 'wait') return;
      if (start === 'scroll') {
        endDrag();
        return;
      }
      // Measure the rotation from here, so the scene does not jump by the threshold.
      dragStateRef.current = {
        ...state,
        phase: 'active',
        startX: event.clientX,
        startY: event.clientY,
      };
      event.currentTarget.setPointerCapture?.(event.pointerId);
      event.currentTarget.setAttribute(LENIS_PREVENT_TOUCH, '');
      if (!poseRef.current?.orbiting) {
        orbitRequestedRef.current = true;
        onOrbitStart?.();
      }
      setIsDragging(true);
      return;
    }

    if (poseRef.current?.detailLevel !== 'connect') return;
    const dx = event.clientX - state.startX;
    const dy = event.clientY - state.startY;
    const yawDeg = clamp(state.startYaw - dx * DRAG_SENSITIVITY_YAW, -YAW_LIMIT, YAW_LIMIT);
    const pitchDeg = clamp(state.startPitch + dy * DRAG_SENSITIVITY_PITCH, -PITCH_LIMIT, PITCH_LIMIT);
    orbitRef.current = { yawDeg, pitchDeg };
    engineRef.current?.setOrbitOffset({ yawDeg, pitchDeg });
  };

  const handlePointerEnd = (event) => {
    const state = dragStateRef.current;
    if (state.phase === 'idle' || state.pointerId !== event.pointerId) return;
    endDrag();
    // A drag that ended before its orbiting pose arrived must not leave the flat view turned.
    if (!poseRef.current?.orbiting) squareUpView();
  };

  const diagramName = orbiting ? 'Interactive 3D setup diagram' : 'Interactive technical setup diagram';
  // The label goes on to say which scenario is drawn and how much of the studio, in the same
  // words as the static fallback.
  const canvasLabel = pose
    ? `${diagramName}: ${getSectionAriaLabel(pose.sectionId)}, ${getDetailAriaClause(pose.detailLevel)}`
    : diagramName;

  const cursorClass = canOrbit
    ? isDragging
      ? 'cursor-grabbing'
      : 'cursor-grab'
    : 'cursor-default';

  return (
    <SceneCanvas
      pose={pose}
      poseKey={getPoseKey(pose)}
      ariaLabel={canvasLabel}
      onEngine={handleEngine}
      containerRef={containerRef}
      onError={onError}
      className={`${cursorClass} ${className}`}
      containerProps={{
        onPointerDown: handlePointerDown,
        onPointerMove: handlePointerMove,
        onPointerUp: handlePointerEnd,
        onPointerCancel: handlePointerEnd,
        style: { touchAction: 'pan-y' },
      }}
    >
      {/* Orbit hint / reset, only while the wiring is on show */}
      {canOrbit && (
        <div className="absolute top-12 right-4 sm:top-4 lg:top-5 lg:right-5 z-30">
          {orbiting ? (
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => onOrbitReset?.()}
              className="inline-flex items-center px-2 py-0.5 rounded-[3px] border border-hairline-strong/80 bg-canvas/92 font-mono text-[10px] tracking-[0.05em] text-ink hover:border-ink"
            >
              Reset view
            </button>
          ) : (
            <span
              aria-hidden="true"
              className="pointer-events-none hidden sm:inline-flex items-center px-2 py-0.5 rounded-[3px] border border-hairline bg-canvas/90 font-mono text-[10px] tracking-[0.05em] text-ink-secondary"
            >
              Drag to rotate
            </span>
          )}
        </div>
      )}
    </SceneCanvas>
  );
}
