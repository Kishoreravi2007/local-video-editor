import React, { useState, useEffect, useRef, useCallback } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { AIGenerationRequest, Clip } from '../../types';
import { useTimelineStore } from '../../store/timelineStore';
import { useProjectStore } from '../../store/projectStore';
import api, { ModelStatus, TaskStatus } from '../../utils/api';
import './AIPanel.css';

// --------------- Types ---------------

type GenerationMode = 'text-to-video' | 'image-to-video';

interface QueueItem {
  id: string;
  prompt: string;
  mode: GenerationMode;
  status: 'pending' | 'processing' | 'completed' | 'error';
  progress: number;
  outputPath?: string;
  error?: string;
}

// --------------- Component ---------------

const AIPanel: React.FC = () => {
  // ---- model status ----
  const [modelStatus, setModelStatus] = useState<ModelStatus>({
    loaded: false,
    device: 'unknown',
    torch_available: false,
    diffusers_available: false,
  });
  const [modelLoading, setModelLoading] = useState(false);
  const [loadProgress, setLoadProgress] = useState(0);
  const [loadStage, setLoadStage] = useState('');
  const loadPollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // ---- generation mode ----
  const [mode, setMode] = useState<GenerationMode>('text-to-video');

  // ---- form state ----
  const [prompt, setPrompt] = useState('');
  const [width, setWidth] = useState(256);
  const [height, setHeight] = useState(256);
  const [numFrames, setNumFrames] = useState(24);
  const [seed, setSeed] = useState('');
  const [imagePath, setImagePath] = useState('');
  const [imagePreview, setImagePreview] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);

  // ---- queue ----
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // ---- stores ----
  const tracks = useTimelineStore((s) => s.tracks);
  const addClip = useTimelineStore((s) => s.addClip);
  const addMediaFile = useProjectStore((s) => s.addMediaFile);

  // ---- fetch model status ----
  const fetchModelStatus = useCallback(async () => {
    try {
      const status = await api.getModelStatus();
      setModelStatus(status);
    } catch {
      // silently fail - backend may not be running
    }
  }, []);

  useEffect(() => {
    fetchModelStatus();
    const interval = setInterval(fetchModelStatus, 10000);
    return () => clearInterval(interval);
  }, [fetchModelStatus]);

  // ---- poll active generations ----
  useEffect(() => {
    const activeItems = queue.filter(
      (item) => item.status === 'pending' || item.status === 'processing',
    );

    if (activeItems.length === 0) {
      if (pollRef.current) {
        clearInterval(pollRef.current);
        pollRef.current = null;
      }
      return;
    }

    if (pollRef.current) clearInterval(pollRef.current);

    pollRef.current = setInterval(async () => {
      for (const item of activeItems) {
        try {
          const taskStatus: TaskStatus = await api.getAIStatus(item.id);
          setQueue((prev) =>
            prev.map((q) =>
              q.id === item.id
                ? {
                    ...q,
                    status: taskStatus.status as QueueItem['status'],
                    progress: taskStatus.progress ?? q.progress,
                    outputPath: taskStatus.outputPath ?? q.outputPath,
                    error: taskStatus.error ?? q.error,
                  }
                : q,
            ),
          );

          if (taskStatus.status === 'completed' || taskStatus.status === 'error') {
            setIsGenerating(false);
          }
        } catch {
          // silently handle poll errors
        }
      }
    }, 2000);

    return () => {
      if (pollRef.current) {
        clearInterval(pollRef.current);
        pollRef.current = null;
      }
    };
  }, [queue]);

  // ---- model load/unload ----
  const handleLoadModel = async () => {
    setModelLoading(true);
    setLoadProgress(0);
    setLoadStage('Starting...');
    try {
      const { taskId } = await api.loadModel();

      // Poll progress every 500ms for smooth updates
      if (loadPollRef.current) clearInterval(loadPollRef.current);
      loadPollRef.current = setInterval(async () => {
        try {
          // Poll live progress from the generator
          const prog = await api.getLoadProgress();
          setLoadProgress(prog.progress);
          setLoadStage(prog.stage);

          // Also check task completion
          const status = await api.getAIStatus(taskId);
          if (status.status === 'completed') {
            if (loadPollRef.current) clearInterval(loadPollRef.current);
            loadPollRef.current = null;
            setLoadProgress(100);
            setLoadStage('Model ready!');
            await fetchModelStatus();
            setModelLoading(false);
          } else if (status.status === 'error') {
            if (loadPollRef.current) clearInterval(loadPollRef.current);
            loadPollRef.current = null;
            setLoadStage('Failed: ' + (status.error || 'Unknown error'));
            console.error('Model load failed:', status.error);
            setModelLoading(false);
          }
        } catch {
          // keep polling
        }
      }, 800);
    } catch (err) {
      console.error('Failed to load model:', err);
      setModelLoading(false);
    }
  };

  const handleUnloadModel = async () => {
    setModelLoading(true);
    try {
      await api.unloadModel();
      await fetchModelStatus();
    } catch (err) {
      console.error('Failed to unload model:', err);
    } finally {
      setModelLoading(false);
    }
  };

  // ---- image upload ----
  const handleImageSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setImagePath(file.name);
    const reader = new FileReader();
    reader.onload = (ev) => {
      setImagePreview(ev.target?.result as string);
    };
    reader.readAsDataURL(file);
  };

  const clearImage = () => {
    setImagePath('');
    setImagePreview('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  // ---- generate ----
  const handleGenerate = async () => {
    if (!prompt.trim()) return;

    setIsGenerating(true);

    const request: AIGenerationRequest = {
      prompt: prompt.trim(),
      mode,
      width: Math.min(512, width),
      height: Math.min(512, height),
      numFrames: Math.min(48, numFrames),
      ...(seed ? { seed: parseInt(seed) } : {}),
      ...(mode === 'image-to-video' && imagePath ? { imagePath } : {}),
    };

    try {
      const response = await api.generateVideo(request);
      const newItem: QueueItem = {
        id: response.taskId,
        prompt: prompt.trim(),
        mode,
        status: 'pending',
        progress: 0,
      };
      setQueue((prev) => [newItem, ...prev]);
    } catch (err) {
      console.error('Generation failed:', err);
      setIsGenerating(false);

      const errorItem: QueueItem = {
        id: uuidv4(),
        prompt: prompt.trim(),
        mode,
        status: 'error',
        progress: 0,
        error: err instanceof Error ? err.message : 'Generation request failed',
      };
      setQueue((prev) => [errorItem, ...prev]);
    }
  };

  // ---- add to timeline ----
  const handleAddToTimeline = (item: QueueItem) => {
    if (!item.outputPath) return;

    const videoTrack = tracks.find((t) => t.type === 'video');
    if (!videoTrack) return;

    // Calculate start time: place at the end of existing clips
    let startTime = 0;
    for (const c of videoTrack.clips) {
      const end = c.startTime + c.duration;
      if (end > startTime) startTime = end;
    }

    const clip: Clip = {
      id: uuidv4(),
      trackId: videoTrack.id,
      type: 'video',
      mediaFileId: item.id,
      startTime,
      duration: numFrames / 24, // approximate duration from frames
      trimStart: 0,
      trimEnd: 0,
      source: item.outputPath,
      speed: 1,
      effects: [],
      volume: 1,
    };

    addClip(videoTrack.id, clip);
  };

  // ---- add to library ----
  const handleAddToLibrary = (item: QueueItem) => {
    if (!item.outputPath) return;

    addMediaFile({
      id: uuidv4(),
      name: `AI: ${item.prompt.substring(0, 30)}`,
      path: item.outputPath,
      type: 'video',
      duration: numFrames / 24,
      width,
      height,
      size: 0,
      thumbnailPath: '',
    });
  };

  // ---- format VRAM ----
  const formatVram = (bytes?: number): string => {
    if (bytes === undefined || bytes === null) return '---';
    const mb = bytes / (1024 * 1024);
    if (mb >= 1024) return `${(mb / 1024).toFixed(1)} GB`;
    return `${mb.toFixed(0)} MB`;
  };

  return (
    <div className="ai-panel">
      {/* ===== Model Status ===== */}
      <div className="ai-status">
        <div className="ai-status-header">
          <span className="ai-status-title">Model Status</span>
          <div className="ai-status-indicator">
            <span
              className={`ai-status-dot ${modelStatus.loaded ? 'loaded' : 'unloaded'}`}
            />
            <span>{modelStatus.loaded ? 'Loaded' : 'Unloaded'}</span>
          </div>
        </div>

        <div className="ai-status-details">
          <div className="ai-status-detail-row">
            <span>Device</span>
            <span>{modelStatus.device.toUpperCase()}</span>
          </div>
          {modelStatus.vramUsage !== undefined && (
            <div className="ai-status-detail-row">
              <span>VRAM</span>
              <span>
                {formatVram(modelStatus.vramUsage)}
                {modelStatus.vramTotal ? ` / ${formatVram(modelStatus.vramTotal)}` : ''}
              </span>
            </div>
          )}
        </div>

        <div className="ai-status-actions">
          <button
            className="load-btn"
            onClick={handleLoadModel}
            disabled={modelLoading || modelStatus.loaded}
          >
            {modelLoading ? (
              <>
                <span className="spinner spinner-small" style={{ marginRight: 6 }} />
                {loadProgress > 0 ? `${Math.round(loadProgress)}%` : 'Starting...'}
              </>
            ) : modelStatus.loaded ? (
              'Model Loaded'
            ) : (
              'Load Model'
            )}
          </button>
          <button
            onClick={handleUnloadModel}
            disabled={modelLoading || !modelStatus.loaded}
          >
            Unload
          </button>
        </div>
        {modelLoading && (
          <div className="ai-load-progress-section">
            <div className="ai-load-progress-bar">
              <div
                className="ai-load-progress-fill"
                style={{ width: `${loadProgress}%` }}
              />
            </div>
            <div className="ai-load-progress-info">
              <span className="ai-load-stage">{loadStage}</span>
              <span className="ai-load-pct">{Math.round(loadProgress)}%</span>
            </div>
          </div>
        )}
      </div>

      {/* ===== Mode Tabs ===== */}
      <div className="ai-tabs">
        <button
          className={`ai-tab ${mode === 'text-to-video' ? 'active' : ''}`}
          onClick={() => setMode('text-to-video')}
        >
          Text to Video
        </button>
        <button
          className={`ai-tab ${mode === 'image-to-video' ? 'active' : ''}`}
          onClick={() => setMode('image-to-video')}
        >
          Image to Video
        </button>
      </div>

      {/* ===== Form ===== */}
      <div className="ai-form">
        {/* Image upload (image-to-video only) */}
        {mode === 'image-to-video' && (
          <div className="ai-form-group">
            <span className="ai-form-label">Source Image</span>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              style={{ display: 'none' }}
              onChange={handleImageSelect}
            />
            <div
              className={`ai-image-upload ${imagePreview ? 'has-image' : ''}`}
              onClick={() => fileInputRef.current?.click()}
            >
              {imagePreview ? (
                <>
                  <img
                    src={imagePreview}
                    alt="Source"
                    className="ai-image-preview"
                  />
                  <div className="ai-image-actions">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        clearImage();
                      }}
                    >
                      Remove
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div className="ai-image-upload-icon">+</div>
                  <div className="ai-image-upload-text">
                    Drop an image here or click to browse
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {/* Prompt */}
        <div className="ai-form-group">
          <span className="ai-form-label">Prompt</span>
          <textarea
            className="ai-prompt"
            placeholder="Describe the video you want to generate..."
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            rows={4}
          />
        </div>

        {/* Resolution / Frames / Seed */}
        <div className="ai-controls">
          <div className="ai-form-group">
            <span className="ai-form-label">Width</span>
            <input
              type="number"
              min={64}
              max={512}
              step={64}
              value={width}
              onChange={(e) =>
                setWidth(Math.min(512, Math.max(64, parseInt(e.target.value) || 64)))
              }
            />
          </div>
          <div className="ai-form-group">
            <span className="ai-form-label">Height</span>
            <input
              type="number"
              min={64}
              max={512}
              step={64}
              value={height}
              onChange={(e) =>
                setHeight(Math.min(512, Math.max(64, parseInt(e.target.value) || 64)))
              }
            />
          </div>
          <div className="ai-form-group">
            <span className="ai-form-label">Frames</span>
            <input
              type="number"
              min={1}
              max={48}
              value={numFrames}
              onChange={(e) =>
                setNumFrames(Math.min(48, Math.max(1, parseInt(e.target.value) || 1)))
              }
            />
          </div>
          <div className="ai-form-group">
            <span className="ai-form-label">Seed</span>
            <input
              type="number"
              placeholder="Random"
              value={seed}
              onChange={(e) => setSeed(e.target.value)}
            />
          </div>
        </div>

        {/* Generate button */}
        <button
          className="ai-generate-btn"
          disabled={isGenerating || !prompt.trim() || !modelStatus.loaded}
          onClick={handleGenerate}
        >
          {isGenerating ? (
            <>
              <span className="spinner spinner-small" />
              Generating...
            </>
          ) : (
            'Generate Video'
          )}
        </button>
      </div>

      {/* ===== Queue ===== */}
      <div className="ai-queue">
        <div className="ai-queue-header">Generation Queue</div>
        {queue.length === 0 ? (
          <div className="ai-queue-empty">No generations yet</div>
        ) : (
          queue.map((item) => (
            <div key={item.id} className="ai-queue-item">
              <div className="ai-queue-item-header">
                <span className={`ai-queue-item-status ${item.status}`}>
                  {item.status === 'pending' && 'Pending'}
                  {item.status === 'processing' && 'Processing'}
                  {item.status === 'completed' && 'Completed'}
                  {item.status === 'error' && 'Error'}
                </span>
              </div>

              <div className="ai-queue-item-prompt" title={item.prompt}>
                {item.prompt}
              </div>

              {/* Progress bar */}
              {(item.status === 'pending' || item.status === 'processing') && (
                <div className="ai-progress">
                  <div
                    className="ai-progress-fill"
                    style={{ width: `${item.progress}%` }}
                  />
                </div>
              )}

              {/* Completed: preview + actions */}
              {item.status === 'completed' && item.outputPath && (
                <>
                  <video
                    className="ai-preview"
                    src={item.outputPath}
                    muted
                    loop
                    autoPlay
                    playsInline
                  />
                  <div className="ai-queue-item-actions">
                    <button
                      className="primary"
                      onClick={() => handleAddToTimeline(item)}
                    >
                      Add to Timeline
                    </button>
                    <button onClick={() => handleAddToLibrary(item)}>
                      Add to Library
                    </button>
                  </div>
                </>
              )}

              {/* Error message */}
              {item.status === 'error' && item.error && (
                <div className="ai-queue-item-error">{item.error}</div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
};

export default AIPanel;
