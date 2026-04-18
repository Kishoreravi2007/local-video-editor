import React, { useState, useCallback, useRef, useEffect } from 'react';
import { Clip as ClipType } from '../../types';
import { useTimelineStore } from '../../store/timelineStore';

// ============================================================
// Clip — Individual clip rendered on the timeline
// ============================================================

interface ClipProps {
  clip: ClipType;
  trackType: string;
  pixelsPerSecond: number;
  isSelected: boolean;
}

/** Format duration to a short label (e.g. "2.5s") */
function formatDuration(seconds: number): string {
  if (seconds < 60) return `${seconds.toFixed(1)}s`;
  const m = Math.floor(seconds / 60);
  const s = (seconds % 60).toFixed(1);
  return `${m}:${parseFloat(s) < 10 ? '0' : ''}${s}`;
}

/** Render pseudo-waveform bars for audio clips */
function renderWaveform(width: number): React.ReactNode {
  const barCount = Math.max(1, Math.floor(width / 4));
  const bars: React.ReactNode[] = [];
  for (let i = 0; i < barCount; i++) {
    // Deterministic "random" heights based on index
    const h = 20 + ((i * 7 + 3) % 60);
    bars.push(
      <div
        key={i}
        className="clip-waveform-bar"
        style={{
          left: `${i * 4}px`,
          height: `${h}%`,
        }}
      />,
    );
  }
  return <div className="clip-waveform">{bars}</div>;
}

