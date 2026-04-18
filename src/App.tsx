import React, { useState, useCallback, useRef, useEffect } from 'react';
import { useTimelineStore } from './store/timelineStore';
import { useProjectStore } from './store/projectStore';
import { api } from './utils/api';

// Panel components (will be created separately)
import MediaLibrary from './components/MediaLibrary/MediaLibrary';
import Preview from './components/Preview/Preview';
import Timeline from './components/Timeline/Timeline';
import EffectsPanel from './components/EffectsPanel/EffectsPanel';
import AIPanel from './components/AIPanel/AIPanel';
import ExportDialog from './components/Export/ExportDialog';

import './App.css';

// ============================================================
// Timecode Formatter
// ============================================================

export function formatTimecode(seconds: number, fps: number = 30): string {
  const totalSeconds = Math.max(0, seconds);
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = Math.floor(totalSeconds % 60);
  const f = Math.floor((totalSeconds % 1) * fps);

  return (
    String(h).padStart(2, '0') +
    ':' +
    String(m).padStart(2, '0') +
    ':' +
    String(s).padStart(2, '0') +
    ':' +
    String(f).padStart(2, '0')
  );
}

// ============================================================
// App Component
// ============================================================

type RightTab = 'effects' | 'ai';

interface ResizeState {
  target: 'left' | 'right' | 'bottom' | null;
  startPos: number;
  startSize: number;
}

