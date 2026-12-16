import React, { useEffect, useState } from 'react';
import {
  Activity,
  Camera,
  Film,
  FileText,
  Image as ImageIcon,
  Layers,
  Mic,
  Pause,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Square,
  Trash2,
  Type,
  Upload,
  Video,
  X,
} from 'lucide-react';
import { authFetch } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { BroadcastGraphicsPanel } from './BroadcastGraphicsPanel';
import { PWAInstallButton } from './PWAInstallButton';
import { VideoConverterTool } from './VideoConverterTool';
import type {
  AppView,
  BroadcastOverlayConfig,
  ConnectedCameraInfo,
  MediaAsset,
  PlanCapabilities,
  ProductionScene,
  ProductionState,
} from '../types';

export type SettingsTab =
  | 'collection'
  | 'audio'
  | 'recording'
  | 'scenes'
  | 'media'
  | 'facebook'
  | 'notes'
  | 'performance'
  | 'graphics';

export interface PerformanceTelemetry {
  online: boolean;
  downlinkMbps: number | null;
  effectiveType: string;
  cpuCores: number;
  memoryUsedMb: number | null;
  fps: number;
  rttMs: number | null;
  packetLossPct: number | null;
}

interface SettingsDrawerProps {
  open: boolean;
  initialTab?: SettingsTab;
  onClose: () => void;
  roomCode: string;
  capabilities: PlanCapabilities;
  cameras: ConnectedCameraInfo[];
  cameraNames: Record<string, string>;
  onRenameCamera: (camKey: string, name: string) => void;
  cameraOrder: string[];
  onMoveCamera: (camKey: string, dir: -1 | 1) => void;
  productionLayout: 'single' | 'pip' | 'split';
  onChangeLayout: (layout: 'single' | 'pip' | 'split') => void;
  onDisconnectCamera: (clientId: string) => void;
  productionState: ProductionState;
  onUpdateProductionState: (patch: Partial<ProductionState>) => void;
  // Audio
  audioInputs: MediaDeviceInfo[];
  audioOutputs: MediaDeviceInfo[];
  selectedMicId: string;
  onSelectMic: (id: string) => void;
  selectedOutputId: string;
  onSelectOutput: (id: string) => void;
  monitorAudio: boolean;
  onToggleMonitorAudio: () => void;
  rawAudioMode: boolean;
  onToggleRawAudioMode: () => void;
  onRefreshAudioDevices?: () => void;
  // Recording
  recordingQuality: 'high' | 'standard' | 'low';
  onChangeRecordingQuality: (q: 'high' | 'standard' | 'low') => void;
  recordingResolution: '1080p' | '720p' | '480p';
  onChangeRecordingResolution: (r: '1080p' | '720p' | '480p') => void;
  recordingContainer: 'mp4' | 'webm';
  onChangeRecordingContainer: (c: 'mp4' | 'webm') => void;
  recordingFormat: string;
  onToggleRecord: () => void;
  // Scenes
  scenes: ProductionScene[];
  onSaveScenes: (scenes: ProductionScene[]) => void;
  onActivateScene: (scene: ProductionScene) => void;
  // Media
  mediaAssets: MediaAsset[];
  activeImageId: string | null;
  activeVideoId: string | null;
  mediaPlaying: boolean;
  mediaUploadError: string | null;
  onUploadMedia: (files: FileList) => void;
  onSendImageToPreview: (id: string) => void;
  onSendVideoToPreview: (id: string) => void;
  onDeleteMedia: (id: string) => void;
  onToggleMediaPlay: () => void;
  onStopMedia: () => void;
  // Notes
  notesText: string;
  onSaveNotes: (notes: string) => void;
  // Performance
  telemetry: PerformanceTelemetry;
  // Facebook Live
  fbStreamTitle: string;
  fbStreamDesc: string;
  fbResolution: '720p' | '1080p';
  onChangeFbTitle: (v: string) => void;
  onChangeFbDesc: (v: string) => void;
  onChangeFbRes: (v: '720p' | '1080p') => void;
  fbBroadcastStatus: 'idle' | 'starting' | 'live' | 'error';
  fbBroadcastError: string | null;
  onStartFacebookLive: () => void;
  onStopFacebookLive: () => void;
  onOpenFacebookModal?: () => void;
  // Broadcast Graphics / Lower Third
  overlayState?: BroadcastOverlayConfig;
  onChangeOverlay?: (next: BroadcastOverlayConfig) => void;
  onNavigate: (view: AppView) => void;
}

