import React, {
  useState,
  useRef,
  useEffect,
  useCallback,
  useMemo,
} from 'react';
import { MediaFile, Clip, TextProperties } from '../../types';
import { useProjectStore } from '../../store/projectStore';
import { useTimelineStore } from '../../store/timelineStore';
import './Preview.css';

// --------------- Helpers ---------------

function formatTimecode(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  const f = Math.floor((seconds % 1) * 30); // assume 30 fps for display
  return `${h.toString().padStart(2, '0')}:${m
    .toString()
    .padStart(2, '0')}:${s.toString().padStart(2, '0')}:${f
    .toString()
    .padStart(2, '0')}`;
}

// --------------- Component ---------------

const Preview: React.FC = () => {
  const mediaFiles = useProjectStore((s) => s.mediaFiles);
  const tracks = useTimelineStore((s) => s.tracks);
  const playheadPosition = useTimelineStore((s) => s.playheadPosition);
  const isPlaying = useTimelineStore((s) => s.isPlaying);
  const play = useTimelineStore((s) => s.play);
  const pause = useTimelineStore((s) => s.pause);
  const setPlayheadPosition = useTimelineStore((s) => s.setPlayheadPosition);
  const selectedClipId = useTimelineStore((s) => s.selectedClipId);
  const duration = useTimelineStore((s) => s.duration);

  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef<number>(0);
  const isSeeking = useRef(false);

  const [volume, setVolume] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [previewMedia, setPreviewMedia] = useState<MediaFile | null>(null);

  // ---- Determine what to show ----

  // Listen for double-click events from MediaLibrary
  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (detail?.mediaFile) {
        setPreviewMedia(detail.mediaFile as MediaFile);
      }
    };
    window.addEventListener('preview-media', handler);
    return () => window.removeEventListener('preview-media', handler);
  }, []);

  // Find the currently relevant clip and its source media
  const { activeMedia, activeClip } = useMemo(() => {
    // If a clip is selected, show its source
    if (selectedClipId) {
      for (const track of tracks) {
        const clip = track.clips.find((c) => c.id === selectedClipId);
        if (clip) {
          const media = mediaFiles.find((m) => m.id === clip.mediaFileId);
          return { activeMedia: media ?? null, activeClip: clip };
        }
      }
    }

    // Otherwise, find the first video clip at the current playhead
    const videoTrack = tracks.find((t) => t.type === 'video' && t.visible);
    if (videoTrack) {
      const clip = videoTrack.clips.find(
        (c) =>
          playheadPosition >= c.startTime &&
          playheadPosition < c.startTime + c.duration,
      );
      if (clip) {
        const media = mediaFiles.find((m) => m.id === clip.mediaFileId);
        return { activeMedia: media ?? null, activeClip: clip };
      }
    }

    return { activeMedia: null, activeClip: null as Clip | null };
  }, [selectedClipId, tracks, mediaFiles, playheadPosition]);

  // The media to actually render is either the explicit preview or the active clip media
  const displayMedia = previewMedia || activeMedia;
  const displayClip = previewMedia ? null : activeClip;

  // ---- Video source management ----

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !displayMedia) return;

    if (displayMedia.type === 'image') {
      video.src = '';
      return;
    }

    // Only update src when the media changes
    if (video.getAttribute('data-media-id') !== displayMedia.id) {
      video.src = displayMedia.path;
      video.setAttribute('data-media-id', displayMedia.id);
      video.load();
    }
  }, [displayMedia]);

  // ---- Sync playhead with video ----

  useEffect(() => {
    const video = videoRef.current;
    if (
      !video ||
      !displayMedia ||
      (displayMedia.type !== 'video' && displayMedia.type !== 'audio')
    )
      return;

    if (isPlaying) {
      video.play().catch(() => {});

      const tick = () => {
        if (!isSeeking.current && video && !video.paused) {
          const currentVideoTime = video.currentTime;
          if (displayClip) {
            const timelinePos =
              displayClip.startTime +
              (currentVideoTime - displayClip.trimStart);
            setPlayheadPosition(timelinePos);
          } else {
            setPlayheadPosition(currentVideoTime);
          }
        }
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    } else {
      video.pause();
      cancelAnimationFrame(rafRef.current);
    }

    return () => {
      cancelAnimationFrame(rafRef.current);
    };
  }, [isPlaying, displayMedia, displayClip, setPlayheadPosition]);

  // Seek video when playhead changes externally (e.g., timeline click)
  useEffect(() => {
    const video = videoRef.current;
    if (
      !video ||
      !displayMedia ||
      (displayMedia.type !== 'video' && displayMedia.type !== 'audio')
    )
      return;
    if (isPlaying) return;

    let targetTime: number;
    if (displayClip) {
      targetTime =
        displayClip.trimStart + (playheadPosition - displayClip.startTime);
    } else {
      targetTime = playheadPosition;
    }

    if (Math.abs(video.currentTime - targetTime) > 0.05) {
      video.currentTime = targetTime;
    }
  }, [playheadPosition, displayMedia, displayClip, isPlaying]);

  // ---- Volume ----

  useEffect(() => {
    const video = videoRef.current;
    if (video) {
      video.volume = isMuted ? 0 : volume;
    }
  }, [volume, isMuted]);

  // ---- Text overlay rendering ----

  const textClipsAtPlayhead = useMemo(() => {
    const results: TextProperties[] = [];
    for (const track of tracks) {
      if (track.type !== 'text' || !track.visible || track.muted) continue;
      for (const clip of track.clips) {
        if (
          clip.type === 'text' &&
          clip.text &&
          playheadPosition >= clip.startTime &&
          playheadPosition < clip.startTime + clip.duration
        ) {
          results.push(clip.text);
        }
      }
    }
    return results;
  }, [tracks, playheadPosition]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const container = containerRef.current;
    if (container) {
      canvas.width = container.clientWidth;
      canvas.height = container.clientHeight;
    }

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    for (const text of textClipsAtPlayhead) {
      ctx.save();

      if (text.backgroundColor && text.backgroundColor !== 'transparent') {
        ctx.fillStyle = text.backgroundColor;
        ctx.fillRect(
          text.x * canvas.width,
          text.y * canvas.height,
          text.width * canvas.width,
          text.height * canvas.height,
        );
      }

      const fontStyle = `${text.bold ? 'bold ' : ''}${text.italic ? 'italic ' : ''}`;
      const fontSize = Math.round(text.fontSize * (canvas.height / 1080));
      ctx.font = `${fontStyle}${fontSize}px ${text.fontFamily || 'sans-serif'}`;
      ctx.fillStyle = text.color || '#ffffff';
      ctx.textBaseline = 'top';

      const x = text.x * canvas.width;
      const y = text.y * canvas.height;
      const maxWidth = text.width * canvas.width;

      const words = text.content.split(' ');
      let line = '';
      let lineY = y;
      const lineHeight = fontSize * 1.3;

      for (const word of words) {
        const testLine = line + (line ? ' ' : '') + word;
        const metrics = ctx.measureText(testLine);
        if (metrics.width > maxWidth && line) {
          ctx.fillText(line, x, lineY);
          line = word;
          lineY += lineHeight;
        } else {
          line = testLine;
        }
      }
      ctx.fillText(line, x, lineY);

      ctx.restore();
    }
  }, [textClipsAtPlayhead, playheadPosition]);

  // ---- Transport controls ----

  const handlePlayPause = useCallback(() => {
    if (isPlaying) {
      pause();
    } else {
      play();
    }
  }, [isPlaying, play, pause]);

  const handleSkipBack = useCallback(() => {
    setPlayheadPosition(Math.max(0, playheadPosition - 5));
  }, [playheadPosition, setPlayheadPosition]);

  const handleSkipForward = useCallback(() => {
    setPlayheadPosition(playheadPosition + 5);
  }, [playheadPosition, setPlayheadPosition]);

  const handleFrameBack = useCallback(() => {
    setPlayheadPosition(Math.max(0, playheadPosition - 1 / 30));
  }, [playheadPosition, setPlayheadPosition]);

  const handleFrameForward = useCallback(() => {
    setPlayheadPosition(playheadPosition + 1 / 30);
  }, [playheadPosition, setPlayheadPosition]);

  const handleSkipToStart = useCallback(() => {
    setPlayheadPosition(0);
  }, [setPlayheadPosition]);

  const handleSkipToEnd = useCallback(() => {
    setPlayheadPosition(duration);
  }, [duration, setPlayheadPosition]);

  // ---- Volume ----

  const handleVolumeChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const val = parseFloat(e.target.value);
      setVolume(val);
      if (val > 0) setIsMuted(false);
    },
    [],
  );

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => !prev);
  }, []);

  // ---- Fullscreen ----

  const toggleFullscreen = useCallback(() => {
    const el = containerRef.current?.closest('.preview-panel');
    if (!el) return;

    if (!document.fullscreenElement) {
      el.requestFullscreen()
        .then(() => setIsFullscreen(true))
        .catch(() => {});
    } else {
      document
        .exitFullscreen()
        .then(() => setIsFullscreen(false))
        .catch(() => {});
    }
  }, []);

  useEffect(() => {
    const handler = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', handler);
    return () => document.removeEventListener('fullscreenchange', handler);
  }, []);

  // ---- Scrubber ----

  const scrubberRef = useRef<HTMLDivElement>(null);

  const handleScrubberMouseDown = useCallback(
    (e: React.MouseEvent) => {
      const scrubber = scrubberRef.current;
      if (!scrubber) return;

      isSeeking.current = true;

      const updatePosition = (clientX: number) => {
        const rect = scrubber.getBoundingClientRect();
        const ratio = Math.max(
          0,
          Math.min(1, (clientX - rect.left) / rect.width),
        );
        const totalDur = duration || (displayMedia?.duration ?? 0);
        setPlayheadPosition(ratio * totalDur);
      };

      updatePosition(e.clientX);

      const onMouseMove = (ev: MouseEvent) => updatePosition(ev.clientX);
      const onMouseUp = () => {
        isSeeking.current = false;
        window.removeEventListener('mousemove', onMouseMove);
        window.removeEventListener('mouseup', onMouseUp);
      };

      window.addEventListener('mousemove', onMouseMove);
      window.addEventListener('mouseup', onMouseUp);
    },
    [duration, displayMedia, setPlayheadPosition],
  );

  const totalDuration = duration || (displayMedia?.duration ?? 0);
  const scrubberProgress =
    totalDuration > 0 ? (playheadPosition / totalDuration) * 100 : 0;

  // ---- Keyboard shortcuts ----

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      )
        return;

      switch (e.key) {
        case ' ':
          e.preventDefault();
          handlePlayPause();
          break;
        case 'ArrowLeft':
          if (e.shiftKey) handleFrameBack();
          else handleSkipBack();
          break;
        case 'ArrowRight':
          if (e.shiftKey) handleFrameForward();
          else handleSkipForward();
          break;
        case 'Home':
          handleSkipToStart();
          break;
        case 'End':
          handleSkipToEnd();
          break;
      }
    };

    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [
    handlePlayPause,
    handleSkipBack,
    handleSkipForward,
    handleFrameBack,
    handleFrameForward,
    handleSkipToStart,
    handleSkipToEnd,
  ]);

  // ---- Render ----

  const hasMedia = !!displayMedia;

  return (
    <div className="preview-panel panel">
      {/* Header */}
      <div className="panel-header">
        <span className="panel-title">Preview</span>
        <div className="panel-actions">
          {displayMedia && (
            <span
              className="text-xs text-muted truncate"
              style={{ maxWidth: 160 }}
            >
              {displayMedia.name}
            </span>
          )}
        </div>
      </div>

      {/* Video / Preview area */}
      <div className="preview-container" ref={containerRef}>
        {hasMedia ? (
          <>
            {displayMedia.type === 'video' && (
              <video
                ref={videoRef}
                className="preview-video"
                playsInline
                preload="auto"
              />
            )}

            {displayMedia.type === 'image' && (
              <img
                src={displayMedia.path}
                alt={displayMedia.name}
                className="preview-video"
              />
            )}

            {displayMedia.type === 'audio' && (
              <>
                <video
                  ref={videoRef}
                  style={{ display: 'none' }}
                  playsInline
                  preload="auto"
                />
                <div className="preview-audio-viz">
                  <svg
                    width="64"
                    height="64"
                    viewBox="0 0 64 64"
                    fill="none"
                  >
                    <path
                      d="M24 48V16l24-4v32"
                      stroke="currentColor"
                      strokeWidth="3"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <circle cx="18" cy="48" r="6" fill="currentColor" />
                    <circle cx="42" cy="44" r="6" fill="currentColor" />
                  </svg>
                  <span className="text-secondary">{displayMedia.name}</span>
                </div>
              </>
            )}

            {/* Canvas overlay for text */}
            <canvas ref={canvasRef} className="preview-canvas-overlay" />
          </>
        ) : (
          <div className="preview-empty">
            <svg width="48" height="48" viewBox="0 0 48 48" fill="none">
              <rect
                x="8"
                y="10"
                width="32"
                height="28"
                rx="3"
                stroke="currentColor"
                strokeWidth="2"
              />
              <polygon
                points="20,18 20,30 30,24"
                fill="currentColor"
                opacity="0.5"
              />
            </svg>
            <span>No media to preview</span>
          </div>
        )}
      </div>

      {/* Scrubber */}
      <div
        className="preview-scrubber"
        ref={scrubberRef}
        onMouseDown={handleScrubberMouseDown}
      >
        <div
          className="preview-scrubber-fill"
          style={{ width: `${Math.min(100, scrubberProgress)}%` }}
        />
        <div
          className="preview-scrubber-handle"
          style={{ left: `${Math.min(100, scrubberProgress)}%` }}
        />
      </div>

      {/* Transport controls */}
      <div className="preview-controls">
        <div className="preview-controls-left">
          {/* Skip to start */}
          <button
            className="icon-btn tooltip tooltip-bottom"
            data-tooltip="Start"
            onClick={handleSkipToStart}
          >
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <path d="M3 3v8M12 3L6 7l6 4V3z" fill="currentColor" />
            </svg>
          </button>

          {/* Frame back */}
          <button
            className="icon-btn tooltip tooltip-bottom"
            data-tooltip="Frame back"
            onClick={handleFrameBack}
          >
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <path d="M10 3L4 7l6 4V3z" fill="currentColor" />
            </svg>
          </button>

          {/* Play / Pause */}
          <button
            className="preview-play-btn tooltip tooltip-bottom"
            data-tooltip={isPlaying ? 'Pause' : 'Play'}
            onClick={handlePlayPause}
          >
            {isPlaying ? (
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                <rect
                  x="3"
                  y="2"
                  width="4"
                  height="12"
                  rx="1"
                  fill="currentColor"
                />
                <rect
                  x="9"
                  y="2"
                  width="4"
                  height="12"
                  rx="1"
                  fill="currentColor"
                />
              </svg>
            ) : (
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                <polygon points="3,2 3,14 14,8" fill="currentColor" />
              </svg>
            )}
          </button>

          {/* Frame forward */}
          <button
            className="icon-btn tooltip tooltip-bottom"
            data-tooltip="Frame forward"
            onClick={handleFrameForward}
          >
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <path d="M4 3l6 4-6 4V3z" fill="currentColor" />
            </svg>
          </button>

          {/* Skip to end */}
          <button
            className="icon-btn tooltip tooltip-bottom"
            data-tooltip="End"
            onClick={handleSkipToEnd}
          >
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <path d="M2 3l6 4-6 4V3zM11 3v8" fill="currentColor" />
            </svg>
          </button>
        </div>

        {/* Timecode */}
        <div className="preview-timecode timecode">
          {formatTimecode(playheadPosition)}
          {totalDuration > 0 && (
            <span className="text-muted">
              {' '}
              / {formatTimecode(totalDuration)}
            </span>
          )}
        </div>

        <div className="preview-controls-right">
          {/* Volume */}
          <button
            className="icon-btn tooltip tooltip-bottom"
            data-tooltip={isMuted ? 'Unmute' : 'Mute'}
            onClick={toggleMute}
          >
            {isMuted || volume === 0 ? (
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                <path
                  d="M2 5h2l3-3v10L4 9H2a1 1 0 01-1-1V6a1 1 0 011-1z"
                  fill="currentColor"
                />
                <path
                  d="M10 5l4 4M14 5l-4 4"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />
              </svg>
            ) : (
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                <path
                  d="M2 5h2l3-3v10L4 9H2a1 1 0 01-1-1V6a1 1 0 011-1z"
                  fill="currentColor"
                />
                <path
                  d="M10 4.5a3.5 3.5 0 010 5"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />
                <path
                  d="M12 3a5.5 5.5 0 010 8"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />
              </svg>
            )}
          </button>

          <input
            type="range"
            className="preview-volume slider"
            min="0"
            max="1"
            step="0.01"
            value={isMuted ? 0 : volume}
            onChange={handleVolumeChange}
          />

          {/* Fullscreen */}
          <button
            className="icon-btn tooltip tooltip-bottom"
            data-tooltip={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
            onClick={toggleFullscreen}
          >
            {isFullscreen ? (
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                <path
                  d="M5 1v3H1M9 1v3h4M5 13v-3H1M9 13v-3h4"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            ) : (
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                <path
                  d="M1 5V2a1 1 0 011-1h3M9 1h3a1 1 0 011 1v3M13 9v3a1 1 0 01-1 1h-3M5 13H2a1 1 0 01-1-1v-3"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};

export default Preview;