const App: React.FC = () => {
  // --- Right panel tab ---
  const [activeRightTab, setActiveRightTab] = useState<RightTab>('effects');

  // --- Export dialog ---
  const [showExportDialog, setShowExportDialog] = useState(false);

  // --- Resizable panel sizes ---
  const [leftPanelWidth, setLeftPanelWidth] = useState(250);
  const [rightPanelWidth, setRightPanelWidth] = useState(300);
  const [bottomPanelHeight, setBottomPanelHeight] = useState(300);

  // --- Resize tracking ---
  const resizeRef = useRef<ResizeState>({ target: null, startPos: 0, startSize: 0 });
  const [activeResize, setActiveResize] = useState<'left' | 'right' | 'bottom' | null>(null);

  // --- Store bindings ---
  const {
    playheadPosition,
    isPlaying,
    zoom,
    setPlayheadPosition,
    togglePlay,
    pause,
    setZoom,
  } = useTimelineStore();

  const {
    currentProject,
    createProject,
    saveProject: saveProjectToStore,
  } = useProjectStore();

  // --- Project settings for FPS ---
  const fps = currentProject?.settings?.frameRate ?? 30;

  // ============================================================
  // Resize handlers
  // ============================================================

  const handleResizeStart = useCallback(
    (target: 'left' | 'right' | 'bottom', e: React.MouseEvent) => {
      e.preventDefault();
      const startPos = target === 'bottom' ? e.clientY : e.clientX;
      const startSize =
        target === 'left'
          ? leftPanelWidth
          : target === 'right'
            ? rightPanelWidth
            : bottomPanelHeight;

      resizeRef.current = { target, startPos, startSize };
      setActiveResize(target);
    },
    [leftPanelWidth, rightPanelWidth, bottomPanelHeight],
  );

  useEffect(() => {
    if (!activeResize) return;

    const handleMouseMove = (e: MouseEvent) => {
      const { target, startPos, startSize } = resizeRef.current;
      if (!target) return;

      if (target === 'left') {
        const delta = e.clientX - startPos;
        setLeftPanelWidth(Math.max(200, Math.min(500, startSize + delta)));
      } else if (target === 'right') {
        // Right panel: dragging left increases width
        const delta = startPos - e.clientX;
        setRightPanelWidth(Math.max(250, Math.min(600, startSize + delta)));
      } else if (target === 'bottom') {
        // Bottom panel: dragging up increases height
        const delta = startPos - e.clientY;
        setBottomPanelHeight(Math.max(150, Math.min(window.innerHeight * 0.7, startSize + delta)));
      }
    };

    const handleMouseUp = () => {
      resizeRef.current = { target: null, startPos: 0, startSize: 0 };
      setActiveResize(null);
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };
  }, [activeResize]);

  // ============================================================
  // Keyboard shortcuts
  // ============================================================

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Ctrl+S — save project
      if ((e.ctrlKey || e.metaKey) && e.key === 's') {
        e.preventDefault();
        handleSave();
        return;
      }

      // Space — play/pause
      if (e.key === ' ' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const target = e.target as HTMLElement;
        if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') return;
        e.preventDefault();
        togglePlay();
        return;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [togglePlay]);

  // ============================================================
  // Toolbar actions
  // ============================================================

  const handleNewProject = useCallback(() => {
    createProject('Untitled Project');
  }, [createProject]);

  const handleSave = useCallback(() => {
    const project = saveProjectToStore();
    if (project) {
      api.saveProject(project).catch((err: any) =>
        console.error('Failed to save project:', err),
      );
    }
  }, [saveProjectToStore]);

  const handleExport = useCallback(() => {
    setShowExportDialog(true);
  }, []);

  const handleSkipBack = useCallback(() => {
    setPlayheadPosition(Math.max(0, playheadPosition - 5));
  }, [playheadPosition, setPlayheadPosition]);

  const handleSkipForward = useCallback(() => {
    setPlayheadPosition(playheadPosition + 5);
  }, [playheadPosition, setPlayheadPosition]);

  const handleStop = useCallback(() => {
    pause();
    setPlayheadPosition(0);
  }, [pause, setPlayheadPosition]);

  const handleZoomIn = useCallback(() => {
    setZoom(Math.min(10, zoom + 0.25));
  }, [zoom, setZoom]);

  const handleZoomOut = useCallback(() => {
    setZoom(Math.max(0.1, zoom - 0.25));
  }, [zoom, setZoom]);

  // ============================================================
  // Determine container class for resize cursor
  // ============================================================

  let containerClass = 'app-container';
  if (activeResize === 'left' || activeResize === 'right') {
    containerClass += ' resizing';
  } else if (activeResize === 'bottom') {
    containerClass += ' resizing-h';
  }

  // ============================================================
  // Render
  // ============================================================

  return (
    <div className={containerClass}>
      {/* -------- Toolbar -------- */}
      <div className="toolbar">
        {/* Logo / Title */}
        <div className="toolbar-logo">
          <div className="toolbar-logo-icon" />
          <span>Local Video Editor</span>
        </div>

        <div className="toolbar-separator" />

        {/* File actions */}
        <div className="toolbar-group">
          <button className="toolbar-btn" onClick={handleNewProject} title="New Project">
            New
          </button>
          <button className="toolbar-btn" onClick={handleSave} title="Save Project (Ctrl+S)">
            Save
          </button>
          <button className="toolbar-btn primary" onClick={handleExport} title="Export Video">
            Export
          </button>
        </div>

        <div className="toolbar-separator" />

        {/* Zoom controls */}
        <div className="toolbar-group zoom-controls">
          <button className="playback-btn" onClick={handleZoomOut} title="Zoom Out">
            &#x2212;
          </button>
          <span className="zoom-display">{Math.round(zoom * 100)}%</span>
          <button className="playback-btn" onClick={handleZoomIn} title="Zoom In">
            +
          </button>
        </div>

        <div className="toolbar-spacer" />

        {/* Playback controls (centered) */}
        <div className="playback-controls">
          <button className="playback-btn" onClick={handleSkipBack} title="Skip Back 5s">
            &#x23EE;
          </button>
          <button className="playback-btn" onClick={handleStop} title="Stop">
            &#x23F9;
          </button>
          <button
            className={`playback-btn play`}
            onClick={togglePlay}
            title={isPlaying ? 'Pause' : 'Play'}
          >
            {isPlaying ? '\u23F8' : '\u25B6'}
          </button>
          <button className="playback-btn" onClick={handleSkipForward} title="Skip Forward 5s">
            &#x23ED;
          </button>
        </div>

        <div className="toolbar-spacer" />

        {/* Timecode */}
        <div className="timecode-display">{formatTimecode(playheadPosition, fps)}</div>
      </div>

      {/* -------- Main content -------- */}
      <div className="main-content">
        {/* Top row: left panel | center | right panel */}
        <div className="panels-row">
          {/* Left panel — Media Library */}
          <div className="left-panel" style={{ width: leftPanelWidth }}>
            <MediaLibrary />
          </div>

          {/* Left resize handle */}
          <div
            className={`resize-handle-vertical${activeResize === 'left' ? ' active' : ''}`}
            onMouseDown={(e) => handleResizeStart('left', e)}
          />

          {/* Center panel — Preview */}
          <div className="center-panel">
            <Preview />
          </div>

          {/* Right resize handle */}
          <div
            className={`resize-handle-vertical${activeResize === 'right' ? ' active' : ''}`}
            onMouseDown={(e) => handleResizeStart('right', e)}
          />

          {/* Right panel — Effects / AI tabs */}
          <div className="right-panel" style={{ width: rightPanelWidth }}>
            <div className="right-panel-tabs">
              <button
                className={`right-panel-tab${activeRightTab === 'effects' ? ' active' : ''}`}
                onClick={() => setActiveRightTab('effects')}
              >
                Effects
              </button>
              <button
                className={`right-panel-tab${activeRightTab === 'ai' ? ' active ai' : ''}`}
                onClick={() => setActiveRightTab('ai')}
              >
                AI
              </button>
            </div>
            <div className="right-panel-content">
              {activeRightTab === 'effects' ? <EffectsPanel /> : <AIPanel />}
            </div>
          </div>
        </div>

        {/* Horizontal resize handle */}
        <div
          className={`resize-handle-horizontal${activeResize === 'bottom' ? ' active' : ''}`}
          onMouseDown={(e) => handleResizeStart('bottom', e)}
        />

        {/* Bottom panel — Timeline */}
        <div className="bottom-panel" style={{ height: bottomPanelHeight }}>
          <Timeline />
        </div>
      </div>

      {/* -------- Export Dialog -------- */}
      <ExportDialog
        isOpen={showExportDialog}
        onClose={() => setShowExportDialog(false)}
      />
    </div>
  );
};

export default App;
