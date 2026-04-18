import React, { useRef, useEffect, useCallback } from 'react';

// ============================================================
// TimeRuler — Displays time markers at the top of the timeline
// ============================================================

interface TimeRulerProps {
  pixelsPerSecond: number;
  scrollX: number;
  duration: number;
  viewportWidth: number;
  onSetPlayhead: (time: number) => void;
}

/** Format seconds into a human-readable time string. */
function formatTime(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  if (mins > 0) {
    return `${mins}:${secs < 10 ? '0' : ''}${secs.toFixed(secs % 1 === 0 ? 0 : 1)}`;
  }
  return `${secs.toFixed(secs % 1 === 0 ? 0 : 1)}s`;
}

/**
 * Choose appropriate tick intervals based on current zoom / pixelsPerSecond.
 * Returns { major, minor } in seconds.
 */
function tickIntervals(pps: number): { major: number; minor: number } {
  // Aim for major ticks roughly 80–150px apart
  const targetPx = 100;
  const idealInterval = targetPx / pps;

  const steps = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600];
  let major = 1;
  for (const s of steps) {
    if (s * pps >= 50) {
      major = s;
      break;
    }
  }

  // Minor ticks: subdivide major into 2, 4, or 5 parts
  let minor = major / 5;
  if (major <= 0.5) minor = major / 5;
  else if (major <= 2) minor = major / 4;
  else if (major <= 10) minor = major / 5;
  else minor = major / 5;

  return { major, minor };
}

const TimeRuler: React.FC<TimeRulerProps> = ({
  pixelsPerSecond,
  scrollX,
  duration,
  viewportWidth,
  onSetPlayhead,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const isDragging = useRef(false);

  // Calculate time from mouse x position on the ruler
  const timeFromMouseX = useCallback(
    (clientX: number): number => {
      const canvas = canvasRef.current;
      if (!canvas) return 0;
      const rect = canvas.getBoundingClientRect();
      const x = clientX - rect.left;
      return Math.max(0, (x + scrollX) / pixelsPerSecond);
    },
    [scrollX, pixelsPerSecond],
  );

  // Mouse handlers for click / drag scrubbing
  const handleMouseDown = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      isDragging.current = true;
      const time = timeFromMouseX(e.clientX);
      onSetPlayhead(time);

      const handleMouseMove = (ev: MouseEvent) => {
        if (!isDragging.current) return;
        const t = timeFromMouseX(ev.clientX);
        onSetPlayhead(t);
      };

      const handleMouseUp = () => {
        isDragging.current = false;
        window.removeEventListener('mousemove', handleMouseMove);
        window.removeEventListener('mouseup', handleMouseUp);
      };

      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', handleMouseUp);
    },
    [timeFromMouseX, onSetPlayhead],
  );

  // Draw ruler
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Set canvas size to match CSS size for crisp rendering
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    ctx.scale(dpr, dpr);

    const w = rect.width;
    const h = rect.height;

    // Clear
    ctx.clearRect(0, 0, w, h);

    const { major, minor } = tickIntervals(pixelsPerSecond);

    // Visible time range
    const startTime = Math.max(0, scrollX / pixelsPerSecond);
    const endTime = (scrollX + w) / pixelsPerSecond;
    const maxTime = Math.max(duration + 10, endTime + 5);

    // Draw minor ticks
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 1;
    const minorStart = Math.floor(startTime / minor) * minor;
    for (let t = minorStart; t <= maxTime; t += minor) {
      const x = Math.round(t * pixelsPerSecond - scrollX) + 0.5;
      if (x < -1 || x > w + 1) continue;
      ctx.beginPath();
      ctx.moveTo(x, h - 6);
      ctx.lineTo(x, h);
      ctx.stroke();
    }

    // Draw major ticks + labels
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 1;
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.font = '10px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';

    const majorStart = Math.floor(startTime / major) * major;
    for (let t = majorStart; t <= maxTime; t += major) {
      const x = Math.round(t * pixelsPerSecond - scrollX) + 0.5;
      if (x < -20 || x > w + 20) continue;
      ctx.beginPath();
      ctx.moveTo(x, h - 14);
      ctx.lineTo(x, h);
      ctx.stroke();

      const label = formatTime(parseFloat(t.toFixed(6)));
      ctx.fillText(label, x, 4);
    }
  }, [pixelsPerSecond, scrollX, duration, viewportWidth]);

  return (
    <div className="time-ruler" onMouseDown={handleMouseDown}>
      <canvas ref={canvasRef} className="time-ruler-canvas" />
    </div>
  );
};

export default TimeRuler;
