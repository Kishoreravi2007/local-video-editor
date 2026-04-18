import React, { useCallback, useRef } from 'react';

// ============================================================
// Playhead — Red vertical line indicating current playback position
// ============================================================

interface PlayheadProps {
  /** Position in pixels (already adjusted: playheadPosition * pixelsPerSecond - scrollX) */
  position: number;
  /** Total height the playhead line should span */
  height: number;
  /** Callback when the user drags the playhead; receives new time in seconds */
  onDrag: (newTime: number) => void;
  /** Pixels per second — needed to convert pixel drag delta back to time */
  pixelsPerSecond: number;
  /** Current scroll offset */
  scrollX: number;
}

const Playhead: React.FC<PlayheadProps> = ({
  position,
  height,
  onDrag,
  pixelsPerSecond,
  scrollX,
}) => {
  const dragging = useRef(false);

  const handleMouseDown = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      dragging.current = true;

      const handleMouseMove = (ev: MouseEvent) => {
        if (!dragging.current) return;
        // Get position relative to the tracks container
        const target = (e.target as HTMLElement).closest('.timeline-tracks-scroll');
        if (!target) return;
        const rect = target.getBoundingClientRect();
        const x = ev.clientX - rect.left;
        const time = Math.max(0, (x + scrollX) / pixelsPerSecond);
        onDrag(time);
      };

      const handleMouseUp = () => {
        dragging.current = false;
        window.removeEventListener('mousemove', handleMouseMove);
        window.removeEventListener('mouseup', handleMouseUp);
      };

      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', handleMouseUp);
    },
    [onDrag, pixelsPerSecond, scrollX],
  );

  // Don't render if offscreen to the left
  if (position < -20) return null;

  return (
    <div
      className="playhead"
      style={{
        transform: `translateX(${position}px)`,
        height: `${height}px`,
      }}
    >
      <div className="playhead-handle" onMouseDown={handleMouseDown} />
      <div className="playhead-line" />
    </div>
  );
};

export default Playhead;
