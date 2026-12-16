import React, { useEffect, useState } from 'react';
import {
  Bookmark,
  Check,
  Clock,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Layers,
  Palette,
  Radio,
  Trash2,
  Type,
  Upload,
} from 'lucide-react';
import { compressOverlayImage } from '../lib/imageOverlay';
import type { BroadcastOverlayConfig } from '../types';

interface BroadcastGraphicsPanelProps {
  overlay: BroadcastOverlayConfig;
  onChangeOverlay: (next: BroadcastOverlayConfig) => void;
  onSwitchToLive?: () => void;
}

interface SavedLowerThirdItem {
  id: string;
  label: string;
  config: Omit<BroadcastOverlayConfig, 'enabled'>;
  updatedAt: string;
}

const SAVED_TEMPLATES_KEY = 'finecast_lower_thirds_library_v1';

const BG_COLOR_PRESETS = [
  { label: 'Black', color: '#0A0C10' },
  { label: 'Blue', color: '#1D4ED8' },
  { label: 'Red', color: '#C90A24' },
  { label: 'Yellow', color: '#EAB308' },
  { label: 'Green', color: '#15803D' },
  { label: 'White', color: '#F8FAFC' },
];

const ACCENT_PRESETS = [
  { label: 'Red', color: '#C90A24' },
  { label: 'Blue', color: '#1D4ED8' },
  { label: 'Yellow', color: '#EAB308' },
  { label: 'Green', color: '#15803D' },
  { label: 'Black', color: '#111827' },
];

