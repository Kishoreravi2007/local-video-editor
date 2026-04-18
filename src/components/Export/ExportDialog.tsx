import React, { useState, useEffect, useCallback, useRef } from 'react';
import { ExportSettings } from '../../types';
import { useProjectStore } from '../../store/projectStore';
import { useTimelineStore } from '../../store/timelineStore';
import api from '../../utils/api';
import './ExportDialog.css';

// --------------- Types ---------------

interface ExportDialogProps {
  isOpen: boolean;
  onClose: () => void;
}

type ExportPhase = 'settings' | 'exporting' | 'completed' | 'error';

interface ResolutionPreset {
  label: string;
  width: number;
  height: number;
}

const RESOLUTION_PRESETS: ResolutionPreset[] = [
  { label: '1080p (1920x1080)', width: 1920, height: 1080 },
  { label: '720p (1280x720)', width: 1280, height: 720 },
  { label: '480p (854x480)', width: 854, height: 480 },
];

const FRAME_RATES = [24, 25, 30, 60];

const BITRATE_PRESETS: { label: string; value: number }[] = [
  { label: 'Low', value: 2_000_000 },
  { label: 'Medium', value: 5_000_000 },
  { label: 'High', value: 10_000_000 },
];

const AUDIO_BITRATES = [128_000, 192_000, 256_000, 320_000];

// --------------- Component ---------------

