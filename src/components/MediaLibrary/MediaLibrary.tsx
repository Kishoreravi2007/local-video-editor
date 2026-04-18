import React, { useState, useRef, useCallback, useEffect } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { MediaFile } from '../../types';
import { useProjectStore } from '../../store/projectStore';
import { useTimelineStore } from '../../store/timelineStore';
import api from '../../utils/api';
import './MediaLibrary.css';

// --------------- Helpers ---------------

function formatDuration(seconds: number): string {
  if (!seconds || seconds <= 0) return '';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function formatFileSize(bytes: number): string {
  if (bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  const val = bytes / Math.pow(1024, i);
  return `${val.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

function getFileType(file: File): 'video' | 'audio' | 'image' {
  if (file.type.startsWith('video/')) return 'video';
  if (file.type.startsWith('audio/')) return 'audio';
  if (file.type.startsWith('image/')) return 'image';
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (['mp4', 'webm', 'mov', 'avi', 'mkv'].includes(ext)) return 'video';
  if (['mp3', 'wav', 'ogg', 'aac', 'flac'].includes(ext)) return 'audio';
  return 'image';
}

// --------------- Types ---------------

interface ContextMenuState {
  visible: boolean;
  x: number;
  y: number;
  fileId: string | null;
}

// --------------- Component ---------------

const MediaLibrary: React.FC = () => {
  const mediaFiles = useProjectStore((s) => s.mediaFiles);
  const addMediaFile = useProjectStore((s) => s.addMediaFile);
  const removeMediaFile = useProjectStore((s) => s.removeMediaFile);
  const addClip = useTimelineStore((s) => s.addClip);
  const tracks = useTimelineStore((s) => s.tracks);

  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [searchQuery, setSearchQuery] = useState('');
  const [filterType, setFilterType] = useState<'all' | 'video' | 'audio' | 'image'>('all');
  const [selectedFileId, setSelectedFileId] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState>({
    visible: false,
    x: 0,
    y: 0,
    fileId: null,
  });
  const [infoFileId, setInfoFileId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Close context menu on any click
  useEffect(() => {
    const close = () => setContextMenu((prev) => ({ ...prev, visible: false }));
    if (contextMenu.visible) {
      window.addEventListener('click', close);
      return () => window.removeEventListener('click', close);
    }
  }, [contextMenu.visible]);

  // ---- Filtering ----

  const filteredFiles = mediaFiles.filter((f) => {
    const matchesSearch =
      !searchQuery ||
      f.name.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesType = filterType === 'all' || f.type === filterType;
    return matchesSearch && matchesType;
  });

  // ---- Import handler ----

  const handleImportClick = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const handleFilesSelected = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const files = e.target.files;
      if (!files) return;

      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const objectUrl = URL.createObjectURL(file);
        const fileType = getFileType(file);

        // Upload to backend so it's available for export/processing
        let backendUrl = objectUrl;
        let backendFilename = '';
        try {
          const uploadResult = await api.importFile(file);
          backendFilename = uploadResult.filename;
          backendUrl = api.getMediaUrl(backendFilename);
        } catch (err) {
          console.warn('Backend upload failed, using local object URL:', err);
        }

        const mediaFile: MediaFile = {
          id: uuidv4(),
          name: file.name,
          path: backendUrl,
          type: fileType,
          duration: 0,
          width: 0,
          height: 0,
          size: file.size,
          thumbnailPath: fileType === 'audio' ? '' : backendUrl,
        };

        if (fileType === 'video') {
          const dims = await probeVideoFile(objectUrl);
          mediaFile.duration = dims.duration;
          mediaFile.width = dims.width;
          mediaFile.height = dims.height;
        } else if (fileType === 'audio') {
          const dur = await probeAudioFile(objectUrl);
          mediaFile.duration = dur;
        } else if (fileType === 'image') {
          const dims = await probeImageFile(objectUrl);
          mediaFile.width = dims.width;
          mediaFile.height = dims.height;
        }

        addMediaFile(mediaFile);
      }

      e.target.value = '';
    },
    [addMediaFile],
  );

  // ---- Drag ----

  const handleDragStart = useCallback(
    (e: React.DragEvent, file: MediaFile) => {
      e.dataTransfer.setData('application/x-media-file-id', file.id);
      e.dataTransfer.effectAllowed = 'copy';
    },
    [],
  );

  // ---- Context menu ----

  const handleContextMenu = useCallback(
    (e: React.MouseEvent, fileId: string) => {
      e.preventDefault();
      setContextMenu({ visible: true, x: e.clientX, y: e.clientY, fileId });
    },
    [],
  );

  const handleAddToTimeline = useCallback(
    (fileId: string) => {
      const file = mediaFiles.find((f) => f.id === fileId);
      if (!file) return;

      const targetType = file.type === 'image' ? 'video' : file.type;
      const track = tracks.find((t) => t.type === targetType);
      if (!track) return;

      const lastEnd = track.clips.reduce(
        (max, c) => Math.max(max, c.startTime + c.duration),
        0,
      );

      const clip = {
        id: uuidv4(),
        trackId: track.id,
        type: file.type === 'image' ? ('image' as const) : (file.type as 'video' | 'audio'),
        mediaFileId: file.id,
        startTime: lastEnd,
        duration: file.type === 'image' ? 5 : file.duration || 5,
        trimStart: 0,
        trimEnd: 0,
        source: file.path,
        speed: 1,
        effects: [],
        volume: 1,
      };

      addClip(track.id, clip);
    },
    [mediaFiles, tracks, addClip],
  );

  const handleRemoveFile = useCallback(
    (fileId: string) => {
      removeMediaFile(fileId);
      if (selectedFileId === fileId) setSelectedFileId(null);
    },
    [removeMediaFile, selectedFileId],
  );

  // ---- Double-click preview ----
  const handleDoubleClick = useCallback((file: MediaFile) => {
    window.dispatchEvent(
      new CustomEvent('preview-media', { detail: { mediaFile: file } }),
    );
  }, []);

  // ---- Render ----

  return (
    <div className="media-library panel">
      {/* Header */}
      <div className="media-library-header panel-header">
        <span className="panel-title">Media</span>
        <div className="panel-actions">
          <button
            className={`icon-btn${viewMode === 'grid' ? ' active' : ''}`}
            onClick={() => setViewMode('grid')}
            title="Grid view"
          >
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <rect x="1" y="1" width="5" height="5" rx="1" fill="currentColor" />
              <rect x="8" y="1" width="5" height="5" rx="1" fill="currentColor" />
              <rect x="1" y="8" width="5" height="5" rx="1" fill="currentColor" />
              <rect x="8" y="8" width="5" height="5" rx="1" fill="currentColor" />
            </svg>
          </button>
          <button
            className={`icon-btn${viewMode === 'list' ? ' active' : ''}`}
            onClick={() => setViewMode('list')}
            title="List view"
          >
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <rect x="1" y="2" width="12" height="2" rx="1" fill="currentColor" />
              <rect x="1" y="6" width="12" height="2" rx="1" fill="currentColor" />
              <rect x="1" y="10" width="12" height="2" rx="1" fill="currentColor" />
            </svg>
          </button>
          <button
            className="btn btn-primary btn-small"
            onClick={handleImportClick}
          >
            + Import
          </button>
        </div>
      </div>

      {/* Search & filter */}
      <div className="media-toolbar">
        <input
          className="media-search input"
          type="text"
          placeholder="Search media..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
        />
        <div className="media-filters">
          {(['all', 'video', 'audio', 'image'] as const).map((t) => (
            <button
              key={t}
              className={`btn btn-small${filterType === t ? ' btn-primary' : ' btn-secondary'}`}
              onClick={() => setFilterType(t)}
            >
              {t === 'all' ? 'All' : t.charAt(0).toUpperCase() + t.slice(1)}
            </button>
          ))}
        </div>
      </div>

      {/* File list / grid */}
      <div className="panel-content">
        {filteredFiles.length === 0 ? (
          <div className="media-empty">
            <svg
              className="media-empty-icon"
              width="48"
              height="48"
              viewBox="0 0 48 48"
              fill="none"
            >
              <rect
                x="8"
                y="12"
                width="32"
                height="24"
                rx="3"
                stroke="currentColor"
                strokeWidth="2"
              />
              <path
                d="M20 22l4 4 4-4"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <line
                x1="24"
                y1="16"
                x2="24"
                y2="26"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </svg>
            <p className="media-empty-text">Import media to get started</p>
            <button className="btn btn-primary" onClick={handleImportClick}>
              + Import Files
            </button>
          </div>
        ) : (
          <div className={viewMode === 'grid' ? 'media-grid' : 'media-list'}>
            {filteredFiles.map((file) => (
              <div
                key={file.id}
                className={`media-item media-item--${viewMode}${
                  selectedFileId === file.id ? ' selected' : ''
                }`}
                draggable
                onClick={() => setSelectedFileId(file.id)}
                onDoubleClick={() => handleDoubleClick(file)}
                onDragStart={(e) => handleDragStart(e, file)}
                onContextMenu={(e) => handleContextMenu(e, file.id)}
              >
                {/* Thumbnail */}
                <div className="media-item-thumbnail">
                  {file.type === 'audio' ? (
                    <div className="media-item-audio-icon">
                      <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
                        <path
                          d="M9 18V5l12-2v13"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                        <circle cx="6" cy="18" r="3" fill="currentColor" />
                        <circle cx="18" cy="16" r="3" fill="currentColor" />
                      </svg>
                    </div>
                  ) : (
                    <img
                      src={file.thumbnailPath || file.path}
                      alt={file.name}
                      className="media-item-thumb-img"
                    />
                  )}
                  {/* Duration badge */}
                  {(file.type === 'video' || file.type === 'audio') &&
                    file.duration > 0 && (
                      <span className="media-item-duration">
                        {formatDuration(file.duration)}
                      </span>
                    )}
                  {/* Type badge */}
                  <span className={`media-item-type-badge badge badge-${file.type === 'video' ? 'primary' : file.type === 'audio' ? 'success' : 'warning'}`}>
                    {file.type}
                  </span>
                </div>

                {/* Info */}
                <div className="media-item-info">
                  <span className="media-item-name truncate" title={file.name}>
                    {file.name}
                  </span>
                  {viewMode === 'list' && (
                    <span className="media-item-meta text-muted text-xs">
                      {formatFileSize(file.size)}
                      {file.width > 0 && ` | ${file.width}x${file.height}`}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Hidden file input */}
      <input
        ref={fileInputRef}
        type="file"
        accept="video/*,audio/*,image/*"
        multiple
        className="sr-only"
        onChange={handleFilesSelected}
      />

      {/* Context menu */}
      {contextMenu.visible && contextMenu.fileId && (
        <div
          className="context-menu"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onClick={(e) => e.stopPropagation()}
        >
          <div
            className="context-menu-item"
            onClick={() => {
              handleAddToTimeline(contextMenu.fileId!);
              setContextMenu((prev) => ({ ...prev, visible: false }));
            }}
          >
            Add to Timeline
          </div>
          <div
            className="context-menu-item"
            onClick={() => {
              const file = mediaFiles.find((f) => f.id === contextMenu.fileId);
              if (file) handleDoubleClick(file);
              setContextMenu((prev) => ({ ...prev, visible: false }));
            }}
          >
            Preview
          </div>
          <div className="divider-h" />
          <div
            className="context-menu-item"
            onClick={() => {
              setInfoFileId(contextMenu.fileId);
              setContextMenu((prev) => ({ ...prev, visible: false }));
            }}
          >
            Show Info
          </div>
          <div
            className="context-menu-item"
            style={{ color: 'var(--error)' }}
            onClick={() => {
              handleRemoveFile(contextMenu.fileId!);
              setContextMenu((prev) => ({ ...prev, visible: false }));
            }}
          >
            Remove
          </div>
        </div>
      )}

      {/* Info modal */}
      {infoFileId && (
        <InfoModal
          file={mediaFiles.find((f) => f.id === infoFileId) ?? null}
          onClose={() => setInfoFileId(null)}
        />
      )}
    </div>
  );
};

// --------------- Info Modal ---------------

const InfoModal: React.FC<{ file: MediaFile | null; onClose: () => void }> = ({
  file,
  onClose,
}) => {
  if (!file) return null;
  return (
    <div className="media-info-overlay" onClick={onClose}>
      <div className="media-info-modal" onClick={(e) => e.stopPropagation()}>
        <div className="media-info-header">
          <span className="text-bold">File Info</span>
          <button className="icon-btn" onClick={onClose}>
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
              <path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </button>
        </div>
        <div className="media-info-body">
          <InfoRow label="Name" value={file.name} />
          <InfoRow label="Type" value={file.type} />
          <InfoRow label="Size" value={formatFileSize(file.size)} />
          {file.duration > 0 && (
            <InfoRow label="Duration" value={formatDuration(file.duration)} />
          )}
          {file.width > 0 && (
            <InfoRow
              label="Resolution"
              value={`${file.width} x ${file.height}`}
            />
          )}
        </div>
      </div>
    </div>
  );
};

const InfoRow: React.FC<{ label: string; value: string }> = ({
  label,
  value,
}) => (
  <div className="media-info-row">
    <span className="text-muted">{label}</span>
    <span>{value}</span>
  </div>
);

// --------------- Media probing helpers ---------------

function probeVideoFile(
  url: string,
): Promise<{ duration: number; width: number; height: number }> {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.onloadedmetadata = () => {
      resolve({
        duration: video.duration || 0,
        width: video.videoWidth || 0,
        height: video.videoHeight || 0,
      });
    };
    video.onerror = () => resolve({ duration: 0, width: 0, height: 0 });
    video.src = url;
  });
}

function probeAudioFile(url: string): Promise<number> {
  return new Promise((resolve) => {
    const audio = document.createElement('audio');
    audio.preload = 'metadata';
    audio.onloadedmetadata = () => resolve(audio.duration || 0);
    audio.onerror = () => resolve(0);
    audio.src = url;
  });
}

function probeImageFile(
  url: string,
): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => resolve({ width: 0, height: 0 });
    img.src = url;
  });
}

export default MediaLibrary;
