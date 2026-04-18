import { create } from 'zustand';
import { v4 as uuidv4 } from 'uuid';
import { Track, Clip, HistoryAction } from '../types';

// ============================================================
// Timeline Store
// ============================================================

interface TimelineState {
  // --- state ---
  tracks: Track[];
  selectedClipId: string | null;
  selectedTrackId: string | null;
  playheadPosition: number;
  isPlaying: boolean;
  zoom: number;
  scrollX: number;
  snapToGrid: boolean;
  gridSize: number;
  duration: number;
  history: HistoryAction[];
  historyIndex: number;

  // --- actions ---
  addTrack: (type: 'video' | 'audio' | 'text') => string;
  removeTrack: (trackId: string) => void;
  addClip: (trackId: string, clip: Clip) => void;
  removeClip: (clipId: string) => void;
  updateClip: (clipId: string, updates: Partial<Clip>) => void;
  moveClip: (clipId: string, newTrackId: string, newStartTime: number) => void;
  splitClip: (clipId: string, atTime: number) => void;
  trimClip: (clipId: string, side: 'start' | 'end', newValue: number) => void;
  rippleDelete: (clipId: string) => void;
  setPlayheadPosition: (time: number) => void;
  togglePlay: () => void;
  play: () => void;
  pause: () => void;
  setZoom: (zoom: number) => void;
  setScrollX: (x: number) => void;
  toggleSnapToGrid: () => void;
  selectClip: (clipId: string | null) => void;
  selectTrack: (trackId: string | null) => void;
  undo: () => void;
  redo: () => void;
  pushHistory: (action: HistoryAction) => void;
  getDuration: () => number;
}

// Helper: count how many tracks of a given type already exist to auto-name.
function nextTrackName(tracks: Track[], type: 'video' | 'audio' | 'text'): string {
  const label = type.charAt(0).toUpperCase() + type.slice(1);
  const count = tracks.filter((t) => t.type === type).length;
  return `${label} ${count + 1}`;
}

// Helper: compute total duration from the rightmost clip end across all tracks.
function computeDuration(tracks: Track[]): number {
  let max = 0;
  for (const track of tracks) {
    for (const clip of track.clips) {
      const end = clip.startTime + clip.duration;
      if (end > max) max = end;
    }
  }
  return max;
}

// Helper: find the track that contains a given clip, returning both.
function findClip(
  tracks: Track[],
  clipId: string,
): { track: Track; clip: Clip; trackIndex: number; clipIndex: number } | null {
  for (let ti = 0; ti < tracks.length; ti++) {
    const track = tracks[ti];
    for (let ci = 0; ci < track.clips.length; ci++) {
      if (track.clips[ci].id === clipId) {
        return { track, clip: track.clips[ci], trackIndex: ti, clipIndex: ci };
      }
    }
  }
  return null;
}

// Default tracks created on store initialisation.
const defaultVideoTrackId = uuidv4();
const defaultAudioTrackId = uuidv4();

const defaultTracks: Track[] = [
  {
    id: defaultVideoTrackId,
    name: 'Video 1',
    type: 'video',
    clips: [],
    muted: false,
    locked: false,
    height: 60,
    visible: true,
  },
  {
    id: defaultAudioTrackId,
    name: 'Audio 1',
    type: 'audio',
    clips: [],
    muted: false,
    locked: false,
    height: 60,
    visible: true,
  },
];

