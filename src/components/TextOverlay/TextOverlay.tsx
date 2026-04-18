import React, { useMemo } from 'react';
import { TextProperties, Clip } from '../../types';
import { useTimelineStore } from '../../store/timelineStore';
import './TextOverlay.css';

// --------------- Types ---------------

interface TextOverlayProps {
  /** The current playhead time in seconds. */
  currentTime: number;
  /** Width of the preview viewport in pixels. */
  viewportWidth: number;
  /** Height of the preview viewport in pixels. */
  viewportHeight: number;
}

// --------------- Helpers ---------------

/**
 * Collect all text clips that are visible at the given playhead time.
 */
function useVisibleTextClips(currentTime: number): Clip[] {
  const tracks = useTimelineStore((s) => s.tracks);

  return useMemo(() => {
    const result: Clip[] = [];
    for (const track of tracks) {
      if (!track.visible || track.muted) continue;
      for (const clip of track.clips) {
        if (clip.type !== 'text' || !clip.text) continue;
        const clipEnd = clip.startTime + clip.duration;
        if (currentTime >= clip.startTime && currentTime < clipEnd) {
          result.push(clip);
        }
      }
    }
    return result;
  }, [tracks, currentTime]);
}

/**
 * Compute CSS animation styles based on the text animation settings and
 * where the playhead sits relative to the clip boundaries.
 */
function getAnimationStyle(
  clip: Clip,
  currentTime: number,
): React.CSSProperties {
  if (!clip.text) return {};
  const { animation } = clip.text;
  if (animation.type === 'none') return {};

  const elapsed = currentTime - clip.startTime;
  const clipEnd = clip.duration;
  const animDuration = animation.duration || 0.5;
  const animDelay = animation.delay || 0;

  switch (animation.type) {
    case 'fadeIn': {
      const t = Math.max(0, elapsed - animDelay);
      const opacity = t >= animDuration ? 1 : t / animDuration;
      return { opacity };
    }
    case 'fadeOut': {
      const fadeStart = clipEnd - animDuration - animDelay;
      if (elapsed < fadeStart) return { opacity: 1 };
      const t = elapsed - fadeStart;
      const opacity = t >= animDuration ? 0 : 1 - t / animDuration;
      return { opacity };
    }
    case 'slideIn': {
      const t = Math.max(0, elapsed - animDelay);
      const progress = Math.min(1, t / animDuration);
      const offset = (1 - progress) * 100;
      return {
        opacity: progress,
        transform: `translateY(${offset}%)`,
      };
    }
    case 'slideOut': {
      const slideStart = clipEnd - animDuration - animDelay;
      if (elapsed < slideStart) return { opacity: 1 };
      const t = elapsed - slideStart;
      const progress = Math.min(1, t / animDuration);
      const offset = progress * 100;
      return {
        opacity: 1 - progress,
        transform: `translateY(${offset}%)`,
      };
    }
    case 'typewriter': {
      // Typewriter animation is handled purely by truncating the displayed
      // text in the render logic. We just return full opacity here.
      return { opacity: 1 };
    }
    default:
      return {};
  }
}

// --------------- Component ---------------

const TextOverlay: React.FC<TextOverlayProps> = ({
  currentTime,
  viewportWidth,
  viewportHeight,
}) => {
  const visibleClips = useVisibleTextClips(currentTime);

  if (visibleClips.length === 0) return null;

  return (
    <div
      className="text-overlay-container"
      style={{ width: viewportWidth, height: viewportHeight }}
    >
      {visibleClips.map((clip) => {
        const text = clip.text!;
        const animStyle = getAnimationStyle(clip, currentTime);

        // For typewriter animation, compute visible text
        let displayContent = text.content;
        if (text.animation.type === 'typewriter' && text.content) {
          const elapsed = currentTime - clip.startTime;
          const animDelay = text.animation.delay || 0;
          const animDuration = text.animation.duration || 0.5;
          const t = Math.max(0, elapsed - animDelay);
          const totalChars = text.content.length;
          const charsVisible = Math.min(
            totalChars,
            Math.floor((t / animDuration) * totalChars),
          );
          displayContent = text.content.substring(0, charsVisible);
        }

        return (
          <div
            key={clip.id}
            className="text-overlay-item"
            style={{
              left: `${text.x}px`,
              top: `${text.y}px`,
              width: text.width > 0 ? `${text.width}px` : 'auto',
              height: text.height > 0 ? `${text.height}px` : 'auto',
              fontFamily: text.fontFamily,
              fontSize: `${text.fontSize}px`,
              color: text.color,
              backgroundColor:
                text.backgroundColor && text.backgroundColor !== 'transparent'
                  ? text.backgroundColor
                  : undefined,
              fontWeight: text.bold ? 'bold' : 'normal',
              fontStyle: text.italic ? 'italic' : 'normal',
              ...animStyle,
            }}
          >
            {displayContent}
          </div>
        );
      })}
    </div>
  );
};

export default TextOverlay;