const ExportDialog: React.FC<ExportDialogProps> = ({ isOpen, onClose }) => {
  const currentProject = useProjectStore((s) => s.currentProject);
  const tracks = useTimelineStore((s) => s.tracks);

  // ---- settings state ----
  const [resolutionPreset, setResolutionPreset] = useState('1080p');
  const [width, setWidth] = useState(1920);
  const [height, setHeight] = useState(1080);
  const [frameRate, setFrameRate] = useState(30);
  const [bitrate, setBitrate] = useState(5_000_000);
  const [audioBitrate, setAudioBitrate] = useState(192_000);
  const [outputPath, setOutputPath] = useState('');

  // ---- export state ----
  const [phase, setPhase] = useState<ExportPhase>('settings');
  const [progress, setProgress] = useState(0);
  const [exportError, setExportError] = useState('');
  const [completedPath, setCompletedPath] = useState('');
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // ---- sync project settings ----
  useEffect(() => {
    if (currentProject) {
      setWidth(currentProject.settings.width);
      setHeight(currentProject.settings.height);
      setFrameRate(currentProject.settings.frameRate);

      // Set default output path
      const defaultName = `${currentProject.name || 'export'}.mp4`;
      setOutputPath(defaultName);
    }
  }, [currentProject]);

  // ---- cleanup on close ----
  useEffect(() => {
    if (!isOpen) {
      if (pollRef.current) {
        clearInterval(pollRef.current);
        pollRef.current = null;
      }
      // Reset state after close animation
      const timer = setTimeout(() => {
        setPhase('settings');
        setProgress(0);
        setExportError('');
        setCompletedPath('');
      }, 200);
      return () => clearTimeout(timer);
    }
  }, [isOpen]);

  // ---- keyboard handler ----
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (phase !== 'exporting') {
          onClose();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose, phase]);

  // ---- resolution preset handler ----
  const handleResolutionPreset = (value: string) => {
    setResolutionPreset(value);
    if (value !== 'custom') {
      const preset = RESOLUTION_PRESETS.find((p) => p.label.startsWith(value));
      if (preset) {
        setWidth(preset.width);
        setHeight(preset.height);
      }
    }
  };

  // ---- bitrate preset handler ----
  const getActiveBitratePreset = (): string | null => {
    const found = BITRATE_PRESETS.find((p) => p.value === bitrate);
    return found ? found.label : null;
  };

  // ---- export ----
  const handleExport = useCallback(async () => {
    if (!outputPath.trim()) return;

    setPhase('exporting');
    setProgress(0);
    setExportError('');

    const settings: ExportSettings = {
      outputPath: outputPath.trim(),
      format: 'mp4',
      codec: 'h264',
      width,
      height,
      frameRate,
      bitrate,
      audioCodec: 'aac',
      audioBitrate,
    };

    // Build project data with current timeline tracks
    const projectData = currentProject
      ? {
          ...currentProject,
          timeline: {
            ...currentProject.timeline,
            tracks,
          },
        }
      : { timeline: { tracks } };

    try {
      const response = await api.startExport(projectData, settings.outputPath);
      const taskId = response.taskId;

      // Poll for progress
      pollRef.current = setInterval(async () => {
        try {
          const status = await api.getExportStatus(taskId);

          setProgress(status.progress ?? 0);

          if (status.status === 'completed') {
            if (pollRef.current) clearInterval(pollRef.current);
            pollRef.current = null;
            setProgress(100);
            setCompletedPath(status.outputPath || outputPath);
            setPhase('completed');
          } else if (status.status === 'error') {
            if (pollRef.current) clearInterval(pollRef.current);
            pollRef.current = null;
            setExportError(status.error || 'Export failed');
            setPhase('error');
          }
        } catch (err) {
          if (pollRef.current) clearInterval(pollRef.current);
          pollRef.current = null;
          setExportError(
            err instanceof Error ? err.message : 'Failed to get export status',
          );
          setPhase('error');
        }
      }, 1000);
    } catch (err) {
      setExportError(
        err instanceof Error ? err.message : 'Failed to start export',
      );
      setPhase('error');
    }
  }, [outputPath, width, height, frameRate, bitrate, audioBitrate, currentProject, tracks]);

  // ---- format bitrate for display ----
  const formatBitrate = (bps: number): string => {
    if (bps >= 1_000_000) return `${(bps / 1_000_000).toFixed(1)} Mbps`;
    return `${(bps / 1000).toFixed(0)} kbps`;
  };

  if (!isOpen) return null;

  return (
    <div className="export-overlay" onClick={(e) => {
      if (e.target === e.currentTarget && phase !== 'exporting') onClose();
    }}>
      <div className="export-dialog">
        {/* ===== Header ===== */}
        <div className="export-header">
          <span className="export-title">Export Video</span>
          {phase !== 'exporting' && (
            <button className="export-close" onClick={onClose}>
              ×
            </button>
          )}
        </div>

        {/* ===== Settings Phase ===== */}
        {phase === 'settings' && (
          <>
            <div className="export-form">
              {/* Output path */}
              <div className="export-form-group">
                <span className="export-form-label">Output Path</span>
                <input
                  type="text"
                  value={outputPath}
                  onChange={(e) => setOutputPath(e.target.value)}
                  placeholder="output.mp4"
                />
              </div>

              {/* Format (fixed) */}
              <div className="export-form-group">
                <span className="export-form-label">Format</span>
                <div className="export-form-info">MP4 (H.264)</div>
              </div>

              {/* Resolution */}
              <div className="export-form-group">
                <span className="export-form-label">Resolution</span>
                <select
                  value={resolutionPreset}
                  onChange={(e) => handleResolutionPreset(e.target.value)}
                >
                  {RESOLUTION_PRESETS.map((p) => (
                    <option key={p.label} value={p.label.split(' ')[0]}>
                      {p.label}
                    </option>
                  ))}
                  <option value="custom">Custom</option>
                </select>
              </div>

              {resolutionPreset === 'custom' && (
                <div className="export-form-row">
                  <div className="export-form-group">
                    <span className="export-form-label">Width</span>
                    <input
                      type="number"
                      min={128}
                      max={7680}
                      step={2}
                      value={width}
                      onChange={(e) => setWidth(parseInt(e.target.value) || 1920)}
                    />
                  </div>
                  <div className="export-form-group">
                    <span className="export-form-label">Height</span>
                    <input
                      type="number"
                      min={128}
                      max={4320}
                      step={2}
                      value={height}
                      onChange={(e) => setHeight(parseInt(e.target.value) || 1080)}
                    />
                  </div>
                </div>
              )}

              {/* Frame Rate */}
              <div className="export-form-group">
                <span className="export-form-label">Frame Rate</span>
                <select
                  value={frameRate}
                  onChange={(e) => setFrameRate(parseInt(e.target.value))}
                >
                  {FRAME_RATES.map((fr) => (
                    <option key={fr} value={fr}>
                      {fr} fps
                    </option>
                  ))}
                </select>
              </div>

              {/* Video Bitrate */}
              <div className="export-form-group">
                <span className="export-form-label">
                  Video Bitrate ({formatBitrate(bitrate)})
                </span>
                <input
                  type="number"
                  min={500_000}
                  max={50_000_000}
                  step={500_000}
                  value={bitrate}
                  onChange={(e) => setBitrate(parseInt(e.target.value) || 5_000_000)}
                />
                <div className="export-bitrate-presets">
                  {BITRATE_PRESETS.map((preset) => (
                    <button
                      key={preset.label}
                      className={`export-bitrate-preset ${
                        getActiveBitratePreset() === preset.label ? 'active' : ''
                      }`}
                      onClick={() => setBitrate(preset.value)}
                    >
                      {preset.label} ({formatBitrate(preset.value)})
                    </button>
                  ))}
                </div>
              </div>

              {/* Audio Codec (fixed) */}
              <div className="export-form-group">
                <span className="export-form-label">Audio Codec</span>
                <div className="export-form-info">AAC</div>
              </div>

              {/* Audio Bitrate */}
              <div className="export-form-group">
                <span className="export-form-label">Audio Bitrate</span>
                <select
                  value={audioBitrate}
                  onChange={(e) => setAudioBitrate(parseInt(e.target.value))}
                >
                  {AUDIO_BITRATES.map((ab) => (
                    <option key={ab} value={ab}>
                      {ab / 1000}k
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="export-actions">
              <button className="export-cancel-btn" onClick={onClose}>
                Cancel
              </button>
              <button
                className="export-start-btn"
                disabled={!outputPath.trim()}
                onClick={handleExport}
              >
                Export
              </button>
            </div>
          </>
        )}

        {/* ===== Exporting Phase ===== */}
        {phase === 'exporting' && (
          <div className="export-progress">
            <div className="export-progress-title">Exporting...</div>
            <div className="export-progress-bar">
              <div
                className="export-progress-fill"
                style={{ width: `${progress}%` }}
              />
            </div>
            <div className="export-progress-percent">{Math.round(progress)}%</div>
            <div className="export-progress-status">
              Please wait while your video is being exported
            </div>
          </div>
        )}

        {/* ===== Completed Phase ===== */}
        {phase === 'completed' && (
          <>
            <div className="export-complete">
              <div className="export-complete-icon">&#10003;</div>
              <div className="export-complete-title">Export Complete!</div>
              <div className="export-complete-path">{completedPath}</div>
            </div>
            <div className="export-actions">
              <button className="export-start-btn" onClick={onClose}>
                Close
              </button>
            </div>
          </>
        )}

        {/* ===== Error Phase ===== */}
        {phase === 'error' && (
          <>
            <div className="export-complete">
              <div className="export-complete-icon" style={{ color: 'var(--error)' }}>
                &#10007;
              </div>
              <div className="export-complete-title">Export Failed</div>
              <div className="export-error-message">{exportError}</div>
            </div>
            <div className="export-actions">
              <button className="export-cancel-btn" onClick={onClose}>
                Close
              </button>
              <button
                className="export-start-btn"
                onClick={() => {
                  setPhase('settings');
                  setProgress(0);
                  setExportError('');
                }}
              >
                Retry
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export default ExportDialog;
