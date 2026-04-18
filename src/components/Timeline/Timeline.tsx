import React, { useCallback, useEffect, useRef, useState } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { Clip } from '../../types';
import { useTimelineStore } from '../../store/timelineStore';
import TimeRuler from './TimeRuler';
import Playhead from './Playhead';
import TrackComponent, { TrackHeader } from './Track';
import './Timeline.css';

// ============================================================
// Timeline — Main timeline container component
// ============================================================

/** Format seconds into mm:ss.f timecode */
function formatTimecode(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(1)}`;
}

const Timeline: React.FC = () => {
  const {
    tracks,
    selectedClipId,
    selectedTrackId,
    playheadPosition,
    isPlaying,
    zoom,
    scrollX,
    snapToGrid,
    gridSize,
    duration,
    addTrack,
    removeTrack,
    addClip,
    removeClip,
    splitClip,
    rippleDelete,
    setPlayheadPosition,
    togglePlay,
    play,
    pause,
    setZoom,
    setScrollX,
    toggleSnapToGrid,
    selectClip,
    selectTrack,
    undo,
    redo,
  } = useTimelineStore();

  const pixelsPerSecond = 100 * zoom;

  // Refs
  const tracksScrollRef = useRef<HTMLDivElement>(null);
  const timelineRef = useRef<HTMLDivElement>(null);

  // Local state
  const [showAddTrackMenu, setShowAddTrackMenu] = useState(false);
  const [viewportWidth, setViewportWidth] = useState(800);

  // Measure the scrollable viewport width
  useEffect(() => {
    const el = tracksScrollRef.current;
    if (!el) return;

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setViewportWidth(entry.contentRect.width);
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // --- Playback animation loop ---
  const animFrameRef = useRef<number | null>(null);
  const lastTimeRef = useRef<number>(0);

  useEffect(() => {
    if (isPlaying) {
      lastTimeRef.current = performance.now();

      const tick = (now: number) => {
        const delta = (now - lastTimeRef.current) / 1000;
        lastTimeRef.current = now;

        const newPos = useTimelineStore.getState().playheadPosition + delta;
        const maxDuration = useTimelineStore.getState().duration;
        if (newPos >= maxDuration && maxDuration > 0) {
          setPlayheadPosition(maxDuration);
          pause();
        } else {
          setPlayheadPosition(newPos);
        }

        animFrameRef.current = requestAnimationFrame(tick);
      };

      animFrameRef.current = requestAnimationFrame(tick);
    }

    return () => {
      if (animFrameRef.current !== null) {
        cancelAnimationFrame(animFrameRef.current);
        animFrameRef.current = null;
      }
    };
  }, [isPlaying, pause, setPlayheadPosition]);

  // --- Keyboard shortcuts ---
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Don't capture if user is typing in an input
      const tag = (e.target as HTMLElement).tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      switch (e.key) {
        case ' ':
          e.preventDefault();
          togglePlay();
          break;

        case 'Delete':
        case 'Backspace':
          if (selectedClipId) {
            if (e.shiftKey) {
              rippleDelete(selectedClipId);
            } else {
              removeClip(selectedClipId);
            }
          }
          break;

        case 'z':
        case 'Z':
          if (e.ctrlKey || e.metaKey) {
            e.preventDefault();
            if (e.shiftKey) {
              redo();
            } else {
              undo();
            }
          }
          break;

        case 's':
        case 'S':
          if (!e.ctrlKey && !e.metaKey && selectedClipId) {
            // Split selected clip at playhead
            const state = useTimelineStore.getState();
            const clip = state.tracks
              .flatMap((t) => t.clips)
              .find((c) => c.id === selectedClipId);
            if (
              clip &&
              playheadPosition > clip.startTime &&
              playheadPosition < clip.startTime + clip.duration
            ) {
              splitClip(selectedClipId, playheadPosition);
            }
          }
          break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    selectedClipId,
    playheadPosition,
    togglePlay,
    removeClip,
    rippleDelete,
    splitClip,
    undo,
    redo,
  ]);

  // --- Scroll and zoom handling ---
  const handleWheel = useCallback(
    (e: React.WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        // Zoom
        e.preventDefault();
        const delta = e.deltaY > 0 ? -0.1 : 0.1;
        const newZoom = Math.min(10, Math.max(0.1, zoom + delta));
        setZoom(newZoom);
      } else if (e.shiftKey) {
        // Horizontal scroll
        e.preventDefault();
        const newScrollX = Math.max(0, scrollX + e.deltaY);
        setScrollX(newScrollX);
      } else {
        // Default: horizontal scroll via deltaX, vertical via deltaY
        if (e.deltaX !== 0) {
          const newScrollX = Math.max(0, scrollX + e.deltaX);
          setScrollX(newScrollX);
        }
      }
    },
    [zoom, scrollX, setZoom, setScrollX],
  );

  // --- Sync scroll position ---
  const handleScroll = useCallback(
    (e: React.UIEvent<HTMLDivElement>) => {
      const el = e.currentTarget;
      setScrollX(el.scrollLeft);
    },
    [setScrollX],
  );

  // Sync scrollRef scroll position with store scrollX
  useEffect(() => {
    const el = tracksScrollRef.current;
    if (el && Math.abs(el.scrollLeft - scrollX) > 1) {
      el.scrollLeft = scrollX;
    }
  }, [scrollX]);

  // --- Set playhead from ruler ---
  const handleRulerSetPlayhead = useCallback(
    (time: number) => {
      setPlayheadPosition(time);
    },
    [setPlayheadPosition],
  );

  // --- Add Track ---
  const handleAddTrack = useCallback(
    (type: 'video' | 'audio' | 'text') => {
      addTrack(type);
      setShowAddTrackMenu(false);
    },
    [addTrack],
  );

  // Close add track menu on outside click
  useEffect(() => {
    if (!showAddTrackMenu) return;
    const close = () => setShowAddTrackMenu(false);
    // Use a timeout so the menu opening click doesn't immediately close it
    const timer = setTimeout(() => {
      window.addEventListener('click', close);
    }, 0);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('click', close);
    };
  }, [showAddTrackMenu]);

  // --- Drop handler for clips dragged from MediaLibrary ---
  useEffect(() => {
    const el = timelineRef.current;
    if (!el) return;

    const handleDropClip = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (!detail) return;

      const { trackId, mediaFile, startTime } = detail;
      const newClip: Clip = {
        id: uuidv4(),
        trackId,
        type: mediaFile.type === 'image' ? 'image' : mediaFile.type,
        mediaFileId: mediaFile.id,
        startTime,
        duration: mediaFile.duration > 0 ? mediaFile.duration : 5,
        trimStart: 0,
        trimEnd: 0,
        source: mediaFile.path,
        speed: 1,
        effects: [],
        volume: 1,
      };
      addClip(trackId, newClip);
    };

    el.addEventListener('timeline-drop-clip', handleDropClip);
    return () => el.removeEventListener('timeline-drop-clip', handleDropClip);
  }, [addClip]);

  // --- Compute total track heights ---
  const totalTrackHeight = tracks.reduce((sum, t) => sum + t.height, 0);

  // Compute total content width for the scrollable area
  const contentWidth = Math.max(
    viewportWidth,
    (duration + 30) * pixelsPerSecond,
  );

  // Playhead pixel position
  const playheadPixel = playheadPosition * pixelsPerSecond - scrollX;

  return (
    <div
      className="timeline"
      ref={timelineRef}
      onWheel={handleWheel}
      tabIndex={-1}
    >
      {/* Toolbar */}
      <div className="timeline-toolbar">
        {/* Transport controls */}
        <div className="timeline-toolbar-group">
          <button
            className="btn btn-icon btn-small"
            onClick={() => setPlayheadPosition(0)}
            title="Go to start"
          >
            {'\u23EE'}
          </button>
          <button
            className="btn btn-icon btn-small"
            onClick={togglePlay}
            title={isPlaying ? 'Pause' : 'Play'}
          >
            {isPlaying ? '\u23F8' : '\u25B6'}
          </button>
          <span className="timecode">{formatTimecode(playheadPosition)}</span>
        </div>

        <div className="timeline-toolbar-separator" />

        {/* Snap toggle */}
        <div className="timeline-toolbar-group">
          <button
            className={`btn btn-small${snapToGrid ? ' btn-primary' : ' btn-secondary'}`}
            onClick={toggleSnapToGrid}
            title="Toggle snap to grid"
          >
            Snap
          </button>
        </div>

        <div className="timeline-toolbar-separator" />

        {/* Zoom controls */}
        <div className="timeline-toolbar-group">
          <button
            className="btn btn-icon btn-small"
            onClick={() => setZoom(Math.max(0.1, zoom - 0.2))}
            title="Zoom out"
          >
            -
          </button>
          <input
            type="range"
            className="slider timeline-zoom-slider"
            min="0.1"
            max="5"
            step="0.1"
            value={zoom}
            onChange={(e) => setZoom(parseFloat(e.target.value))}
            title={`Zoom: ${Math.round(zoom * 100)}%`}
          />
          <button
            className="btn btn-icon btn-small"
            onClick={() => setZoom(Math.min(10, zoom + 0.2))}
            title="Zoom in"
          >
            +
          </button>
          <span className="text-xs text-muted" style={{ minWidth: 32, textAlign: 'center' }}>
            {Math.round(zoom * 100)}%
          </span>
        </div>

        <div className="timeline-toolbar-separator" />

        {/* Add Track */}
        <div className="timeline-add-track-wrapper">
          <button
            className="btn btn-small btn-secondary"
            onClick={(e) => {
              e.stopPropagation();
              setShowAddTrackMenu(!showAddTrackMenu);
            }}
          >
            + Track
          </button>
          {showAddTrackMenu && (
            <div className="timeline-add-track-menu" onClick={(e) => e.stopPropagation()}>
              <div
                className="timeline-add-track-menu-item"
                onClick={() => handleAddTrack('video')}
              >
                {'\uD83C\uDFAC'} Video Track
              </div>
              <div
                className="timeline-add-track-menu-item"
                onClick={() => handleAddTrack('audio')}
              >
                {'\uD83D\uDD0A'} Audio Track
              </div>
              <div
                className="timeline-add-track-menu-item"
                onClick={() => handleAddTrack('text')}
              >
                {'\uD83D\uDCDD'} Text Track
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Body: Headers + Tracks */}
      <div className="timeline-body">
        {/* Left: Track Headers */}
        <div className="timeline-headers">
          <div className="timeline-header-ruler-spacer" />
          <div className="timeline-headers-list">
            {tracks.map((track) => (
              <TrackHeader key={track.id} track={track} />
            ))}
          </div>
        </div>

        {/* Right: Time Ruler + Track Clips */}
        <div className="timeline-tracks-container">
          <TimeRuler
            pixelsPerSecond={pixelsPerSecond}
            scrollX={scrollX}
            duration={duration}
            viewportWidth={viewportWidth}
            onSetPlayhead={setPlayheadPosition}
          />
          <div
            className="timeline-tracks-scroll"
            ref={tracksScrollRef}
            onScroll={handleScroll}
          >
            {/* Inner content wrapper — sets the scrollable width */}
            <div style={{ width: `${contentWidth}px`, position: 'relative' }}>
              {tracks.map((track) => (
                <TrackComponent
                  key={track.id}
                  track={track}
                  pixelsPerSecond={pixelsPerSecond}
                  scrollX={scrollX}
                  viewportWidth={viewportWidth}
                />
              ))}

              {/* Empty state */}
              {tracks.length === 0 && (
                <div className="timeline-empty-message">
                  No tracks. Click &quot;+ Track&quot; to add one.
                </div>
              )}
            </div>

            {/* Playhead */}
            <Playhead
              position={playheadPixel}
              height={totalTrackHeight + 30}
              onDrag={setPlayheadPosition}
              pixelsPerSecond={pixelsPerSecond}
              scrollX={scrollX}
            />
          </div>
        </div>
      </div>
    </div>
  );
};

export default Timeline;
