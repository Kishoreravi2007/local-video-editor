import React, { useState, useCallback, useMemo } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { Effect, EffectType, Clip, TextProperties, TextAnimation } from '../../types';
import { useTimelineStore } from '../../store/timelineStore';
import './EffectsPanel.css';

// --------------- Constants ---------------

const EFFECT_TYPES: EffectType[] = [
  'brightness',
  'contrast',
  'saturation',
  'blur',
  'transform',
  'fadeIn',
  'fadeOut',
];

const EFFECT_LABELS: Record<EffectType, string> = {
  brightness: 'Brightness',
  contrast: 'Contrast',
  saturation: 'Saturation',
  blur: 'Blur',
  transform: 'Transform',
  fadeIn: 'Fade In',
  fadeOut: 'Fade Out',
  speed: 'Speed',
};

const EFFECT_DEFAULTS: Record<EffectType, Record<string, number>> = {
  brightness: { value: 0 },
  contrast: { value: 0 },
  saturation: { value: 0 },
  blur: { value: 0 },
  transform: { scale: 1, rotation: 0, x: 0, y: 0 },
  fadeIn: { duration: 1 },
  fadeOut: { duration: 1 },
  speed: { value: 1 },
};

const FONT_FAMILIES = [
  'Arial',
  'Helvetica',
  'Times New Roman',
  'Courier New',
  'Georgia',
  'Verdana',
];

const ANIMATION_TYPES: TextAnimation['type'][] = [
  'none',
  'fadeIn',
  'fadeOut',
  'slideIn',
  'slideOut',
  'typewriter',
];

// --------------- Helper: find selected clip ---------------

function useSelectedClip(): Clip | null {
  const selectedClipId = useTimelineStore((s) => s.selectedClipId);
  const tracks = useTimelineStore((s) => s.tracks);

  return useMemo(() => {
    if (!selectedClipId) return null;
    for (const track of tracks) {
      const clip = track.clips.find((c) => c.id === selectedClipId);
      if (clip) return clip;
    }
    return null;
  }, [selectedClipId, tracks]);
}

// --------------- Component ---------------