export const SettingsDrawer: React.FC<SettingsDrawerProps> = ({
  open,
  initialTab,
  onClose,
  roomCode,
  capabilities,
  cameras,
  cameraNames,
  onRenameCamera,
  cameraOrder,
  onMoveCamera,
  productionLayout,
  onChangeLayout,
  onDisconnectCamera,
  productionState,
  onUpdateProductionState,
  audioInputs,
  audioOutputs,
  selectedMicId,
  onSelectMic,
  selectedOutputId,
  onSelectOutput,
  monitorAudio,
  onToggleMonitorAudio,
  rawAudioMode,
  onToggleRawAudioMode,
  onRefreshAudioDevices,
  recordingQuality,
  onChangeRecordingQuality,
  recordingResolution,
  onChangeRecordingResolution,
  recordingContainer,
  onChangeRecordingContainer,
  recordingFormat,
  onToggleRecord,
  scenes,
  onSaveScenes,
  onActivateScene,
  mediaAssets,
  activeImageId,
  activeVideoId,
  mediaPlaying,
  mediaUploadError,
  onUploadMedia,
  onSendImageToPreview,
  onSendVideoToPreview,
  onDeleteMedia,
  onToggleMediaPlay,
  onStopMedia,
  notesText,
  onSaveNotes,
  telemetry,
  fbStreamTitle,
  fbStreamDesc,
  fbResolution,
  onChangeFbTitle,
  onChangeFbDesc,
  onChangeFbRes,
  fbBroadcastStatus,
  fbBroadcastError,
  onStartFacebookLive,
  onStopFacebookLive,
  onOpenFacebookModal,
  overlayState,
  onChangeOverlay,
  onNavigate,
}) => {
  const { firebaseUser, login } = useAuth();
  const [activeTab, setActiveTab] = useState<SettingsTab>(initialTab || 'collection');

  useEffect(() => {
    if (open && initialTab) {
      setActiveTab(initialTab);
    }
  }, [open, initialTab]);
  const [newSceneName, setNewSceneName] = useState('');
  const [newScenePrimary, setNewScenePrimary] = useState('cam1');
  const [newSceneLayout, setNewSceneLayout] = useState<'single' | 'pip' | 'split'>('single');
  const [notesDraft, setNotesDraft] = useState(notesText);
  const [notesSavedMsg, setNotesSavedMsg] = useState(false);

  // Facebook status state
  const [fbStatus, setFbStatus] = useState<{
    loading: boolean;
    appConfigured: boolean;
    planAllowed: boolean;
    connected: boolean;
    fbUserName: string | null;
    selectedPageId: string | null;
    selectedPageName: string | null;
    pages: Array<{ id: string; name: string; category?: string }>;
    error: string | null;
  }>({
    loading: false,
    appConfigured: false,
    planAllowed: false,
    connected: false,
    fbUserName: null,
    selectedPageId: null,
    selectedPageName: null,
    pages: [],
    error: null,
  });

  useEffect(() => {
    setNotesDraft(notesText);
  }, [notesText]);

  const loadFacebookStatus = async () => {
    if (!firebaseUser) return;
    setFbStatus((s) => ({ ...s, loading: true, error: null }));
    try {
      const res = await authFetch('/api/facebook/status');
      const data = (await res.json()) as {
        appConfigured?: boolean;
        planAllowed?: boolean;
        connected?: boolean;
        fbUserName?: string | null;
        selectedPageId?: string | null;
        selectedPageName?: string | null;
        pages?: Array<{ id: string; name: string; category?: string }>;
        error?: string;
      };
      if (!res.ok) {
        setFbStatus((s) => ({ ...s, loading: false, error: data.error || 'Failed to check Facebook' }));
        return;
      }
      setFbStatus({
        loading: false,
        appConfigured: Boolean(data.appConfigured),
        planAllowed: Boolean(data.planAllowed),
        connected: Boolean(data.connected),
        fbUserName: data.fbUserName || null,
        selectedPageId: data.selectedPageId || null,
        selectedPageName: data.selectedPageName || null,
        pages: data.pages || [],
        error: null,
      });
    } catch {
      setFbStatus((s) => ({ ...s, loading: false, error: 'Network error loading Facebook status' }));
    }
  };

  useEffect(() => {
    if (open && activeTab === 'facebook' && firebaseUser) {
      void loadFacebookStatus();
    }
  }, [open, activeTab, firebaseUser]);

  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (e.origin !== window.location.origin) return;
      if (e.data?.type === 'fb_oauth_success') {
        void loadFacebookStatus();
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, []);

  const handleConnectFacebook = async () => {
    try {
      const res = await authFetch('/api/facebook/oauth/url');
      const data = (await res.json()) as { url?: string; error?: string };
      if (!res.ok || !data.url) {
        setFbStatus((s) => ({ ...s, error: data.error || 'Unable to launch Facebook login' }));
        return;
      }
      const link = document.createElement('a');
      link.href = data.url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.click();
    } catch {
      setFbStatus((s) => ({ ...s, error: 'Failed to open Facebook OAuth dialog.' }));
    }
  };

  const handleSelectPage = async (pageId: string) => {
    const res = await authFetch('/api/facebook/page', {
      method: 'POST',
      body: JSON.stringify({ pageId }),
    });
    if (res.ok) {
      await loadFacebookStatus();
    }
  };

  const handleDisconnectFacebook = async () => {
    await authFetch('/api/facebook/disconnect', { method: 'DELETE' });
    await loadFacebookStatus();
  };

  if (!open) return null;

  const navItems: Array<{ id: SettingsTab; label: string; icon: React.ReactNode }> = [
    { id: 'collection', label: 'A. Production Collection', icon: <Camera className="h-3.5 w-3.5" /> },
    { id: 'audio', label: 'B. Audio Options', icon: <Mic className="h-3.5 w-3.5" /> },
    { id: 'recording', label: 'C. Recording Options', icon: <Video className="h-3.5 w-3.5" /> },
    { id: 'scenes', label: 'D. Scene Options', icon: <Layers className="h-3.5 w-3.5" /> },
    { id: 'media', label: 'E. Media Playback', icon: <Film className="h-3.5 w-3.5" /> },
    { id: 'facebook', label: 'F. Live Streaming', icon: <Radio className="h-3.5 w-3.5" /> },
    { id: 'notes', label: 'G. Notes', icon: <FileText className="h-3.5 w-3.5" /> },
    { id: 'performance', label: 'H. Performance', icon: <Activity className="h-3.5 w-3.5" /> },
    { id: 'graphics', label: 'I. Lower Third & GFX', icon: <Type className="h-3.5 w-3.5" /> },
  ];

  const remainingRecSeconds =
    capabilities.maxRecordingSeconds === null
      ? null
      : Math.max(0, capabilities.maxRecordingSeconds - productionState.recordingSeconds);

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="absolute inset-0 z-50 flex justify-end bg-black/75"
    >
      <div className="flex h-full max-h-full w-full max-w-[780px] flex-col border-l border-[#2A2E37] bg-[#111318] text-[#F1F5F9] shadow-2xl overflow-hidden">
        {/* Drawer Header */}
        <div className="shrink-0 flex items-center justify-between border-b border-[#22262E] bg-[#161920] px-5 py-3">
          <div>
            <h2 className="font-display text-sm font-bold tracking-wide text-[#F1F5F9]">
              PRODUCTION SETTINGS
            </h2>
            <p className="font-mono text-[11px] text-[#94A3B8]">
              Room {roomCode} · Plan: {capabilities.plan.toUpperCase()}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <PWAInstallButton variant="menu" label="Install App" />
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1 rounded border border-[#2C313C] bg-[#1B1F27] px-2.5 py-1 text-xs text-[#CBD5E1] hover:text-white cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
              <span>Close</span>
            </button>
          </div>
        </div>

        <div className="flex flex-1 min-h-0 overflow-hidden flex-col sm:flex-row">
          {/* Side Section List (CoStream-style vertical settings menu) */}
          <aside className="w-full sm:w-56 shrink-0 border-b sm:border-b-0 sm:border-r border-[#22262E] bg-[#13161C] overflow-x-auto sm:overflow-y-auto p-2 flex sm:flex-col gap-1">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex items-center gap-2 rounded px-3 py-2 text-left text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  activeTab === item.id
                    ? 'bg-blue-600 text-white'
                    : 'text-[#94A3B8] hover:bg-[#1B1F27] hover:text-[#F1F5F9]'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            ))}
          </aside>

          {/* Active Section Controls */}
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-5 space-y-5 text-xs">
            {/* A. Production Collection */}
            {activeTab === 'collection' && (
              <div className="space-y-5">
                <div>
                  <h3 className="font-display text-sm font-semibold text-[#F1F5F9]">
                    Production Layout &amp; Source Selection
                  </h3>
                  <div className="mt-2.5 grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'single', label: 'Single Camera' },
                        { id: 'pip', label: 'Picture-in-Picture' },
                        { id: 'split', label: 'Split Screen 50/50' },
                      ] as const
                    ).map((l) => (
                      <button
                        key={l.id}
                        type="button"
                        onClick={() => onChangeLayout(l.id)}
                        className={`rounded border px-3 py-2 text-xs font-medium cursor-pointer ${
                          productionLayout === l.id
                            ? 'border-blue-500 bg-blue-600/20 text-white'
                            : 'border-[#282D37] bg-[#161920] text-[#94A3B8]'
                        }`}
                      >
                        {l.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <h3 className="font-display text-sm font-semibold text-[#F1F5F9]">
                    Camera Management &amp; Arrangement
                  </h3>
                  <p className="mt-1 text-[#94A3B8]">
                    Rename camera angles, reorder slot arrangement, or disconnect active devices.
                  </p>
                  <div className="mt-3 space-y-2.5">
                    {cameraOrder.map((camKey, idx) => {
                      const slotNum = Number(camKey.replace('cam', ''));
                      const connectedCam = cameras.find((c) => c.slot === slotNum);
                      const isLocked = slotNum > capabilities.maxCameras;
                      return (
                        <div
                          key={camKey}
                          className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#242933] bg-[#15181F] p-3"
                        >
                          <div className="flex items-center gap-2 flex-1 min-w-[180px]">
                            <span
                              className={`font-mono text-[11px] font-semibold ${
                                connectedCam
                                  ? 'text-emerald-400'
                                  : isLocked
                                    ? 'text-amber-400'
                                    : 'text-[#64748B]'
                              }`}
                            >
                              {camKey.toUpperCase()}
                            </span>
                            <input
                              type="text"
                              value={cameraNames[camKey] || `Camera ${slotNum}`}
                              onChange={(e) => onRenameCamera(camKey, e.target.value)}
                              className="flex-1 rounded border border-[#2C313C] bg-[#0B0C0E] px-2.5 py-1 text-xs text-[#F1F5F9]"
                            />
                          </div>

                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => onMoveCamera(camKey, -1)}
                              className="rounded border border-[#2C313C] px-2 py-1 text-[11px] text-[#CBD5E1] disabled:opacity-30 cursor-pointer"
                            >
                              Up
                            </button>
                            <button
                              type="button"
                              disabled={idx === cameraOrder.length - 1}
                              onClick={() => onMoveCamera(camKey, 1)}
                              className="rounded border border-[#2C313C] px-2 py-1 text-[11px] text-[#CBD5E1] disabled:opacity-30 cursor-pointer"
                            >
                              Down
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateProductionState({ previewSource: camKey })
                              }
                              className="rounded bg-emerald-600/20 border border-emerald-500/40 px-2 py-1 text-[11px] text-emerald-300 cursor-pointer"
                            >
                              Preview
                            </button>
                            {connectedCam && (
                              <button
                                type="button"
                                onClick={() => onDisconnectCamera(connectedCam.clientId)}
                                className="rounded bg-red-600/20 border border-red-500/40 px-2 py-1 text-[11px] text-red-300 cursor-pointer"
                              >
                                Drop
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* B. Audio Options */}
            {activeTab === 'audio' && (
              <div className="space-y-5">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="block font-semibold text-[#E2E8F0]">
                        Producer Mic / Mixer / Soundcard
                      </label>
                      {onRefreshAudioDevices && (
                        <button
                          type="button"
                          onClick={onRefreshAudioDevices}
                          className="inline-flex items-center gap-1 text-[11px] text-blue-400 hover:text-blue-300 cursor-pointer"
                        >
                          <RefreshCw className="h-3 w-3" />
                          <span>Scan</span>
                        </button>
                      )}
                    </div>
                    <select
                      value={selectedMicId}
                      onChange={(e) => onSelectMic(e.target.value)}
                      className="w-full rounded border border-[#2C313C] bg-[#0B0C0E] px-3 py-2 text-xs text-[#F1F5F9]"
                    >
                      <option value="">Default Device Audio / Soundcard</option>
                      {audioInputs.map((d) => (
                        <option key={d.deviceId} value={d.deviceId}>
                          {d.label || `Audio Input (${d.deviceId.slice(0, 6)})`}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block font-semibold text-[#E2E8F0] mb-1.5">
                      Headphone Monitoring Output
                    </label>
                    <select
                      value={selectedOutputId}
                      onChange={(e) => onSelectOutput(e.target.value)}
                      className="w-full rounded border border-[#2C313C] bg-[#0B0C0E] px-3 py-2 text-xs text-[#F1F5F9]"
                    >
                      <option value="">Default Headphones / Output</option>
                      {audioOutputs.map((d) => (
                        <option key={d.deviceId} value={d.deviceId}>
                          {d.label || `Output (${d.deviceId.slice(0, 6)})`}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Original / Raw Mixer Audio Mode */}
                <div className="flex flex-wrap items-center justify-between gap-3 rounded border border-[#242933] bg-[#15181F] p-3">
                  <div className="flex-1 min-w-[200px]">
                    <p className="font-semibold text-[#F1F5F9]">
                      Original Audio (Mixer / Soundcard Mode)
                    </p>
                    <p className="text-[#94A3B8]">
                      Sends pure original audio without phone speakerphone DSP (disables echo
                      cancellation, noise suppression &amp; auto-gain so mixers and soundcards
                      sound crisp).
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onToggleRawAudioMode}
                    className={`rounded px-3.5 py-1.5 text-xs font-semibold cursor-pointer ${
                      rawAudioMode
                        ? 'bg-emerald-600 text-white'
                        : 'border border-[#2C313C] bg-[#1B1F27] text-[#94A3B8]'
                    }`}
                  >
                    {rawAudioMode ? 'ORIGINAL / MIXER' : 'VOICE ECHO-CANCEL'}
                  </button>
                </div>

                <div className="rounded border border-[#242933] bg-[#15181F] p-3 space-y-2.5">
                  <div>
                    <p className="font-semibold text-[#F1F5F9]">
                      Audio Source (Camera Mic, Mixer / Line-In, or AFV)
                    </p>
                    <p className="text-[#94A3B8]">
                      Pick <strong>Mixer / Line-In</strong> for an external mixer or USB soundcard
                      plugged into this Producer device, choose a single camera, or keep{' '}
                      <strong>AFV</strong> (Audio Follow Video).
                    </p>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'afv', label: 'AFV (Follow Video)' },
                        { id: 'producer_mic', label: 'Mixer / Line-In' },
                        { id: 'cam1', label: `${cameraNames['cam1'] || 'Cam 1'} Audio` },
                        { id: 'cam2', label: `${cameraNames['cam2'] || 'Cam 2'} Audio` },
                        { id: 'cam3', label: `${cameraNames['cam3'] || 'Cam 3'} Audio` },
                        { id: 'cam4', label: `${cameraNames['cam4'] || 'Cam 4'} Audio` },
                        { id: 'mix', label: 'Mix All Cams' },
                      ] as const
                    ).map((opt) => {
                      const currentMode =
                        productionState.audioSourceMode || (productionState.afv ? 'afv' : 'mix');
                      const selected = currentMode === opt.id;
                      const slotNum = opt.id.startsWith('cam') ? Number(opt.id.replace('cam', '')) : null;
                      const camConnected =
                        slotNum !== null && cameras.some((c) => c.slot === slotNum);
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() =>
                            onUpdateProductionState({
                              audioSourceMode: opt.id,
                              afv: opt.id === 'afv',
                            })
                          }
                          className={`flex items-center justify-between gap-2 rounded border px-2.5 py-2 text-left text-[11px] font-semibold cursor-pointer transition-colors ${
                            selected
                              ? 'border-emerald-500 bg-emerald-600/20 text-emerald-200'
                              : 'border-[#2C313C] bg-[#0B0C0E] text-[#CBD5E1] hover:border-[#4B5563]'
                          }`}
                        >
                          <span className="truncate">{opt.label}</span>
                          {slotNum !== null && (
                            <span
                              className={`h-2 w-2 shrink-0 rounded-full ${
                                camConnected ? 'bg-emerald-400' : 'bg-[#475569]'
                              }`}
                              title={camConnected ? 'Connected' : 'Waiting'}
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 rounded border border-[#242933] bg-[#15181F] p-3">
                  <div>
                    <p className="font-semibold text-[#F1F5F9]">AFV (Audio Follow Video)</p>
                    <p className="text-[#94A3B8]">
                      AFV automatically switches microphone to whichever camera is Live on Program.
                      Turn OFF or select Mixer / Line-In to keep external mixer audio steady across
                      camera cuts.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const nextAfv = !productionState.afv;
                      onUpdateProductionState({
                        afv: nextAfv,
                        audioSourceMode: nextAfv ? 'afv' : 'mix',
                      });
                    }}
                    className={`rounded px-3.5 py-1.5 text-xs font-semibold cursor-pointer ${
                      productionState.afv
                        ? 'bg-emerald-600 text-white'
                        : 'border border-[#2C313C] bg-[#1B1F27] text-[#94A3B8]'
                    }`}
                  >
                    {productionState.afv ? 'AFV ON' : 'AFV OFF'}
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 rounded border border-[#242933] bg-[#15181F] p-3">
                  <div>
                    <p className="font-semibold text-[#F1F5F9]">Local Speaker / Headphone Monitor</p>
                    <p className="text-[#94A3B8]">
                      Kept OFF (MUTED LOCALLY) by default so your device speaker stays quiet. Turn
                      ON only when monitoring with headphones.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onToggleMonitorAudio}
                    className={`rounded px-3.5 py-1.5 text-xs font-semibold cursor-pointer ${
                      monitorAudio
                        ? 'bg-blue-600 text-white'
                        : 'border border-[#2C313C] bg-[#1B1F27] text-[#94A3B8]'
                    }`}
                  >
                    {monitorAudio ? 'HEADPHONES ON' : 'SPEAKER MUTED'}
                  </button>
                </div>

                <div className="space-y-3 rounded border border-[#242933] bg-[#15181F] p-4">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-[#F1F5F9]">Master Program Volume</span>
                    <span className="font-mono text-emerald-400">{productionState.masterVolume}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={productionState.masterVolume}
                    onChange={(e) =>
                      onUpdateProductionState({ masterVolume: Number(e.target.value) })
                    }
                    className="w-full accent-blue-500"
                  />

                  {[...cameraOrder, 'producer_mic'].map((camKey) => {
                    const vol = productionState.cameraVolumes[camKey] ?? 85;
                    const muted = productionState.cameraMutes[camKey] ?? false;
                    return (
                      <div key={camKey} className="pt-2 border-t border-[#22262E]">
                        <div className="flex items-center justify-between mb-1">
                          <span className="text-[#CBD5E1]">
                            {camKey === 'producer_mic'
                              ? 'Mixer / Line-In (Producer)'
                              : cameraNames[camKey] || camKey.toUpperCase()}
                          </span>
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-[#94A3B8]">{vol}%</span>
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateProductionState({
                                  cameraMutes: {
                                    ...productionState.cameraMutes,
                                    [camKey]: !muted,
                                  },
                                })
                              }
                              className={`rounded px-2 py-0.5 text-[10px] font-semibold cursor-pointer ${
                                muted ? 'bg-red-600 text-white' : 'bg-[#22262E] text-[#CBD5E1]'
                              }`}
                            >
                              {muted ? 'MUTED' : 'LIVE'}
                            </button>
                          </div>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          value={vol}
                          onChange={(e) =>
                            onUpdateProductionState({
                              cameraVolumes: {
                                ...productionState.cameraVolumes,
                                [camKey]: Number(e.target.value),
                              },
                            })
                          }
                          className="w-full accent-emerald-500"
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* C. Recording Options */}
            {activeTab === 'recording' && (
              <div className="space-y-5">
                <div className="rounded border border-[#242933] bg-[#15181F] p-4 flex items-center justify-between">
                  <div>
                    <p className="font-semibold text-[#F1F5F9]">Program Recorder</p>
                    <p className="mt-1 font-mono text-[#94A3B8]">
                      Elapsed: {Math.floor(productionState.recordingSeconds / 60)}:
                      {String(productionState.recordingSeconds % 60).padStart(2, '0')} · Remaining:{' '}
                      {remainingRecSeconds === null
                        ? 'Unlimited (Lifetime)'
                        : `${Math.floor(remainingRecSeconds / 60)}m ${remainingRecSeconds % 60}s`}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onToggleRecord}
                    className={`rounded px-4 py-2 text-xs font-bold text-white cursor-pointer ${
                      productionState.isRecording
                        ? 'bg-red-600 hover:bg-red-500'
                        : 'bg-blue-600 hover:bg-blue-500'
                    }`}
                  >
                    {productionState.isRecording ? 'STOP RECORDING' : 'START RECORDING'}
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="block font-semibold text-[#E2E8F0] mb-1.5">
                      Recording Quality (Bitrate)
                    </label>
                    <select
                      value={recordingQuality}
                      onChange={(e) =>
                        onChangeRecordingQuality(e.target.value as 'high' | 'standard' | 'low')
                      }
                      className="w-full rounded border border-[#2C313C] bg-[#0B0C0E] px-3 py-2 text-xs text-[#F1F5F9]"
                    >
                      <option value="high">High Broadcast (6.0 Mbps)</option>
                      <option value="standard">Standard Studio (3.0 Mbps)</option>
                      <option value="low">Compact Data Saver (1.5 Mbps)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block font-semibold text-[#E2E8F0] mb-1.5">
                      Canvas Recording Resolution
                    </label>
                    <select
                      value={recordingResolution}
                      onChange={(e) =>
                        onChangeRecordingResolution(e.target.value as '1080p' | '720p' | '480p')
                      }
                      className="w-full rounded border border-[#2C313C] bg-[#0B0C0E] px-3 py-2 text-xs text-[#F1F5F9]"
                    >
                      <option value="1080p">1080p Full HD (1920x1080)</option>
                      <option value="720p">720p HD (1280x720)</option>
                      <option value="480p">480p SD (854x480)</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-[#E2E8F0] mb-1.5">
                    Saved Video File Format
                  </label>
                  <select
                    value={recordingContainer}
                    onChange={(e) =>
                      onChangeRecordingContainer(e.target.value as 'mp4' | 'webm')
                    }
                    className="w-full rounded border border-[#2C313C] bg-[#0B0C0E] px-3 py-2 text-xs text-[#F1F5F9]"
                  >
                    <option value="mp4">
                      MP4 (H.264 + AAC — Recommended for WhatsApp, Social &amp; Gallery)
                    </option>
                    <option value="webm">WebM (Instant Browser Save — Raw Capture)</option>
                  </select>
                </div>

                <div className="rounded border border-[#242933] bg-[#15181F] p-4 space-y-2">
                  <div className="flex justify-between">
                    <span className="text-[#94A3B8]">Capture Codec</span>
                    <span className="font-mono text-[#F1F5F9]">{recordingFormat}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#94A3B8]">Download File Format</span>
                    <span className="font-mono text-emerald-400">
                      {recordingContainer === 'mp4'
                        ? 'Universal .mp4 (H.264 + AAC)'
                        : 'Local .webm (Instant)'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#94A3B8]">Subscription Limit</span>
                    <span className="font-mono text-emerald-400">
                      {capabilities.maxRecordingSeconds === null
                        ? 'Unlimited'
                        : `${capabilities.maxRecordingSeconds / 60} Minutes (${capabilities.plan.toUpperCase()})`}
                    </span>
                  </div>
                </div>

                <VideoConverterTool compact />
              </div>
            )}

            {/* D. Scene Options */}
            {activeTab === 'scenes' && (
              <div className="space-y-5">
                <div className="rounded border border-[#242933] bg-[#15181F] p-4 space-y-3">
                  <h3 className="font-display text-sm font-semibold text-[#F1F5F9]">
                    Create Production Scene
                  </h3>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <input
                      type="text"
                      value={newSceneName}
                      onChange={(e) => setNewSceneName(e.target.value)}
                      placeholder="Scene name (e.g. Wide + Host)"
                      className="rounded border border-[#2C313C] bg-[#0B0C0E] px-2.5 py-1.5 text-xs text-[#F1F5F9]"
                    />
                    <select
                      value={newScenePrimary}
                      onChange={(e) => setNewScenePrimary(e.target.value)}
                      className="rounded border border-[#2C313C] bg-[#0B0C0E] px-2.5 py-1.5 text-xs text-[#F1F5F9]"
                    >
                      {cameraOrder.map((camKey) => (
                        <option key={camKey} value={camKey}>
                          {cameraNames[camKey] || camKey.toUpperCase()}
                        </option>
                      ))}
                      <option value="media1">Media 1</option>
                      <option value="media2">Media 2</option>
                    </select>
                    <select
                      value={newSceneLayout}
                      onChange={(e) =>
                        setNewSceneLayout(e.target.value as 'single' | 'pip' | 'split')
                      }
                      className="rounded border border-[#2C313C] bg-[#0B0C0E] px-2.5 py-1.5 text-xs text-[#F1F5F9]"
                    >
                      <option value="single">Single Fullscreen</option>
                      <option value="pip">Picture-in-Picture</option>
                      <option value="split">Split 50/50</option>
                    </select>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const name = newSceneName.trim() || `Scene ${scenes.length + 1}`;
                      const next: ProductionScene[] = [
                        ...scenes,
                        {
                          id: crypto.randomUUID(),
                          name,
                          layout: newSceneLayout,
                          primarySource: newScenePrimary,
                          secondarySource: 'cam2',
                        },
                      ];
                      onSaveScenes(next);
                      setNewSceneName('');
                    }}
                    className="inline-flex items-center gap-1.5 rounded bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-500 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Save Scene</span>
                  </button>
                </div>

                <div className="space-y-2">
                  {scenes.map((sc) => (
                    <div
                      key={sc.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#242933] bg-[#15181F] p-3"
                    >
                      <div className="flex items-center gap-2 flex-1">
                        <input
                          type="text"
                          value={sc.name}
                          onChange={(e) => {
                            const next = scenes.map((item) =>
                              item.id === sc.id ? { ...item, name: e.target.value } : item,
                            );
                            onSaveScenes(next);
                          }}
                          className="rounded border border-[#2C313C] bg-[#0B0C0E] px-2.5 py-1 text-xs text-[#F1F5F9]"
                        />
                        <span className="font-mono text-[11px] text-[#94A3B8]">
                          {sc.layout.toUpperCase()} · {sc.primarySource.toUpperCase()}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onActivateScene(sc)}
                          className="rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer"
                        >
                          Switch Scene
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onSaveScenes(scenes.filter((item) => item.id !== sc.id))
                          }
                          className="rounded border border-[#2C313C] p-1 text-red-400 hover:bg-red-950/50 cursor-pointer"
                          title="Delete scene"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* E. Media Playback */}
            {activeTab === 'media' && (() => {
              const imageAssets = mediaAssets.filter((a) => a.type === 'image');
              const videoAssets = mediaAssets.filter((a) => a.type === 'video');
              const formatDur = (sec?: number) => {
                if (typeof sec !== 'number' || !Number.isFinite(sec)) return 'Video';
                const m = Math.floor(sec / 60);
                const s = sec % 60;
                return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
              };
              return (
                <div className="space-y-5">
                  <label className="flex cursor-pointer flex-col items-center justify-center rounded border border-dashed border-[#343B48] bg-[#15181F] p-5 text-center hover:border-blue-500">
                    <Upload className="h-6 w-6 text-blue-400" />
                    <span className="mt-2 font-semibold text-[#F1F5F9]">
                      Upload Images, Animated GIFs, or Videos
                    </span>
                    <span className="mt-1 text-[11px] text-[#94A3B8]">
                      PNG / JPG / WebP / GIF standby displays &amp; MP4 / WebM video clips (Max video length: 3:30)
                    </span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif,video/*"
                      multiple
                      className="hidden"
                      onChange={(e) => {
                        if (e.target.files && e.target.files.length > 0) {
                          onUploadMedia(e.target.files);
                          e.target.value = '';
                        }
                      }}
                    />
                  </label>

                  {mediaUploadError && (
                    <div className="rounded border border-red-500/50 bg-red-950/40 px-3 py-2 text-xs text-red-200">
                      {mediaUploadError}
                    </div>
                  )}

                  {/* Media 1 (Images & GIFs) */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-[#F1F5F9]">
                        <ImageIcon className="h-3.5 w-3.5 text-emerald-400" />
                        <span>Media 1 — Images &amp; GIFs (Display when cameras wait)</span>
                      </span>
                      <span className="font-mono text-[10px] text-[#94A3B8]">
                        {imageAssets.length} uploaded
                      </span>
                    </div>
                    {imageAssets.length === 0 ? (
                      <p className="rounded border border-[#242933] bg-[#15181F] p-3 text-center text-[#64748B]">
                        No items in Media 1 yet. Upload a PNG, JPG, or GIF above.
                      </p>
                    ) : (
                      imageAssets.map((asset) => {
                        const isStaged = asset.id === activeImageId;
                        const isInPreview =
                          isStaged && productionState.previewSource === 'media1';
                        const isGif =
                          asset.mimeType === 'image/gif' || /\.gif$/i.test(asset.name);
                        return (
                          <div
                            key={asset.id}
                            className={`flex items-center justify-between gap-2 rounded border p-2.5 ${
                              isStaged
                                ? 'border-emerald-500/60 bg-emerald-950/20'
                                : 'border-[#242933] bg-[#15181F]'
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <img
                                src={asset.url}
                                alt={asset.name}
                                className="h-10 w-14 rounded border border-[#2C313C] bg-black object-contain shrink-0"
                              />
                              <div className="min-w-0">
                                <p className="font-medium text-[#F1F5F9] truncate">{asset.name}</p>
                                <p className="font-mono text-[10px] uppercase text-[#94A3B8]">
                                  {isGif ? 'GIF' : 'STATIC'} {isStaged ? '· STAGED IN MEDIA 1' : ''}
                                </p>
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => onSendImageToPreview(asset.id)}
                                className={`rounded px-2.5 py-1.5 text-[11px] font-semibold cursor-pointer ${
                                  isInPreview
                                    ? 'bg-emerald-600 text-white'
                                    : 'bg-emerald-600/20 border border-emerald-500/40 text-emerald-300 hover:bg-emerald-600/30'
                                }`}
                              >
                                {isInPreview ? 'In Preview' : 'Send to Preview'}
                              </button>
                              <button
                                type="button"
                                onClick={() => onDeleteMedia(asset.id)}
                                className="rounded border border-[#2C313C] p-1.5 text-red-400 hover:bg-red-950/40 cursor-pointer"
                                title="Remove item"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>

                  {/* Media 2 (Videos Max 3:30) */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-[#F1F5F9]">
                        <Film className="h-3.5 w-3.5 text-blue-400" />
                        <span>Media 2 — Video Clips (Max 03:30)</span>
                      </span>
                      <span className="font-mono text-[10px] text-[#94A3B8]">
                        {videoAssets.length} uploaded
                      </span>
                    </div>
                    {videoAssets.length === 0 ? (
                      <p className="rounded border border-[#242933] bg-[#15181F] p-3 text-center text-[#64748B]">
                        No items in Media 2 yet (max 3 minutes 30 seconds).
                      </p>
                    ) : (
                      videoAssets.map((asset) => {
                        const isStaged = asset.id === activeVideoId;
                        const isInPreview =
                          isStaged && productionState.previewSource === 'media2';
                        return (
                          <div
                            key={asset.id}
                            className={`flex items-center justify-between gap-2 rounded border p-2.5 ${
                              isStaged
                                ? 'border-blue-500/60 bg-blue-950/20'
                                : 'border-[#242933] bg-[#15181F]'
                            }`}
                          >
                            <div className="min-w-0">
                              <p className="font-medium text-[#F1F5F9] truncate">{asset.name}</p>
                              <p className="font-mono text-[10px] uppercase text-[#94A3B8]">
                                {formatDur(asset.durationSeconds)} / 03:30 MAX{' '}
                                {isStaged ? '· STAGED IN MEDIA 2' : ''}
                              </p>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => onSendVideoToPreview(asset.id)}
                                className={`rounded px-2.5 py-1.5 text-[11px] font-semibold cursor-pointer ${
                                  isInPreview
                                    ? 'bg-emerald-600 text-white'
                                    : 'bg-emerald-600/20 border border-emerald-500/40 text-emerald-300 hover:bg-emerald-600/30'
                                }`}
                              >
                                {isInPreview ? 'In Preview' : 'Send to Preview'}
                              </button>
                              {isStaged && (
                                <>
                                  <button
                                    type="button"
                                    onClick={onToggleMediaPlay}
                                    className="rounded bg-blue-600 p-1.5 text-white cursor-pointer"
                                    title={mediaPlaying ? 'Pause video' : 'Play video'}
                                  >
                                    {mediaPlaying ? (
                                      <Pause className="h-3.5 w-3.5" />
                                    ) : (
                                      <Play className="h-3.5 w-3.5" />
                                    )}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={onStopMedia}
                                    className="rounded bg-[#22262E] p-1.5 text-[#CBD5E1] cursor-pointer"
                                    title="Stop & rewind video"
                                  >
                                    <Square className="h-3.5 w-3.5" />
                                  </button>
                                </>
                              )}
                              <button
                                type="button"
                                onClick={() => onDeleteMedia(asset.id)}
                                className="rounded border border-[#2C313C] p-1.5 text-red-400 hover:bg-red-950/40 cursor-pointer"
                                title="Remove video"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              );
            })()}

            {/* F. Live Streaming (Facebook Live) */}
            {activeTab === 'facebook' && (
              <div className="space-y-4">
                {onOpenFacebookModal && (
                  <div className="flex items-center justify-between rounded border border-blue-500/40 bg-blue-950/25 px-4 py-3">
                    <div>
                      <p className="font-semibold text-white">Direct Facebook Live Stream Key &amp; Setup</p>
                      <p className="text-[11px] text-[#94A3B8]">
                        Connect using your Facebook Stream Key or Facebook Page OAuth.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={onOpenFacebookModal}
                      className="rounded bg-[#1877F2] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#166FE5] cursor-pointer"
                    >
                      Open Connect Panel
                    </button>
                  </div>
                )}
                {!firebaseUser ? (
                  <div className="rounded border border-[#242933] bg-[#15181F] p-5 space-y-3">
                    <p className="font-semibold text-[#F1F5F9]">
                      Sign In with Email for 7-Day Free Facebook Live
                    </p>
                    <p className="text-[#94A3B8]">
                      Sign in with your email to activate 7 days of free Facebook Live streaming (up
                      to 30 minutes per broadcast). After 7 days, upgrade to Monthly (KSh 1,500) for
                      full access.
                    </p>
                    <button
                      type="button"
                      onClick={() => void login()}
                      className="rounded bg-blue-600 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                    >
                      Sign In with Email / Google
                    </button>
                  </div>
                ) : !capabilities.facebookStreaming ? (
                  <div className="rounded border border-amber-500/40 bg-amber-950/20 p-5 space-y-3">
                    <p className="font-semibold text-amber-300">
                      7-Day Free Trial Ended — Upgrade Required
                    </p>
                    <p className="text-[#CBD5E1]">
                      Your 7-day free Facebook Live trial has expired. Subscribe to the Monthly Plan
                      (KSh 1,500/mo) or Lifetime Plan (KSh 5,000 one-time) for full unlimited
                      streaming.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onNavigate('subscriptions');
                      }}
                      className="rounded bg-blue-600 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                    >
                      View Subscription Plans
                    </button>
                  </div>
                ) : (
                  <>
                    {!fbStatus.appConfigured && (
                      <div className="rounded border border-blue-500/40 bg-blue-950/20 p-4 space-y-2">
                        <p className="font-semibold text-blue-300">
                          Meta Graph API Server Setup Instructions
                        </p>
                        <p className="text-[#CBD5E1] leading-relaxed">
                          To enable live Facebook authentication and Page RTMPS broadcasting, set{' '}
                          <span className="font-mono text-white">FACEBOOK_APP_ID</span> and{' '}
                          <span className="font-mono text-white">FACEBOOK_APP_SECRET</span> in AI
                          Studio Secrets (server-side only). In your Meta App Dashboard, add the
                          callback URL{' '}
                          <span className="font-mono text-emerald-300">
                            {window.location.origin}/api/facebook/oauth/callback
                          </span>{' '}
                          and request{' '}
                          <span className="font-mono">pages_show_list</span>,{' '}
                          <span className="font-mono">pages_read_engagement</span>, and{' '}
                          <span className="font-mono">publish_video</span> permissions.
                        </p>
                      </div>
                    )}

                    <div className="rounded border border-[#242933] bg-[#15181F] p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <div>
                          <p className="font-semibold text-[#F1F5F9]">1. Facebook Account</p>
                          <p className="text-[#94A3B8]">
                            {fbStatus.connected
                              ? `Connected as ${fbStatus.fbUserName || 'Facebook User'}`
                              : 'Not connected'}
                          </p>
                        </div>
                        {fbStatus.connected ? (
                          <button
                            type="button"
                            onClick={() => void handleDisconnectFacebook()}
                            className="rounded border border-red-500/40 bg-red-950/30 px-3 py-1.5 text-xs text-red-300 cursor-pointer"
                          >
                            Disconnect
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={!fbStatus.appConfigured}
                            onClick={() => void handleConnectFacebook()}
                            className="rounded bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white disabled:opacity-40 cursor-pointer"
                          >
                            Connect Facebook
                          </button>
                        )}
                      </div>

                      {fbStatus.connected && (
                        <div className="pt-3 border-t border-[#22262E]">
                          <label className="block font-semibold text-[#E2E8F0] mb-1.5">
                            2. Select Eligible Facebook Page
                          </label>
                          <select
                            value={fbStatus.selectedPageId || ''}
                            onChange={(e) => void handleSelectPage(e.target.value)}
                            className="w-full rounded border border-[#2C313C] bg-[#0B0C0E] px-3 py-2 text-xs text-[#F1F5F9]"
                          >
                            <option value="">Select a Facebook Page...</option>
                            {fbStatus.pages.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name} ({p.category || 'Page'})
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                    </div>

                    <div className="rounded border border-[#242933] bg-[#15181F] p-4 space-y-3">
                      <p className="font-semibold text-[#F1F5F9]">3. Live Broadcast Configuration</p>
                      <div>
                        <label className="block text-[#94A3B8] mb-1">Broadcast Title</label>
                        <input
                          type="text"
                          value={fbStreamTitle}
                          onChange={(e) => onChangeFbTitle(e.target.value)}
                          placeholder="Sunday Service / Live Show"
                          className="w-full rounded border border-[#2C313C] bg-[#0B0C0E] px-3 py-1.5 text-xs text-[#F1F5F9]"
                        />
                      </div>
                      <div>
                        <label className="block text-[#94A3B8] mb-1">Description</label>
                        <textarea
                          rows={2}
                          value={fbStreamDesc}
                          onChange={(e) => onChangeFbDesc(e.target.value)}
                          placeholder="Live multi-camera broadcast powered by FineCast Media"
                          className="w-full rounded border border-[#2C313C] bg-[#0B0C0E] px-3 py-1.5 text-xs text-[#F1F5F9]"
                        />
                      </div>
                      <div>
                        <label className="block text-[#94A3B8] mb-1">Streaming Resolution</label>
                        <select
                          value={fbResolution}
                          onChange={(e) => onChangeFbRes(e.target.value as '720p' | '1080p')}
                          className="w-full rounded border border-[#2C313C] bg-[#0B0C0E] px-3 py-1.5 text-xs text-[#F1F5F9]"
                        >
                          <option value="720p">720p HD (Recommended for mobile networks)</option>
                          <option value="1080p">1080p Full HD (High upload required)</option>
                        </select>
                      </div>

                      {(fbStatus.error || fbBroadcastError) && (
                        <div className="rounded border border-red-500/40 bg-red-950/40 p-2.5 text-xs text-red-200">
                          {fbBroadcastError || fbStatus.error}
                        </div>
                      )}

                      <div className="flex items-center justify-between pt-2">
                        <span className="font-mono text-xs">
                          Status:{' '}
                          <strong
                            className={
                              fbBroadcastStatus === 'live'
                                ? 'text-red-400'
                                : fbBroadcastStatus === 'error'
                                  ? 'text-amber-400'
                                  : 'text-[#94A3B8]'
                            }
                          >
                            {fbBroadcastStatus.toUpperCase()}
                          </strong>
                        </span>

                        {fbBroadcastStatus === 'live' ? (
                          <button
                            type="button"
                            onClick={onStopFacebookLive}
                            className="rounded bg-red-600 px-4 py-2 text-xs font-bold text-white hover:bg-red-500 cursor-pointer"
                          >
                            STOP FACEBOOK LIVE
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={
                              fbBroadcastStatus === 'starting' ||
                              !fbStatus.connected ||
                              !fbStatus.selectedPageId
                            }
                            onClick={onStartFacebookLive}
                            className="rounded bg-red-600 px-4 py-2 text-xs font-bold text-white hover:bg-red-500 disabled:opacity-40 cursor-pointer"
                          >
                            {fbBroadcastStatus === 'starting' ? 'CONNECTING...' : 'GO LIVE ON FACEBOOK'}
                          </button>
                        )}
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* G. Notes */}
            {activeTab === 'notes' && (
              <div className="space-y-3">
                <h3 className="font-display text-sm font-semibold text-[#F1F5F9]">
                  Production &amp; Show Preparation Notes
                </h3>
                <p className="text-[#94A3B8]">
                  Saved directly to Room {roomCode} for your production crew.
                </p>
                <textarea
                  rows={12}
                  value={notesDraft}
                  onChange={(e) => {
                    setNotesDraft(e.target.value);
                    setNotesSavedMsg(false);
                  }}
                  placeholder="Write rundown cues, speaker names, audio warnings, and broadcast schedule..."
                  className="w-full rounded border border-[#2C313C] bg-[#0B0C0E] p-3 text-xs leading-relaxed text-[#F1F5F9] focus:border-blue-500 focus:outline-none"
                />
                <div className="flex items-center justify-between">
                  <span className="text-emerald-400">
                    {notesSavedMsg ? 'Notes saved to production room.' : ''}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      onSaveNotes(notesDraft);
                      setNotesSavedMsg(true);
                    }}
                    className="rounded bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 cursor-pointer"
                  >
                    Save Notes
                  </button>
                </div>
              </div>
            )}

            {/* H. Performance */}
            {activeTab === 'performance' && (
              <div className="space-y-4">
                <h3 className="font-display text-sm font-semibold text-[#F1F5F9]">
                  Real-Time Studio Telemetry &amp; Health
                </h3>
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded border border-[#242933] bg-[#15181F] p-3">
                    <span className="text-[#64748B] block">Internet Connection</span>
                    <span
                      className={`mt-1 block font-mono text-sm font-semibold ${
                        telemetry.online ? 'text-emerald-400' : 'text-red-400'
                      }`}
                    >
                      {telemetry.online ? `ONLINE (${telemetry.effectiveType.toUpperCase()})` : 'OFFLINE'}
                    </span>
                  </div>
                  <div className="rounded border border-[#242933] bg-[#15181F] p-3">
                    <span className="text-[#64748B] block">Link Downlink Speed</span>
                    <span className="mt-1 block font-mono text-sm font-semibold text-[#F1F5F9]">
                      {telemetry.downlinkMbps !== null ? `${telemetry.downlinkMbps} Mbps` : 'Unavailable'}
                    </span>
                  </div>
                  <div className="rounded border border-[#242933] bg-[#15181F] p-3">
                    <span className="text-[#64748B] block">Program Canvas FPS</span>
                    <span className="mt-1 block font-mono text-sm font-semibold text-emerald-400">
                      {telemetry.fps} fps
                    </span>
                  </div>
                  <div className="rounded border border-[#242933] bg-[#15181F] p-3">
                    <span className="text-[#64748B] block">WebRTC Round-Trip</span>
                    <span className="mt-1 block font-mono text-sm font-semibold text-[#F1F5F9]">
                      {telemetry.rttMs !== null ? `${telemetry.rttMs} ms` : 'Waiting for camera'}
                    </span>
                  </div>
                  <div className="rounded border border-[#242933] bg-[#15181F] p-3">
                    <span className="text-[#64748B] block">CPU Logical Cores</span>
                    <span className="mt-1 block font-mono text-sm font-semibold text-[#F1F5F9]">
                      {telemetry.cpuCores} cores
                    </span>
                  </div>
                  <div className="rounded border border-[#242933] bg-[#15181F] p-3">
                    <span className="text-[#64748B] block">JS Heap Memory</span>
                    <span className="mt-1 block font-mono text-sm font-semibold text-[#F1F5F9]">
                      {telemetry.memoryUsedMb !== null ? `${telemetry.memoryUsedMb} MB` : 'Browser Restricted'}
                    </span>
                  </div>
                </div>
                <div className="rounded border border-[#242933] bg-[#15181F] p-3 flex justify-between">
                  <span className="text-[#94A3B8]">Camera Packet Loss</span>
                  <span className="font-mono text-[#F1F5F9]">
                    {telemetry.packetLossPct !== null ? `${telemetry.packetLossPct}%` : '0%'}
                  </span>
                </div>
              </div>
            )}

            {/* I. Lower Third & Broadcast Graphics */}
            {activeTab === 'graphics' && overlayState && onChangeOverlay && (
              <div className="space-y-3">
                <div>
                  <h3 className="font-display text-sm font-semibold text-[#F1F5F9]">
                    Broadcast Lower Third, Ticker, Logo &amp; Time
                  </h3>
                  <p className="mt-1 text-[#94A3B8]">
                    Synced with the Director desk and rendered over Program Output across all camera
                    switches.
                  </p>
                </div>
                <BroadcastGraphicsPanel
                  overlay={overlayState}
                  onChangeOverlay={onChangeOverlay}
                  onSwitchToLive={onClose}
                />
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