export const useTimelineStore = create<TimelineState>((set, get) => ({
  // ---- initial state ----
  tracks: defaultTracks,
  selectedClipId: null,
  selectedTrackId: null,
  playheadPosition: 0,
  isPlaying: false,
  zoom: 1,
  scrollX: 0,
  snapToGrid: true,
  gridSize: 0.5,
  duration: 0,
  history: [],
  historyIndex: -1,

  // ---- actions ----

  addTrack: (type) => {
    const { tracks } = get();
    const id = uuidv4();
    const newTrack: Track = {
      id,
      name: nextTrackName(tracks, type),
      type,
      clips: [],
      muted: false,
      locked: false,
      height: 60,
      visible: true,
    };
    set({ tracks: [...tracks, newTrack] });
    return id;
  },

  removeTrack: (trackId) => {
    const { tracks } = get();
    const newTracks = tracks.filter((t) => t.id !== trackId);
    set({
      tracks: newTracks,
      duration: computeDuration(newTracks),
    });
  },

  addClip: (trackId, clip) => {
    set((state) => {
      const newTracks = state.tracks.map((track) => {
        if (track.id !== trackId) return track;
        return { ...track, clips: [...track.clips, clip] };
      });
      return { tracks: newTracks, duration: computeDuration(newTracks) };
    });
  },

  removeClip: (clipId) => {
    set((state) => {
      const newTracks = state.tracks.map((track) => {
        const idx = track.clips.findIndex((c) => c.id === clipId);
        if (idx === -1) return track;
        const newClips = [...track.clips];
        newClips.splice(idx, 1);
        return { ...track, clips: newClips };
      });
      return {
        tracks: newTracks,
        duration: computeDuration(newTracks),
        selectedClipId:
          state.selectedClipId === clipId ? null : state.selectedClipId,
      };
    });
  },

  updateClip: (clipId, updates) => {
    set((state) => {
      const newTracks = state.tracks.map((track) => {
        const idx = track.clips.findIndex((c) => c.id === clipId);
        if (idx === -1) return track;
        const newClips = [...track.clips];
        newClips[idx] = { ...newClips[idx], ...updates };
        return { ...track, clips: newClips };
      });
      return { tracks: newTracks, duration: computeDuration(newTracks) };
    });
  },

  moveClip: (clipId, newTrackId, newStartTime) => {
    set((state) => {
      const found = findClip(state.tracks, clipId);
      if (!found) return state;

      const movedClip: Clip = {
        ...found.clip,
        trackId: newTrackId,
        startTime: newStartTime,
      };

      const newTracks = state.tracks.map((track) => {
        // Remove from source track
        if (track.id === found.track.id) {
          return {
            ...track,
            clips: track.clips.filter((c) => c.id !== clipId),
          };
        }
        // Add to destination track
        if (track.id === newTrackId) {
          return { ...track, clips: [...track.clips, movedClip] };
        }
        return track;
      });

      // Edge case: moving within the same track — the above logic removes and
      // then never adds because both conditions share the same track.id.
      if (found.track.id === newTrackId) {
        const sameTracks = state.tracks.map((track) => {
          if (track.id !== newTrackId) return track;
          const updatedClips = track.clips.map((c) =>
            c.id === clipId ? movedClip : c,
          );
          return { ...track, clips: updatedClips };
        });
        return { tracks: sameTracks, duration: computeDuration(sameTracks) };
      }

      return { tracks: newTracks, duration: computeDuration(newTracks) };
    });
  },

  splitClip: (clipId, atTime) => {
    set((state) => {
      const found = findClip(state.tracks, clipId);
      if (!found) return state;

      const { clip, track } = found;

      // atTime must lie within the clip's visible range on the timeline
      if (atTime <= clip.startTime || atTime >= clip.startTime + clip.duration) {
        return state;
      }

      const splitPoint = atTime - clip.startTime; // seconds into the clip

      const firstHalf: Clip = {
        ...clip,
        duration: splitPoint,
        trimEnd: clip.trimEnd + (clip.duration - splitPoint),
      };

      const secondHalf: Clip = {
        ...clip,
        id: uuidv4(),
        startTime: atTime,
        duration: clip.duration - splitPoint,
        trimStart: clip.trimStart + splitPoint,
      };

      const newTracks = state.tracks.map((t) => {
        if (t.id !== track.id) return t;
        const newClips = t.clips.map((c) => (c.id === clipId ? firstHalf : c));
        newClips.push(secondHalf);
        return { ...t, clips: newClips };
      });

      return { tracks: newTracks, duration: computeDuration(newTracks) };
    });
  },

  trimClip: (clipId, side, newValue) => {
    set((state) => {
      const newTracks = state.tracks.map((track) => {
        const idx = track.clips.findIndex((c) => c.id === clipId);
        if (idx === -1) return track;

        const clip = track.clips[idx];
        const newClips = [...track.clips];

        if (side === 'start') {
          const delta = newValue - clip.trimStart;
          newClips[idx] = {
            ...clip,
            trimStart: newValue,
            startTime: clip.startTime + delta,
            duration: clip.duration - delta,
          };
        } else {
          newClips[idx] = {
            ...clip,
            trimEnd: newValue,
            duration:
              clip.duration + (clip.trimEnd - newValue),
          };
        }

        return { ...track, clips: newClips };
      });
      return { tracks: newTracks, duration: computeDuration(newTracks) };
    });
  },

  rippleDelete: (clipId) => {
    set((state) => {
      const found = findClip(state.tracks, clipId);
      if (!found) return state;

      const { clip, track } = found;
      const clipEnd = clip.startTime + clip.duration;
      const gap = clip.duration;

      const newTracks = state.tracks.map((t) => {
        if (t.id !== track.id) return t;

        const newClips = t.clips
          .filter((c) => c.id !== clipId)
          .map((c) => {
            // Shift clips that start at or after the deleted clip's end
            if (c.startTime >= clipEnd) {
              return { ...c, startTime: c.startTime - gap };
            }
            return c;
          });

        return { ...t, clips: newClips };
      });

      return {
        tracks: newTracks,
        duration: computeDuration(newTracks),
        selectedClipId:
          state.selectedClipId === clipId ? null : state.selectedClipId,
      };
    });
  },

  setPlayheadPosition: (time) => {
    set({ playheadPosition: Math.max(0, time) });
  },

  togglePlay: () => {
    set((state) => ({ isPlaying: !state.isPlaying }));
  },

  play: () => {
    set({ isPlaying: true });
  },

  pause: () => {
    set({ isPlaying: false });
  },

  setZoom: (zoom) => {
    set({ zoom: Math.min(10, Math.max(0.1, zoom)) });
  },

  setScrollX: (x) => {
    set({ scrollX: Math.max(0, x) });
  },

  toggleSnapToGrid: () => {
    set((state) => ({ snapToGrid: !state.snapToGrid }));
  },

  selectClip: (clipId) => {
    set({ selectedClipId: clipId });
  },

  selectTrack: (trackId) => {
    set({ selectedTrackId: trackId });
  },

  // ---- history (undo / redo) ----

  pushHistory: (action) => {
    set((state) => {
      // Discard any forward history when a new action is pushed
      const trimmed = state.history.slice(0, state.historyIndex + 1);
      return {
        history: [...trimmed, action],
        historyIndex: trimmed.length,
      };
    });
  },

  undo: () => {
    const { history, historyIndex } = get();
    if (historyIndex < 0) return;

    const action = history[historyIndex];
    // Restore the "before" state snapshot (tracks)
    set({
      tracks: action.before as Track[],
      historyIndex: historyIndex - 1,
      duration: computeDuration(action.before as Track[]),
    });
  },

  redo: () => {
    const { history, historyIndex } = get();
    if (historyIndex >= history.length - 1) return;

    const action = history[historyIndex + 1];
    // Apply the "after" state snapshot (tracks)
    set({
      tracks: action.after as Track[],
      historyIndex: historyIndex + 1,
      duration: computeDuration(action.after as Track[]),
    });
  },

  getDuration: () => {
    return computeDuration(get().tracks);
  },
}));