const EffectsPanel: React.FC = () => {
  const clip = useSelectedClip();
  const updateClip = useTimelineStore((s) => s.updateClip);

  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({});
  const [showAddEffect, setShowAddEffect] = useState(false);

  // ---- section collapse ----
  const toggleSection = useCallback((section: string) => {
    setCollapsedSections((prev) => ({ ...prev, [section]: !prev[section] }));
  }, []);

  // ---- clip property updates ----
  const handleClipUpdate = useCallback(
    (updates: Partial<Clip>) => {
      if (!clip) return;
      updateClip(clip.id, updates);
    },
    [clip, updateClip],
  );

  // ---- effects ----
  const addEffect = useCallback(
    (type: EffectType) => {
      if (!clip) return;
      const newEffect: Effect = {
        id: uuidv4(),
        type,
        enabled: true,
        properties: { ...EFFECT_DEFAULTS[type] },
      };
      handleClipUpdate({ effects: [...clip.effects, newEffect] });
      setShowAddEffect(false);
    },
    [clip, handleClipUpdate],
  );

  const removeEffect = useCallback(
    (effectId: string) => {
      if (!clip) return;
      handleClipUpdate({ effects: clip.effects.filter((e) => e.id !== effectId) });
    },
    [clip, handleClipUpdate],
  );

  const toggleEffect = useCallback(
    (effectId: string) => {
      if (!clip) return;
      handleClipUpdate({
        effects: clip.effects.map((e) =>
          e.id === effectId ? { ...e, enabled: !e.enabled } : e,
        ),
      });
    },
    [clip, handleClipUpdate],
  );

  const updateEffectProperty = useCallback(
    (effectId: string, property: string, value: number) => {
      if (!clip) return;
      handleClipUpdate({
        effects: clip.effects.map((e) =>
          e.id === effectId
            ? { ...e, properties: { ...e.properties, [property]: value } }
            : e,
        ),
      });
    },
    [clip, handleClipUpdate],
  );

  // ---- text property updates ----
  const updateText = useCallback(
    (updates: Partial<TextProperties>) => {
      if (!clip || !clip.text) return;
      handleClipUpdate({ text: { ...clip.text, ...updates } });
    },
    [clip, handleClipUpdate],
  );

  const updateTextAnimation = useCallback(
    (updates: Partial<TextAnimation>) => {
      if (!clip || !clip.text) return;
      handleClipUpdate({
        text: { ...clip.text, animation: { ...clip.text.animation, ...updates } },
      });
    },
    [clip, handleClipUpdate],
  );

  // ---- no clip selected ----
  if (!clip) {
    return (
      <div className="effects-panel">
        <div className="effects-panel-empty">
          Select a clip to edit properties
        </div>
      </div>
    );
  }

  const isCollapsed = (key: string) => !!collapsedSections[key];

  return (
    <div className="effects-panel">
      {/* ===== Clip Properties ===== */}
      <div className="effects-section">
        <div
          className="effects-section-header"
          onClick={() => toggleSection('properties')}
        >
          <span className="effects-section-title">Clip Properties</span>
          <span
            className={`effects-section-toggle ${isCollapsed('properties') ? 'collapsed' : ''}`}
          >
            ▼
          </span>
        </div>
        <div
          className={`effects-section-content ${isCollapsed('properties') ? 'collapsed' : ''}`}
        >
          {/* Name / Type */}
          <div className="property-row">
            <span className="property-label">Type</span>
            <div className="property-input">
              <input type="text" value={clip.type} readOnly />
            </div>
          </div>

          {/* Start Time */}
          <div className="property-row">
            <span className="property-label">Start Time</span>
            <div className="property-input">
              <input
                type="number"
                min={0}
                step={0.1}
                value={clip.startTime}
                onChange={(e) =>
                  handleClipUpdate({ startTime: Math.max(0, parseFloat(e.target.value) || 0) })
                }
              />
            </div>
          </div>

          {/* Duration */}
          <div className="property-row">
            <span className="property-label">Duration</span>
            <div className="property-input">
              <input
                type="number"
                min={0.1}
                step={0.1}
                value={clip.duration}
                onChange={(e) =>
                  handleClipUpdate({ duration: Math.max(0.1, parseFloat(e.target.value) || 0.1) })
                }
              />
            </div>
          </div>

          {/* Speed */}
          <div className="property-row">
            <span className="property-label">Speed</span>
            <div className="property-slider-row">
              <input
                type="range"
                min={0.25}
                max={4}
                step={0.05}
                value={clip.speed}
                onChange={(e) => handleClipUpdate({ speed: parseFloat(e.target.value) })}
              />
              <div className="property-slider-value">
                <input
                  type="number"
                  min={0.25}
                  max={4}
                  step={0.05}
                  value={clip.speed}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    if (!isNaN(v)) {
                      handleClipUpdate({ speed: Math.min(4, Math.max(0.25, v)) });
                    }
                  }}
                />
              </div>
            </div>
          </div>

          {/* Volume (video / audio only) */}
          {(clip.type === 'video' || clip.type === 'audio') && (
            <div className="property-row">
              <span className="property-label">Volume</span>
              <div className="property-slider-row">
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={clip.volume}
                  onChange={(e) => handleClipUpdate({ volume: parseFloat(e.target.value) })}
                />
                <span className="property-slider-value">
                  {Math.round(clip.volume * 100)}%
                </span>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ===== Effects ===== */}
      <div className="effects-section">
        <div
          className="effects-section-header"
          onClick={() => toggleSection('effects')}
        >
          <span className="effects-section-title">Effects</span>
          <span
            className={`effects-section-toggle ${isCollapsed('effects') ? 'collapsed' : ''}`}
          >
            ▼
          </span>
        </div>
        <div
          className={`effects-section-content ${isCollapsed('effects') ? 'collapsed' : ''}`}
        >
          {/* Applied effects */}
          {clip.effects.map((effect) => (
            <div key={effect.id} className="effect-item">
              <div className="effect-header">
                <span className="effect-name">
                  {EFFECT_LABELS[effect.type] || effect.type}
                </span>
                <button
                  className={`effect-toggle ${effect.enabled ? 'enabled' : ''}`}
                  onClick={() => toggleEffect(effect.id)}
                  title={effect.enabled ? 'Disable effect' : 'Enable effect'}
                />
                <button
                  className="effect-remove"
                  onClick={() => removeEffect(effect.id)}
                  title="Remove effect"
                >
                  ×
                </button>
              </div>
              <div className="effect-controls">
                <EffectControls
                  effect={effect}
                  onChange={(prop, val) => updateEffectProperty(effect.id, prop, val)}
                />
              </div>
            </div>
          ))}

          {/* Add effect dropdown */}
          <div className="add-effect-wrapper">
            <button
              className="add-effect-btn"
              onClick={() => setShowAddEffect(!showAddEffect)}
            >
              + Add Effect
            </button>
            {showAddEffect && (
              <div className="add-effect-dropdown">
                {EFFECT_TYPES.filter(
                  (type) => !clip.effects.some((e) => e.type === type),
                ).map((type) => (
                  <button
                    key={type}
                    className="add-effect-option"
                    onClick={() => addEffect(type)}
                  >
                    {EFFECT_LABELS[type]}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ===== Text Properties (text clips only) ===== */}
      {clip.type === 'text' && clip.text && (
        <div className="effects-section">
          <div
            className="effects-section-header"
            onClick={() => toggleSection('text')}
          >
            <span className="effects-section-title">Text Properties</span>
            <span
              className={`effects-section-toggle ${isCollapsed('text') ? 'collapsed' : ''}`}
            >
              ▼
            </span>
          </div>
          <div
            className={`effects-section-content ${isCollapsed('text') ? 'collapsed' : ''}`}
          >
            {/* Content */}
            <div className="property-row">
              <span className="property-label">Content</span>
              <div className="property-input">
                <textarea
                  value={clip.text.content}
                  onChange={(e) => updateText({ content: e.target.value })}
                  rows={3}
                />
              </div>
            </div>

            {/* Font Family */}
            <div className="property-row">
              <span className="property-label">Font</span>
              <div className="property-input">
                <select
                  value={clip.text.fontFamily}
                  onChange={(e) => updateText({ fontFamily: e.target.value })}
                >
                  {FONT_FAMILIES.map((font) => (
                    <option key={font} value={font}>
                      {font}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Font Size */}
            <div className="property-row">
              <span className="property-label">Size</span>
              <div className="property-input">
                <input
                  type="number"
                  min={8}
                  max={200}
                  value={clip.text.fontSize}
                  onChange={(e) =>
                    updateText({ fontSize: Math.max(8, parseInt(e.target.value) || 8) })
                  }
                />
              </div>
            </div>

            {/* Color */}
            <div className="property-row">
              <span className="property-label">Color</span>
              <div className="property-color">
                <input
                  type="color"
                  value={clip.text.color}
                  onChange={(e) => updateText({ color: e.target.value })}
                />
                <span className="property-color-value">{clip.text.color}</span>
              </div>
            </div>

            {/* Background Color */}
            <div className="property-row">
              <span className="property-label">Background</span>
              <div className="property-color">
                <input
                  type="color"
                  value={clip.text.backgroundColor}
                  onChange={(e) => updateText({ backgroundColor: e.target.value })}
                />
                <span className="property-color-value">{clip.text.backgroundColor}</span>
              </div>
            </div>

            {/* Bold / Italic */}
            <div className="property-row">
              <span className="property-label">Style</span>
              <div className="toggle-group">
                <button
                  className={`toggle-btn ${clip.text.bold ? 'active' : ''}`}
                  onClick={() => updateText({ bold: !clip.text!.bold })}
                >
                  <strong>B</strong>
                </button>
                <button
                  className={`toggle-btn ${clip.text.italic ? 'active' : ''}`}
                  onClick={() => updateText({ italic: !clip.text!.italic })}
                >
                  <em>I</em>
                </button>
              </div>
            </div>

            {/* Position */}
            <div className="property-row">
              <span className="property-label">Position X</span>
              <div className="property-input">
                <input
                  type="number"
                  value={clip.text.x}
                  onChange={(e) => updateText({ x: parseFloat(e.target.value) || 0 })}
                />
              </div>
            </div>
            <div className="property-row">
              <span className="property-label">Position Y</span>
              <div className="property-input">
                <input
                  type="number"
                  value={clip.text.y}
                  onChange={(e) => updateText({ y: parseFloat(e.target.value) || 0 })}
                />
              </div>
            </div>

            {/* Size */}
            <div className="property-row">
              <span className="property-label">Width</span>
              <div className="property-input">
                <input
                  type="number"
                  min={1}
                  value={clip.text.width}
                  onChange={(e) =>
                    updateText({ width: Math.max(1, parseFloat(e.target.value) || 1) })
                  }
                />
              </div>
            </div>
            <div className="property-row">
              <span className="property-label">Height</span>
              <div className="property-input">
                <input
                  type="number"
                  min={1}
                  value={clip.text.height}
                  onChange={(e) =>
                    updateText({ height: Math.max(1, parseFloat(e.target.value) || 1) })
                  }
                />
              </div>
            </div>

            {/* Animation */}
            <div className="property-row">
              <span className="property-label">Animation</span>
              <div className="property-input">
                <select
                  value={clip.text.animation.type}
                  onChange={(e) =>
                    updateTextAnimation({
                      type: e.target.value as TextAnimation['type'],
                    })
                  }
                >
                  {ANIMATION_TYPES.map((anim) => (
                    <option key={anim} value={anim}>
                      {anim === 'none'
                        ? 'None'
                        : anim.replace(/([A-Z])/g, ' $1').replace(/^./, (s) => s.toUpperCase())}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {clip.text.animation.type !== 'none' && (
              <>
                <div className="property-row">
                  <span className="property-label">Anim Duration</span>
                  <div className="property-slider-row">
                    <input
                      type="range"
                      min={0}
                      max={5}
                      step={0.1}
                      value={clip.text.animation.duration}
                      onChange={(e) =>
                        updateTextAnimation({ duration: parseFloat(e.target.value) })
                      }
                    />
                    <span className="property-slider-value">
                      {clip.text.animation.duration.toFixed(1)}s
                    </span>
                  </div>
                </div>
                <div className="property-row">
                  <span className="property-label">Anim Delay</span>
                  <div className="property-slider-row">
                    <input
                      type="range"
                      min={0}
                      max={5}
                      step={0.1}
                      value={clip.text.animation.delay}
                      onChange={(e) =>
                        updateTextAnimation({ delay: parseFloat(e.target.value) })
                      }
                    />
                    <span className="property-slider-value">
                      {clip.text.animation.delay.toFixed(1)}s
                    </span>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

// --------------- Effect Controls Sub-component ---------------

interface EffectControlsProps {
  effect: Effect;
  onChange: (property: string, value: number) => void;
}

const EffectControls: React.FC<EffectControlsProps> = ({ effect, onChange }) => {
  switch (effect.type) {
    case 'brightness':
    case 'contrast':
    case 'saturation':
      return (
        <div className="property-row">
          <span className="property-label">Value</span>
          <div className="property-slider-row">
            <input
              type="range"
              min={-100}
              max={100}
              step={1}
              value={effect.properties.value ?? 0}
              onChange={(e) => onChange('value', parseFloat(e.target.value))}
            />
            <span className="property-slider-value">
              {effect.properties.value ?? 0}
            </span>
          </div>
        </div>
      );

    case 'blur':
      return (
        <div className="property-row">
          <span className="property-label">Radius</span>
          <div className="property-slider-row">
            <input
              type="range"
              min={0}
              max={20}
              step={0.5}
              value={effect.properties.value ?? 0}
              onChange={(e) => onChange('value', parseFloat(e.target.value))}
            />
            <span className="property-slider-value">
              {(effect.properties.value ?? 0).toFixed(1)}
            </span>
          </div>
        </div>
      );

    case 'transform':
      return (
        <>
          <div className="property-row">
            <span className="property-label">Scale</span>
            <div className="property-slider-row">
              <input
                type="range"
                min={0.1}
                max={5}
                step={0.1}
                value={effect.properties.scale ?? 1}
                onChange={(e) => onChange('scale', parseFloat(e.target.value))}
              />
              <span className="property-slider-value">
                {(effect.properties.scale ?? 1).toFixed(1)}x
              </span>
            </div>
          </div>
          <div className="property-row">
            <span className="property-label">Rotation</span>
            <div className="property-slider-row">
              <input
                type="range"
                min={-360}
                max={360}
                step={1}
                value={effect.properties.rotation ?? 0}
                onChange={(e) => onChange('rotation', parseFloat(e.target.value))}
              />
              <span className="property-slider-value">
                {effect.properties.rotation ?? 0}°
              </span>
            </div>
          </div>
          <div className="property-row">
            <span className="property-label">X Position</span>
            <div className="property-input">
              <input
                type="number"
                value={effect.properties.x ?? 0}
                onChange={(e) => onChange('x', parseFloat(e.target.value) || 0)}
              />
            </div>
          </div>
          <div className="property-row">
            <span className="property-label">Y Position</span>
            <div className="property-input">
              <input
                type="number"
                value={effect.properties.y ?? 0}
                onChange={(e) => onChange('y', parseFloat(e.target.value) || 0)}
              />
            </div>
          </div>
        </>
      );

    case 'fadeIn':
    case 'fadeOut':
      return (
        <div className="property-row">
          <span className="property-label">Duration</span>
          <div className="property-slider-row">
            <input
              type="range"
              min={0}
              max={5}
              step={0.1}
              value={effect.properties.duration ?? 1}
              onChange={(e) => onChange('duration', parseFloat(e.target.value))}
            />
            <span className="property-slider-value">
              {(effect.properties.duration ?? 1).toFixed(1)}s
            </span>
          </div>
        </div>
      );

    default:
      return null;
  }
};

export default EffectsPanel;