const ClipComponent: React.FC<ClipProps> = ({
  clip,
  trackType,
  pixelsPerSecond,
  isSelected,
}) => {
  const {
    selectClip,
    moveClip,
    trimClip,
    removeClip,
    splitClip,
    rippleDelete,
    playheadPosition,
    snapToGrid,
    gridSize,
    tracks,
  } = useTimelineStore();

  // Drag state
  const [isDragging, setIsDragging] = useState(false);
  const [isTrimming, setIsTrimming] = useState<'left' | 'right' | null>(null);
  const dragRef = useRef<{
    startMouseX: number;
    startMouseY: number;
    origStartTime: number;
    origTrackId: string;
    origTrimStart: number;
    origTrimEnd: number;
    origDuration: number;
  } | null>(null);

  // Context menu
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);

  // Pixel position & width
  const left = clip.startTime * pixelsPerSecond;
  const width = clip.duration * pixelsPerSecond;

  // Snap helper
  const snapTime = useCallback(
    (time: number): number => {
      if (!snapToGrid || gridSize <= 0) return time;
      return Math.round(time / gridSize) * gridSize;
    },
    [snapToGrid, gridSize],
  );

  // --- Move handling ---
  const handleMoveMouseDown = useCallback(
    (e: React.MouseEvent) => {
      if (e.button !== 0) return; // left click only
      e.preventDefault();
      e.stopPropagation();

      selectClip(clip.id);

      dragRef.current = {
        startMouseX: e.clientX,
        startMouseY: e.clientY,
        origStartTime: clip.startTime,
        origTrackId: clip.trackId,
        origTrimStart: clip.trimStart,
        origTrimEnd: clip.trimEnd,
        origDuration: clip.duration,
      };

      const handleMouseMove = (ev: MouseEvent) => {
        if (!dragRef.current) return;
        const dx = ev.clientX - dragRef.current.startMouseX;
        const dy = ev.clientY - dragRef.current.startMouseY;

        // Minimum drag threshold
        if (!isDragging && Math.abs(dx) < 3 && Math.abs(dy) < 3) return;

        setIsDragging(true);

        // Horizontal: compute new start time
        const deltaTime = dx / pixelsPerSecond;
        let newStartTime = snapTime(dragRef.current.origStartTime + deltaTime);
        newStartTime = Math.max(0, newStartTime);

        // Vertical: determine target track (each track ~60px)
        let targetTrackId = dragRef.current.origTrackId;
        const trackIndex = tracks.findIndex((t) => t.id === dragRef.current!.origTrackId);
        if (trackIndex >= 0) {
          const trackOffset = Math.round(dy / 60);
          const newIndex = Math.max(0, Math.min(tracks.length - 1, trackIndex + trackOffset));
          targetTrackId = tracks[newIndex].id;
        }

        moveClip(clip.id, targetTrackId, newStartTime);
      };

      const handleMouseUp = () => {
        setIsDragging(false);
        dragRef.current = null;
        window.removeEventListener('mousemove', handleMouseMove);
        window.removeEventListener('mouseup', handleMouseUp);
      };

      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', handleMouseUp);
    },
    [clip, selectClip, moveClip, pixelsPerSecond, snapTime, tracks, isDragging],
  );

  // --- Trim handling ---
  const handleTrimMouseDown = useCallback(
    (e: React.MouseEvent, side: 'left' | 'right') => {
      e.preventDefault();
      e.stopPropagation();

      selectClip(clip.id);

      dragRef.current = {
        startMouseX: e.clientX,
        startMouseY: e.clientY,
        origStartTime: clip.startTime,
        origTrackId: clip.trackId,
        origTrimStart: clip.trimStart,
        origTrimEnd: clip.trimEnd,
        origDuration: clip.duration,
      };

      setIsTrimming(side);

      const handleMouseMove = (ev: MouseEvent) => {
        if (!dragRef.current) return;
        const dx = ev.clientX - dragRef.current.startMouseX;
        const deltaTime = dx / pixelsPerSecond;

        if (side === 'left') {
          // Trimming from the left: increase trimStart, shift startTime, decrease duration
          let newTrimStart = snapTime(dragRef.current.origTrimStart + deltaTime);
          newTrimStart = Math.max(0, newTrimStart);
          // Don't trim more than the clip length allows (keep at least 0.1s visible)
          const maxTrimStart = dragRef.current.origTrimStart + dragRef.current.origDuration - 0.1;
          newTrimStart = Math.min(newTrimStart, maxTrimStart);
          trimClip(clip.id, 'start', newTrimStart);
        } else {
          // Trimming from the right: increase/decrease trimEnd, change duration
          let newTrimEnd = snapTime(dragRef.current.origTrimEnd - deltaTime);
          newTrimEnd = Math.max(0, newTrimEnd);
          const maxTrimEnd = dragRef.current.origTrimEnd + dragRef.current.origDuration - 0.1;
          newTrimEnd = Math.min(newTrimEnd, maxTrimEnd);
          trimClip(clip.id, 'end', newTrimEnd);
        }
      };

      const handleMouseUp = () => {
        setIsTrimming(null);
        dragRef.current = null;
        window.removeEventListener('mousemove', handleMouseMove);
        window.removeEventListener('mouseup', handleMouseUp);
      };

      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', handleMouseUp);
    },
    [clip, selectClip, trimClip, pixelsPerSecond, snapTime],
  );

  // --- Click to select ---
  const handleClick = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      selectClip(clip.id);
    },
    [clip.id, selectClip],
  );

  // --- Double click placeholder ---
  const handleDoubleClick = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      // In a full implementation, this would open a clip properties panel
    },
    [],
  );

  // --- Context menu ---
  const handleContextMenu = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      selectClip(clip.id);
      setContextMenu({ x: e.clientX, y: e.clientY });
    },
    [clip.id, selectClip],
  );

  // Close context menu on outside click
  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    window.addEventListener('click', close);
    window.addEventListener('contextmenu', close);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('contextmenu', close);
    };
  }, [contextMenu]);

  const handleContextAction = useCallback(
    (action: string) => {
      setContextMenu(null);
      switch (action) {
        case 'delete':
          removeClip(clip.id);
          break;
        case 'split':
          if (playheadPosition > clip.startTime && playheadPosition < clip.startTime + clip.duration) {
            splitClip(clip.id, playheadPosition);
          }
          break;
        case 'ripple-delete':
          rippleDelete(clip.id);
          break;
        default:
          break;
      }
    },
    [clip, removeClip, splitClip, rippleDelete, playheadPosition],
  );

  // Determine clip type class
  const typeClass = trackType || clip.type;

  // Determine label
  let clipName = clip.source ? clip.source.split('/').pop()?.split('\\').pop() || 'Clip' : 'Clip';
  if (clip.type === 'text' && clip.text) {
    clipName = clip.text.content.substring(0, 30) || 'Text';
  }

  return (
    <>
      <div
        className={`timeline-clip ${typeClass}${isSelected ? ' selected' : ''}${isDragging ? ' dragging' : ''}`}
        style={{
          left: `${left}px`,
          width: `${Math.max(width, 4)}px`,
        }}
        onMouseDown={handleMoveMouseDown}
        onClick={handleClick}
        onDoubleClick={handleDoubleClick}
        onContextMenu={handleContextMenu}
      >
        {/* Left trim handle */}
        <div
          className="clip-handle clip-handle-left"
          onMouseDown={(e) => handleTrimMouseDown(e, 'left')}
        />

        {/* Waveform for audio */}
        {trackType === 'audio' && width > 20 && renderWaveform(width)}

        {/* Clip label */}
        {clip.type === 'text' && clip.text ? (
          <div className="clip-text-preview">{clip.text.content}</div>
        ) : (
          <div className="clip-label">
            <span className="clip-label-name">{clipName}</span>
            {width > 50 && (
              <span className="clip-label-duration">{formatDuration(clip.duration)}</span>
            )}
          </div>
        )}

        {/* Right trim handle */}
        <div
          className="clip-handle clip-handle-right"
          onMouseDown={(e) => handleTrimMouseDown(e, 'right')}
        />
      </div>

      {/* Context Menu */}
      {contextMenu && (
        <div
          className="clip-context-menu"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="clip-context-menu-item" onClick={() => handleContextAction('split')}>
            <span>Split at Playhead</span>
            <span className="shortcut">S</span>
          </div>
          <div className="clip-context-menu-item" onClick={() => handleContextAction('delete')}>
            <span>Delete</span>
            <span className="shortcut">Del</span>
          </div>
          <div className="clip-context-menu-item" onClick={() => handleContextAction('ripple-delete')}>
            <span>Ripple Delete</span>
            <span className="shortcut">Shift+Del</span>
          </div>
          <div className="divider" />
          <div className="clip-context-menu-item" onClick={() => setContextMenu(null)}>
            <span>Properties</span>
          </div>
        </div>
      )}
    </>
  );
};

export default ClipComponent;
