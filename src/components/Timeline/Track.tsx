import React, { useCallback } from 'react';
import { Track as TrackType } from '../../types';
import { useTimelineStore } from '../../store/timelineStore';
import ClipComponent from './Clip';

// ============================================================
// Track — Individual track row in the timeline
// ============================================================

interface TrackProps {
  track: TrackType;
  pixelsPerSecond: number;
  scrollX: number;
  viewportWidth: number;
}

/** Type icon for the track header */
function trackIcon(type: string): string {
  switch (type) {
    case 'video':
      return '\uD83C\uDFAC'; // Film clapper
    case 'audio':
      return '\uD83D\uDD0A'; // Speaker
    case 'text':
      return '\uD83D\uDCDD'; // Memo
    default:
      return '\uD83C\uDFAC';
  }
}

const TrackComponent: React.FC<TrackProps> = ({
  track,
  pixelsPerSecond,
  scrollX,
  viewportWidth,
}) => {
  const {
    selectedClipId,
    selectClip,
    selectTrack,
    setPlayheadPosition,
  } = useTimelineStore();

  // Compute the total width needed for clips content area
  // Ensure at least viewportWidth so the area is always scrollable
  let maxClipEnd = 0;
  for (const c of track.clips) {
    const end = (c.startTime + c.duration) * pixelsPerSecond;
    if (end > maxClipEnd) maxClipEnd = end;
  }
  const contentWidth = Math.max(viewportWidth, maxClipEnd + 200);

  // Click on empty area: deselect clips, set playhead, select track
  const handleTrackClick = useCallback(
    (e: React.MouseEvent) => {
      // Only handle clicks directly on the track area, not on clips
      if ((e.target as HTMLElement).closest('.timeline-clip')) return;
      selectClip(null);
      selectTrack(track.id);

      const rect = e.currentTarget.getBoundingClientRect();
      const x = e.clientX - rect.left + scrollX;
      const time = Math.max(0, x / pixelsPerSecond);
      setPlayheadPosition(time);
    },
    [track.id, selectClip, selectTrack, setPlayheadPosition, scrollX, pixelsPerSecond],
  );

  // Handle drag-and-drop from MediaLibrary
  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    (e.currentTarget as HTMLElement).classList.add('drop-target');
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    (e.currentTarget as HTMLElement).classList.remove('drop-target');
  }, []);

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      (e.currentTarget as HTMLElement).classList.remove('drop-target');

      // Try to read media file data from the drag event
      const data = e.dataTransfer.getData('application/json');
      if (!data) return;

      try {
        const mediaFile = JSON.parse(data);
        const rect = e.currentTarget.getBoundingClientRect();
        const x = e.clientX - rect.left + scrollX;
        const startTime = Math.max(0, x / pixelsPerSecond);

        // The addClip action is handled by the parent Timeline component
        // or through a custom event — for now we dispatch a custom event
        const event = new CustomEvent('timeline-drop-clip', {
          detail: {
            trackId: track.id,
            mediaFile,
            startTime,
          },
          bubbles: true,
        });
        e.currentTarget.dispatchEvent(event);
      } catch {
        // Invalid data, ignore
      }
    },
    [track.id, scrollX, pixelsPerSecond],
  );

  return (
    <div
      className={`track-row ${track.type}${track.locked ? ' locked' : ''}`}
      style={{ height: `${track.height}px` }}
      onClick={handleTrackClick}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <div
        className="track-clips-area"
        style={{ width: `${contentWidth}px` }}
      >
        {track.clips.map((clip) => (
          <ClipComponent
            key={clip.id}
            clip={clip}
            trackType={track.type}
            pixelsPerSecond={pixelsPerSecond}
            isSelected={selectedClipId === clip.id}
          />
        ))}
      </div>
    </div>
  );
};

// --- Track Header (exported separately for the left column) ---

interface TrackHeaderProps {
  track: TrackType;
}

export const TrackHeader: React.FC<TrackHeaderProps> = ({ track }) => {
  const {
    selectedTrackId,
    selectTrack,
  } = useTimelineStore();

  const isSelected = selectedTrackId === track.id;

  const handleClick = useCallback(() => {
    selectTrack(track.id);
  }, [track.id, selectTrack]);

  // Toggle mute
  const handleToggleMute = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      // We need to update the track — the store uses updateClip for clips,
      // but for track-level state we work around by directly setting via the store
      // Since tracks is immutable in store, we'll rely on the store's internal
      // mechanisms. For now, we use a workaround through the store's set method.
      const store = useTimelineStore.getState();
      const newTracks = store.tracks.map((t) =>
        t.id === track.id ? { ...t, muted: !t.muted } : t,
      );
      useTimelineStore.setState({ tracks: newTracks });
    },
    [track.id, track.muted],
  );

  // Toggle lock
  const handleToggleLock = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      const store = useTimelineStore.getState();
      const newTracks = store.tracks.map((t) =>
        t.id === track.id ? { ...t, locked: !t.locked } : t,
      );
      useTimelineStore.setState({ tracks: newTracks });
    },
    [track.id, track.locked],
  );

  // Toggle visibility
  const handleToggleVisible = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      const store = useTimelineStore.getState();
      const newTracks = store.tracks.map((t) =>
        t.id === track.id ? { ...t, visible: !t.visible } : t,
      );
      useTimelineStore.setState({ tracks: newTracks });
    },
    [track.id, track.visible],
  );

  return (
    <div
      className={`track-header${isSelected ? ' selected' : ''}`}
      style={{ height: `${track.height}px` }}
      onClick={handleClick}
    >
      <span className="track-header-icon">{trackIcon(track.type)}</span>
      <span className="track-header-name">{track.name}</span>
      <div className="track-header-controls">
        <button
          className={`track-header-btn${track.muted ? ' muted' : ''}`}
          onClick={handleToggleMute}
          title={track.muted ? 'Unmute' : 'Mute'}
        >
          {track.muted ? 'M' : 'M'}
        </button>
        <button
          className={`track-header-btn${track.locked ? ' locked' : ''}`}
          onClick={handleToggleLock}
          title={track.locked ? 'Unlock' : 'Lock'}
        >
          {track.locked ? '\uD83D\uDD12' : '\uD83D\uDD13'}
        </button>
        <button
          className={`track-header-btn${!track.visible ? ' active' : ''}`}
          onClick={handleToggleVisible}
          title={track.visible ? 'Hide' : 'Show'}
        >
          {track.visible ? '\uD83D\uDC41' : '\u25CB'}
        </button>
      </div>
    </div>
  );
};

export default TrackComponent;
