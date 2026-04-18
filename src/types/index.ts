// ============================================================
// Video Editor — Type Definitions
// ============================================================

// --------------- Media ---------------

export interface MediaFile {
  id: string;
  name: string;
  path: string;
  type: 'video' | 'audio' | 'image';
  duration: number; // seconds (0 for images)
  width: number;
  height: number;
  size: number; // bytes
  thumbnailPath: string;
}

// --------------- Effects ---------------

export type EffectType =
  | 'brightness'
  | 'contrast'
  | 'saturation'
  | 'blur'
  | 'transform'
  | 'fadeIn'
  | 'fadeOut'
  | 'speed';

export interface Effect {
  id: string;
  type: EffectType;
  enabled: boolean;
  properties: Record<string, number>;
}

// --------------- Text ---------------

export interface TextAnimation {
  type: 'none' | 'fadeIn' | 'fadeOut' | 'slideIn' | 'slideOut' | 'typewriter';
  duration: number; // seconds
  delay: number; // seconds
}

export interface TextProperties {
  content: string;
  fontFamily: string;
  fontSize: number;
  color: string;
  backgroundColor: string;
  bold: boolean;
  italic: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
  animation: TextAnimation;
}

// --------------- Clips & Tracks ---------------

export interface Clip {
  id: string;
  trackId: string;
  type: 'video' | 'audio' | 'image' | 'text';
  mediaFileId: string;
  startTime: number; // position on timeline (seconds)
  duration: number; // visible duration on timeline (seconds)
  trimStart: number; // seconds trimmed from source start
  trimEnd: number; // seconds trimmed from source end
  source: string; // file path
  speed: number; // playback speed multiplier (default 1)
  effects: Effect[];
  volume: number; // 0–1, primarily for audio
  text?: TextProperties;
}

export interface Track {
  id: string;
  name: string;
  type: 'video' | 'audio' | 'text';
  clips: Clip[];
  muted: boolean;
  locked: boolean;
  height: number; // pixel height in timeline UI (default 60)
  visible: boolean;
}

// --------------- Project ---------------

export interface ProjectSettings {
  width: number; // default 1920
  height: number; // default 1080
  frameRate: number; // default 30
  backgroundColor: string;
}

export interface TimelineData {
  tracks: Track[];
  duration: number; // total duration (seconds)
}

export interface Project {
  id: string;
  name: string;
  createdAt: number; // epoch ms
  updatedAt: number; // epoch ms
  settings: ProjectSettings;
  timeline: TimelineData;
  mediaFiles: MediaFile[];
}

// --------------- Export ---------------

export interface ExportSettings {
  outputPath: string;
  format: 'mp4';
  codec: 'h264';
  width: number;
  height: number;
  frameRate: number;
  bitrate: number; // bps
  audioCodec: string;
  audioBitrate: number; // bps
}

// --------------- AI Generation ---------------

export interface AIGenerationRequest {
  prompt: string;
  mode: 'text-to-video' | 'image-to-video';
  imagePath?: string;
  width: number;
  height: number;
  numFrames: number;
  seed?: number;
}

export interface AIGenerationResponse {
  id: string;
  status: 'pending' | 'processing' | 'completed' | 'error';
  progress: number; // 0–100
  outputPath?: string;
  error?: string;
}

// --------------- History (undo/redo) ---------------

export interface HistoryAction {
  type: string;
  before: any;
  after: any;
  timestamp: number;
}

// --------------- Misc ---------------

export interface RecentProject {
  id: string;
  name: string;
  path: string;
  updatedAt: number;
}
