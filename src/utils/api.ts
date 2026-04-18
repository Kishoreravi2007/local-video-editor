// ============================================================
// Video Editor — API Utility
// Communicates with the Python backend at http://127.0.0.1:8420
// ============================================================

const API_BASE = 'http://127.0.0.1:8420';

// --------------- Generic Helpers ---------------

async function get<T = any>(path: string): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    method: 'GET',
    headers: { 'Content-Type': 'application/json' },
  });

  if (!response.ok) {
    const errorBody = await response.text().catch(() => '');
    throw new Error(
      `GET ${path} failed (${response.status}): ${errorBody || response.statusText}`,
    );
  }

  return response.json() as Promise<T>;
}

async function post<T = any>(path: string, body: any): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const errorBody = await response.text().catch(() => '');
    throw new Error(
      `POST ${path} failed (${response.status}): ${errorBody || response.statusText}`,
    );
  }

  return response.json() as Promise<T>;
}

async function postFile<T = any>(path: string, file: File): Promise<T> {
  const formData = new FormData();
  formData.append('file', file);

  const response = await fetch(`${API_BASE}${path}`, {
    method: 'POST',
    body: formData,
  });

  if (!response.ok) {
    const errorBody = await response.text().catch(() => '');
    throw new Error(
      `POST ${path} failed (${response.status}): ${errorBody || response.statusText}`,
    );
  }

  return response.json() as Promise<T>;
}

// --------------- Response Types ---------------

export interface ModelStatus {
  loaded: boolean;
  device: string;
  torch_available: boolean;
  diffusers_available: boolean;
  vramUsage?: number;
  vramTotal?: number;
}

export interface TaskStatus {
  taskId: string;
  status: 'pending' | 'processing' | 'completed' | 'error';
  progress: number;
  outputPath?: string;
  error?: string;
}

// --------------- Status mapping helpers ---------------

// Backend uses "running"/"done", frontend uses "processing"/"completed"
function mapBackendStatus(status: string): TaskStatus['status'] {
  switch (status) {
    case 'running': return 'processing';
    case 'done': return 'completed';
    case 'pending': return 'pending';
    case 'error': return 'error';
    default: return status as TaskStatus['status'];
  }
}

function mapTaskResponse(raw: any): TaskStatus {
  return {
    taskId: raw.task_id,
    status: mapBackendStatus(raw.status),
    progress: raw.progress ?? 0,
    outputPath: raw.result ?? undefined,
    error: raw.error ?? undefined,
  };
}

// Convert a backend file path to a servable URL
function toMediaUrl(filePath: string | null | undefined): string | undefined {
  if (!filePath) return undefined;
  // Extract just the filename from the path
  const filename = filePath.replace(/\\/g, '/').split('/').pop();
  if (!filename) return undefined;

  // AI outputs are served at /ai-files/
  if (filePath.includes('ai_outputs')) {
    return `${API_BASE}/ai-files/${encodeURIComponent(filename)}`;
  }
  // Media files are served at /media-files/
  return `${API_BASE}/media-files/${encodeURIComponent(filename)}`;
}

// --------------- Public API ---------------

export const api = {
  // Base URL for constructing media URLs
  baseUrl: API_BASE,

  // Media
  importFile: (file: File) =>
    postFile('/api/import', file),

  importLocalFile: (filePath: string) =>
    post('/api/import-local', { path: filePath }),

  getMediaInfo: (path: string) =>
    get(`/api/media-info?path=${encodeURIComponent(path)}`),

  generateThumbnail: (videoPath: string, time?: number) =>
    post('/api/thumbnail', { video_path: videoPath, time }),

  generateWaveform: (audioPath: string) =>
    post('/api/waveform', { audio_path: audioPath }),

  getMediaUrl: (filename: string) =>
    `${API_BASE}/media-files/${encodeURIComponent(filename)}`,

  // Export
  startExport: async (projectData: any, outputFilename: string): Promise<{ taskId: string }> => {
    const raw = await post('/api/export', {
      project: projectData,
      output_filename: outputFilename,
    });
    return { taskId: raw.task_id };
  },

  getExportStatus: async (taskId: string): Promise<TaskStatus> => {
    const raw = await get(`/api/export/${taskId}/status`);
    return mapTaskResponse(raw);
  },

  // AI
  generateVideo: async (request: {
    prompt: string;
    mode?: string;
    width?: number;
    height?: number;
    numFrames?: number;
    seed?: number;
    imagePath?: string;
  }): Promise<{ taskId: string }> => {
    // Map camelCase frontend fields to snake_case backend fields
    const raw = await post('/api/ai/generate', {
      prompt: request.prompt,
      width: request.width ?? 256,
      height: request.height ?? 256,
      num_frames: request.numFrames ?? 24,
      seed: request.seed ?? null,
      image_path: request.imagePath ?? null,
    });
    return { taskId: raw.task_id };
  },

  getAIStatus: async (taskId: string): Promise<TaskStatus> => {
    const raw = await get(`/api/ai/status/${taskId}`);
    const mapped = mapTaskResponse(raw);
    // Convert local file path to a URL for the video preview
    if (mapped.outputPath) {
      mapped.outputPath = toMediaUrl(mapped.outputPath) ?? mapped.outputPath;
    }
    return mapped;
  },

  getModelStatus: async (): Promise<ModelStatus> => {
    const raw = await get('/api/ai/model-status');
    return {
      loaded: raw.model_loaded,
      device: raw.device,
      torch_available: raw.torch_available,
      diffusers_available: raw.diffusers_available,
      vramUsage: raw.vram_used_mb,
      vramTotal: raw.vram_total_mb,
    };
  },

  loadModel: async (): Promise<{ taskId: string }> => {
    const raw = await post('/api/ai/load-model', {});
    return { taskId: raw.task_id };
  },

  getLoadProgress: (): Promise<{ progress: number; stage: string; loading: boolean; loaded: boolean }> =>
    get('/api/ai/load-progress'),

  unloadModel: () =>
    post('/api/ai/unload-model', {}),

  // Project
  saveProject: (project: any) =>
    post('/api/project/save', {
      name: project.name || 'Untitled',
      data: project,
    }),

  loadProject: (name: string) =>
    post('/api/project/load', { name }),

  // File browser
  browseFiles: (path?: string) =>
    get(`/api/files/browse${path ? `?path=${encodeURIComponent(path)}` : ''}`),
};

export default api;