function loadSavedTemplates(): SavedLowerThirdItem[] {
  try {
    const raw = window.localStorage.getItem(SAVED_TEMPLATES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SavedLowerThirdItem[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function persistSavedTemplates(items: SavedLowerThirdItem[]) {
  try {
    window.localStorage.setItem(SAVED_TEMPLATES_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota issues
  }
}

export const BroadcastGraphicsPanel: React.FC<BroadcastGraphicsPanelProps> = ({
  overlay,
  onChangeOverlay,
  onSwitchToLive,
}) => {
  const [uploadErr, setUploadErr] = useState<string | null>(null);
  const [savedTemplates, setSavedTemplates] = useState<SavedLowerThirdItem[]>(() =>
    loadSavedTemplates(),
  );
  const [justSaved, setJustSaved] = useState(false);

  useEffect(() => {
    setSavedTemplates(loadSavedTemplates());
  }, []);

  const patch = (partial: Partial<BroadcastOverlayConfig>) => {
    onChangeOverlay({ ...overlay, ...partial });
  };

  const handleUploadImage = async (file: File, target: 'logo' | 'lowerThird') => {
    setUploadErr(null);
    try {
      const dataUrl = await compressOverlayImage(file, target === 'logo' ? 420 : 1280);
      if (target === 'logo') {
        patch({ logoDataUrl: dataUrl });
      } else {
        patch({ customLowerThirdUrl: dataUrl, useCustomLowerThird: true });
      }
    } catch {
      setUploadErr('Failed to process image. Use PNG, JPG, or WebP.');
    }
  };

  const handleSavePreset = () => {
    const titlePart = overlay.title.trim();
    const subPart = overlay.subtitle.trim();
    const tickerPart = overlay.runningText.trim();
    const label =
      titlePart ||
      subPart ||
      (tickerPart ? tickerPart.slice(0, 36) : 'Saved Lower Third');

    const { enabled: _ignored, ...restConfig } = overlay;
    const newItem: SavedLowerThirdItem = {
      id: `lt-${Date.now()}`,
      label,
      config: {
        ...restConfig,
        tickerBgColor: overlay.tickerBgColor || '#0A0C10',
        clockBgColor: overlay.clockBgColor || '#C90A24',
        cardBgColor: overlay.cardBgColor || '#0F1218',
        accentColor: overlay.accentColor || '#C90A24',
        topRightTag: overlay.topRightTag || '',
        topRightTagBgColor: overlay.topRightTagBgColor || '#C90A24',
      },
      updatedAt: new Date().toISOString(),
    };

    const next = [newItem, ...savedTemplates.slice(0, 14)];
    setSavedTemplates(next);
    persistSavedTemplates(next);
    setJustSaved(true);
    window.setTimeout(() => setJustSaved(false), 1800);
  };

  const handleLoadTemplate = (item: SavedLowerThirdItem, goLive: boolean) => {
    onChangeOverlay({
      ...overlay,
      ...item.config,
      enabled: goLive,
    });
    if (goLive && onSwitchToLive) {
      onSwitchToLive();
    }
  };

  const handleDeleteTemplate = (id: string) => {
    const next = savedTemplates.filter((item) => item.id !== id);
    setSavedTemplates(next);
    persistSavedTemplates(next);
  };

  const handleToggleLivePreview = () => {
    const nextEnabled = !overlay.enabled;
    patch({ enabled: nextEnabled });
    if (nextEnabled && onSwitchToLive) {
      onSwitchToLive();
    }
  };

  const currentTickerBg = overlay.tickerBgColor || '#0A0C10';
  const currentClockBg = overlay.clockBgColor || '#C90A24';
  const currentCardBg = overlay.cardBgColor || '#0F1218';
  const currentAccent = overlay.accentColor || '#C90A24';
  const currentTopRightTagBg = overlay.topRightTagBgColor || '#C90A24';

  return (
    <div className="space-y-3 text-xs">
      {/* Live Preview Switch Header */}
      <div className="flex items-center justify-between gap-2 rounded border border-[#242933] bg-[#15181F] p-3">
        <div>
          <p className="font-semibold text-white">Live Preview Graphics</p>
          <p className="text-[11px] text-[#94A3B8]">
            {overlay.enabled
              ? 'Active on Live Preview, Recording & Live Stream'
              : 'Auto-saved draft · Click Switch to Live to display'}
          </p>
        </div>
        <button
          type="button"
          onClick={handleToggleLivePreview}
          className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-bold text-white cursor-pointer transition-colors shrink-0 ${
            overlay.enabled
              ? 'bg-[#C90A24] hover:bg-[#E0102C]'
              : 'bg-[#6BAE45] hover:bg-[#7AC052]'
          }`}
        >
          {overlay.enabled ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
          <span>{overlay.enabled ? 'Turn OFF' : 'Switch to Live'}</span>
        </button>
      </div>

      {uploadErr && (
        <div className="rounded border border-red-500/40 bg-red-950/40 px-3 py-2 text-[11px] text-red-200">
          {uploadErr}
        </div>
      )}

      {/* Mode Selector: Built-in Editable vs Uploaded Lower-Third Design */}
      <div className="grid grid-cols-2 gap-1.5 rounded border border-[#242933] bg-[#0B0C0E] p-1">
        <button
          type="button"
          onClick={() => patch({ useCustomLowerThird: false })}
          className={`flex items-center justify-center gap-1.5 rounded py-1.5 text-[11px] font-semibold cursor-pointer ${
            !overlay.useCustomLowerThird
              ? 'bg-blue-600 text-white'
              : 'text-[#94A3B8] hover:text-white'
          }`}
        >
          <Type className="h-3.5 w-3.5" />
          <span>Title &amp; Text Builder</span>
        </button>

        <button
          type="button"
          onClick={() => patch({ useCustomLowerThird: true })}
          className={`flex items-center justify-center gap-1.5 rounded py-1.5 text-[11px] font-semibold cursor-pointer ${
            overlay.useCustomLowerThird
              ? 'bg-blue-600 text-white'
              : 'text-[#94A3B8] hover:text-white'
          }`}
        >
          <Layers className="h-3.5 w-3.5" />
          <span>Upload Lower Third</span>
        </button>
      </div>

      {/* Lower Third: Either Built-in Fields OR Custom Graphic Upload */}
      {!overlay.useCustomLowerThird ? (
        <div className="rounded border border-[#242933] bg-[#15181F] p-3 space-y-3">
          <div>
            <label className="block text-[11px] font-medium text-[#CBD5E1] mb-1">
              Main Title (Headline / Speaker Name)
            </label>
            <input
              type="text"
              value={overlay.title}
              onChange={(e) => patch({ title: e.target.value })}
              placeholder="e.g. SUNDAY LIVE SERVICE / PASTOR JOHN"
              className="w-full rounded border border-[#2C313C] bg-[#0B0C0E] px-2.5 py-1.5 text-xs text-[#F1F5F9]"
            />
          </div>

          <div>
            <label className="block text-[11px] font-medium text-[#CBD5E1] mb-1">
              Subtitle / Role / Topic
            </label>
            <input
              type="text"
              value={overlay.subtitle}
              onChange={(e) => patch({ subtitle: e.target.value })}
              placeholder="e.g. Live from Nairobi Studio"
              className="w-full rounded border border-[#2C313C] bg-[#0B0C0E] px-2.5 py-1.5 text-xs text-[#F1F5F9]"
            />
          </div>

          {/* Lower Third Card Background Color */}
          <div>
            <label className="block text-[11px] font-medium text-[#CBD5E1] mb-1">
              Title &amp; Subtitle Background Color
            </label>
            <div className="flex flex-wrap items-center gap-1.5">
              {BG_COLOR_PRESETS.map((preset) => (
                <button
                  key={`card-${preset.color}`}
                  type="button"
                  onClick={() => patch({ cardBgColor: preset.color })}
                  className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] font-medium cursor-pointer ${
                    currentCardBg.toUpperCase() === preset.color.toUpperCase()
                      ? 'border-white bg-[#1F242E] text-white'
                      : 'border-[#2C313C] bg-[#0B0C0E] text-[#94A3B8]'
                  }`}
                >
                  <span
                    className="h-2.5 w-2.5 rounded-full border border-white/20"
                    style={{ backgroundColor: preset.color }}
                  />
                  <span>{preset.label}</span>
                </button>
              ))}
              <label className="inline-flex items-center gap-1 rounded border border-[#2C313C] bg-[#0B0C0E] px-2 py-1 text-[10px] font-medium text-[#E2E8F0] cursor-pointer hover:border-blue-500">
                <Palette className="h-3 w-3 text-blue-400" />
                <span>Custom</span>
                <input
                  type="color"
                  value={currentCardBg}
                  onChange={(e) => patch({ cardBgColor: e.target.value })}
                  className="h-4 w-5 cursor-pointer border-0 bg-transparent p-0"
                  aria-label="Pick custom title background color"
                />
              </label>
            </div>
          </div>

          {/* Accent Stripe Color */}
          <div>
            <label className="block text-[11px] font-medium text-[#CBD5E1] mb-1">
              Lower Third Accent Stripe Color
            </label>
            <div className="flex flex-wrap items-center gap-1.5">
              {ACCENT_PRESETS.map((preset) => (
                <button
                  key={`acc-${preset.color}`}
                  type="button"
                  onClick={() => patch({ accentColor: preset.color })}
                  className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] font-medium cursor-pointer ${
                    currentAccent.toUpperCase() === preset.color.toUpperCase()
                      ? 'border-white bg-[#1F242E] text-white'
                      : 'border-[#2C313C] bg-[#0B0C0E] text-[#94A3B8]'
                  }`}
                >
                  <span
                    className="h-2.5 w-2.5 rounded-full border border-white/20"
                    style={{ backgroundColor: preset.color }}
                  />
                  <span>{preset.label}</span>
                </button>
              ))}
              <label className="inline-flex items-center gap-1 rounded border border-[#2C313C] bg-[#0B0C0E] px-2 py-1 text-[10px] font-medium text-[#E2E8F0] cursor-pointer hover:border-blue-500">
                <Palette className="h-3 w-3 text-blue-400" />
                <span>Custom</span>
                <input
                  type="color"
                  value={currentAccent}
                  onChange={(e) => patch({ accentColor: e.target.value })}
                  className="h-4 w-5 cursor-pointer border-0 bg-transparent p-0"
                  aria-label="Pick custom accent color"
                />
              </label>
            </div>
          </div>
        </div>
      ) : (
        <div className="rounded border border-[#242933] bg-[#15181F] p-3 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-white">Custom Lower-Third Design (PNG)</span>
            {overlay.customLowerThirdUrl && (
              <button
                type="button"
                onClick={() => patch({ customLowerThirdUrl: null })}
                className="inline-flex items-center gap-1 text-[11px] text-red-400 hover:text-red-300 cursor-pointer"
              >
                <Trash2 className="h-3 w-3" />
                <span>Remove</span>
              </button>
            )}
          </div>

          {overlay.customLowerThirdUrl ? (
            <div className="rounded border border-[#2C313C] bg-[#0B0C0E] p-2">
              <img
                src={overlay.customLowerThirdUrl}
                alt="Custom lower third preview"
                className="max-h-24 mx-auto object-contain"
              />
            </div>
          ) : (
            <label className="flex cursor-pointer flex-col items-center justify-center rounded border border-dashed border-[#343B48] bg-[#0B0C0E] p-4 text-center hover:border-blue-500">
              <Upload className="h-5 w-5 text-blue-400" />
              <span className="mt-1.5 font-medium text-[#F1F5F9]">
                Upload Lower-Third Graphic
              </span>
              <span className="mt-0.5 text-[10px] text-[#94A3B8]">
                Transparent PNG recommended — stays active across all camera switches
              </span>
              <input
                type="file"
                accept="image/png,image/webp,image/jpeg"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleUploadImage(file, 'lowerThird');
                }}
              />
            </label>
          )}
        </div>
      )}

      {/* Running Text Ticker, Background Color, Live Clock (Bottom-Left) & Logo (Top-Right) */}
      <div className="rounded border border-[#242933] bg-[#15181F] p-3 space-y-3">
        <div>
          <label className="block text-[11px] font-medium text-[#CBD5E1] mb-1">
            Running Text / News Ticker (Bottom Scroll)
          </label>
          <input
            type="text"
            value={overlay.runningText}
            onChange={(e) => patch({ runningText: e.target.value })}
            placeholder="e.g. WELCOME TO OUR LIVE BROADCAST • SEND YOUR COMMENTS LIVE ON FACEBOOK"
            className="w-full rounded border border-[#2C313C] bg-[#0B0C0E] px-2.5 py-1.5 text-xs text-[#F1F5F9]"
          />
        </div>

        {/* Running Text Background Color Options */}
        <div>
          <label className="block text-[11px] font-medium text-[#CBD5E1] mb-1">
            Running Text Background Color
          </label>
          <div className="flex flex-wrap items-center gap-1.5">
            {BG_COLOR_PRESETS.map((preset) => (
              <button
                key={`ticker-${preset.color}`}
                type="button"
                onClick={() => patch({ tickerBgColor: preset.color })}
                className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] font-medium cursor-pointer ${
                  currentTickerBg.toUpperCase() === preset.color.toUpperCase()
                    ? 'border-white bg-[#1F242E] text-white'
                    : 'border-[#2C313C] bg-[#0B0C0E] text-[#94A3B8]'
                }`}
              >
                <span
                  className="h-2.5 w-2.5 rounded-full border border-white/20"
                  style={{ backgroundColor: preset.color }}
                />
                <span>{preset.label}</span>
              </button>
            ))}
            <label className="inline-flex items-center gap-1 rounded border border-[#2C313C] bg-[#0B0C0E] px-2 py-1 text-[10px] font-medium text-[#E2E8F0] cursor-pointer hover:border-blue-500">
              <Palette className="h-3 w-3 text-blue-400" />
              <span>Pick Any</span>
              <input
                type="color"
                value={currentTickerBg}
                onChange={(e) => patch({ tickerBgColor: e.target.value })}
                className="h-4 w-5 cursor-pointer border-0 bg-transparent p-0"
                aria-label="Pick custom running text background color"
              />
            </label>
          </div>
        </div>

        {/* Time Box Background Color (Separate from Running Text) */}
        <div>
          <label className="block text-[11px] font-medium text-[#CBD5E1] mb-1">
            Time Background Color (Separate from Running Text)
          </label>
          <div className="flex flex-wrap items-center gap-1.5">
            {BG_COLOR_PRESETS.map((preset) => (
              <button
                key={`clock-${preset.color}`}
                type="button"
                onClick={() => patch({ clockBgColor: preset.color })}
                className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] font-medium cursor-pointer ${
                  currentClockBg.toUpperCase() === preset.color.toUpperCase()
                    ? 'border-white bg-[#1F242E] text-white'
                    : 'border-[#2C313C] bg-[#0B0C0E] text-[#94A3B8]'
                }`}
              >
                <span
                  className="h-2.5 w-2.5 rounded-full border border-white/20"
                  style={{ backgroundColor: preset.color }}
                />
                <span>{preset.label}</span>
              </button>
            ))}
            <label className="inline-flex items-center gap-1 rounded border border-[#2C313C] bg-[#0B0C0E] px-2 py-1 text-[10px] font-medium text-[#E2E8F0] cursor-pointer hover:border-blue-500">
              <Palette className="h-3 w-3 text-blue-400" />
              <span>Pick Any</span>
              <input
                type="color"
                value={currentClockBg}
                onChange={(e) => patch({ clockBgColor: e.target.value })}
                className="h-4 w-5 cursor-pointer border-0 bg-transparent p-0"
                aria-label="Pick custom time box background color"
              />
            </label>
          </div>
        </div>

        {/* Top-Left Corner Broadcast Text (e.g. LIVE, LIVE KAKAMEGA) */}
        <div className="border-t border-[#242933] pt-2.5 space-y-2">
          <div>
            <label className="block text-[11px] font-medium text-[#CBD5E1] mb-1">
              Top-Left Corner Text (e.g. LIVE, LIVE KAKAMEGA)
            </label>
            <input
              type="text"
              value={overlay.topRightTag || ''}
              onChange={(e) => patch({ topRightTag: e.target.value })}
              placeholder="e.g. LIVE or LIVE KAKAMEGA (leave empty to hide)"
              className="w-full rounded border border-[#2C313C] bg-[#0B0C0E] px-2.5 py-1.5 text-xs text-[#F1F5F9]"
            />
            <div className="mt-1.5 flex flex-wrap gap-1">
              {['LIVE', 'LIVE KAKAMEGA', 'LIVE NAIROBI', 'BREAKING'].map((quickTag) => (
                <button
                  key={quickTag}
                  type="button"
                  onClick={() => patch({ topRightTag: quickTag })}
                  className="rounded border border-[#2C313C] bg-[#0B0C0E] hover:border-blue-500 px-2 py-0.5 text-[10px] font-mono text-[#CBD5E1] cursor-pointer"
                >
                  {quickTag}
                </button>
              ))}
              {overlay.topRightTag && (
                <button
                  type="button"
                  onClick={() => patch({ topRightTag: '' })}
                  className="rounded border border-[#2C313C] bg-[#0B0C0E] hover:border-red-500 px-2 py-0.5 text-[10px] font-mono text-red-300 cursor-pointer"
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-[#CBD5E1] mb-1">
              Top-Left Tag Background Color
            </label>
            <div className="flex flex-wrap items-center gap-1.5">
              {BG_COLOR_PRESETS.map((preset) => (
                <button
                  key={`tag-${preset.color}`}
                  type="button"
                  onClick={() => patch({ topRightTagBgColor: preset.color })}
                  className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] font-medium cursor-pointer ${
                    currentTopRightTagBg.toUpperCase() === preset.color.toUpperCase()
                      ? 'border-white bg-[#1F242E] text-white'
                      : 'border-[#2C313C] bg-[#0B0C0E] text-[#94A3B8]'
                  }`}
                >
                  <span
                    className="h-2.5 w-2.5 rounded-full border border-white/20"
                    style={{ backgroundColor: preset.color }}
                  />
                  <span>{preset.label}</span>
                </button>
              ))}
              <label className="inline-flex items-center gap-1 rounded border border-[#2C313C] bg-[#0B0C0E] px-2 py-1 text-[10px] font-medium text-[#E2E8F0] cursor-pointer hover:border-blue-500">
                <Palette className="h-3 w-3 text-blue-400" />
                <span>Pick Any</span>
                <input
                  type="color"
                  value={currentTopRightTagBg}
                  onChange={(e) => patch({ topRightTagBgColor: e.target.value })}
                  className="h-4 w-5 cursor-pointer border-0 bg-transparent p-0"
                  aria-label="Pick custom top-right tag background color"
                />
              </label>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[#242933]">
          <button
            type="button"
            onClick={() => patch({ showClock: !overlay.showClock })}
            className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1.5 text-[11px] font-medium cursor-pointer ${
              overlay.showClock
                ? 'border-emerald-500/50 bg-emerald-950/30 text-emerald-300'
                : 'border-[#2C313C] bg-[#0B0C0E] text-[#94A3B8]'
            }`}
          >
            <Clock className="h-3.5 w-3.5" />
            <span>Time (Ticker Left): {overlay.showClock ? 'ON' : 'OFF'}</span>
          </button>

          <div className="flex items-center gap-2">
            {overlay.logoDataUrl && (
              <div className="flex items-center gap-1.5 rounded border border-[#2C313C] bg-[#0B0C0E] px-2 py-1">
                <img
                  src={overlay.logoDataUrl}
                  alt="Station logo"
                  className="h-4 w-4 object-contain"
                />
                <button
                  type="button"
                  onClick={() => patch({ logoDataUrl: null })}
                  className="text-red-400 hover:text-red-300 cursor-pointer"
                  title="Remove Logo"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            )}
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-[#2C313C] bg-[#0B0C0E] px-2.5 py-1.5 text-[11px] font-medium text-[#E2E8F0] hover:border-blue-500">
              <ImageIcon className="h-3.5 w-3.5 text-blue-400" />
              <span>{overlay.logoDataUrl ? 'Change Logo (Top-Right)' : 'Logo (Top-Right)'}</span>
              <input
                type="file"
                accept="image/png,image/webp,image/jpeg"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleUploadImage(file, 'logo');
                }}
              />
            </label>
          </div>
        </div>
      </div>

      {/* Primary Action Row: Save Preset + Switch to Live / Turn OFF */}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={handleSavePreset}
          className="flex items-center justify-center gap-1.5 rounded border border-[#343B48] bg-[#161920] hover:bg-[#1E232D] py-2.5 px-3 text-xs font-semibold text-white cursor-pointer transition-colors"
        >
          {justSaved ? (
            <>
              <Check className="h-4 w-4 text-emerald-400" />
              <span className="text-emerald-300">Saved!</span>
            </>
          ) : (
            <>
              <Bookmark className="h-3.5 w-3.5 text-blue-400" />
              <span>Save Lower Third</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={handleToggleLivePreview}
          className={`flex items-center justify-center gap-1.5 rounded py-2.5 px-3 text-xs font-bold text-white cursor-pointer transition-colors ${
            overlay.enabled
              ? 'bg-[#C90A24] hover:bg-[#E0102C]'
              : 'bg-[#6BAE45] hover:bg-[#7AC052]'
          }`}
        >
          <Radio className="h-3.5 w-3.5" />
          <span>{overlay.enabled ? 'Turn OFF Live Preview' : 'Switch to Live'}</span>
        </button>
      </div>

      {/* Saved Lower Thirds Library */}
      <div className="rounded border border-[#242933] bg-[#111318] p-3 space-y-2">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-white">Saved Lower Thirds</span>
          <span className="text-[10px] font-mono text-[#94A3B8]">
            Auto-saved across sessions
          </span>
        </div>

        {savedTemplates.length === 0 ? (
          <p className="text-[11px] text-[#94A3B8]">
            Type your Title, Subtitle &amp; Running Text above and click{' '}
            <strong className="text-[#CBD5E1]">Save Lower Third</strong> to keep reusable presets
            here for future broadcasts.
          </p>
        ) : (
          <div className="space-y-1.5 max-h-48 overflow-y-auto pr-0.5">
            {savedTemplates.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-2 rounded border border-[#262B35] bg-[#161920] px-2.5 py-2"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span
                      className="h-2.5 w-2.5 rounded-full shrink-0 border border-white/20"
                      style={{ backgroundColor: item.config.tickerBgColor || '#0A0C10' }}
                    />
                    <p className="truncate font-semibold text-white text-[11px]">{item.label}</p>
                  </div>
                  {(item.config.subtitle || item.config.runningText) && (
                    <p className="truncate text-[10px] text-[#94A3B8] mt-0.5">
                      {item.config.subtitle || item.config.runningText}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleLoadTemplate(item, false)}
                    className="rounded border border-[#343B48] bg-[#0B0C0E] px-2 py-1 text-[10px] font-semibold text-[#E2E8F0] hover:border-blue-500 cursor-pointer"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => handleLoadTemplate(item, true)}
                    className="rounded bg-[#6BAE45] hover:bg-[#7AC052] px-2 py-1 text-[10px] font-bold text-white cursor-pointer"
                  >
                    Live
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteTemplate(item.id)}
                    aria-label="Delete saved lower third"
                    className="rounded p-1 text-[#94A3B8] hover:text-red-400 cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
