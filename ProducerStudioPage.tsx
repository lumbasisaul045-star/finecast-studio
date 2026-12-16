import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  Download,
  Film,
  HelpCircle,
  Image as ImageIcon,
  Loader2,
  Lock,
  MessageSquare,
  Pause,
  Play,
  Share2,
  SlidersHorizontal,
  SwitchCamera,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { FacebookLiveModal, type StartFacebookLivePayload } from '../components/FacebookLiveModal';
import { SettingsDrawer, type PerformanceTelemetry, type SettingsTab } from '../components/SettingsDrawer';
import { StudioChatPanel } from '../components/StudioChatPanel';
import { StudioHelpModal } from '../components/StudioHelpModal';
import { useAuth } from '../context/AuthContext';
import { authFetch, optionalAuthFetch } from '../lib/firebase';
import {
  drawBroadcastOverlay,
  drawContainToCtx,
  GifCanvasPlayer,
  loadSavedOverlayDraft,
  saveOverlayDraft,
  type OverlayImageCache,
} from '../lib/imageOverlay';
import { fixWebmDuration } from '../lib/fixWebmDuration';
import { convertVideoBlobToMp4, triggerFileDownload } from '../lib/convertToMp4';
import {
  buildAudioCaptureConstraints,
  enhanceOpusSdp,
  loadRawAudioPreference,
  saveRawAudioPreference,
} from '../lib/audioCapture';
import { useKeepScreenAwake } from '../lib/wakeLock';
import type {
  AppView,
  AudioSourceMode,
  BroadcastOverlayConfig,
  ChatMessage,
  ConnectedCameraInfo,
  MediaAsset,
  ProductionScene,
  ProductionState,
} from '../types';

interface ProducerStudioPageProps {
  onNavigate: (view: AppView) => void;
  onBack: () => void;
  initialSettingsOpen?: boolean;
}

const BITRATE_MAP = {
  high: 6_000_000,
  standard: 3_000_000,
  low: 1_500_000,
};

const CANVAS_DIMS = {
  '1080p': { width: 1920, height: 1080 },
  '720p': { width: 1280, height: 720 },
  '480p': { width: 854, height: 480 },
};

function pickBestRecorderMime(preferMp4: boolean): { mimeType: string; isNativeMp4: boolean } {
  if (preferMp4 && typeof MediaRecorder !== 'undefined') {
    const mp4Candidates = [
      'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
      'video/mp4;codecs=avc1.4D401E,mp4a.40.2',
      'video/mp4;codecs=avc1,mp4a',
      'video/mp4;codecs=h264,aac',
    ];
    for (const mt of mp4Candidates) {
      if (MediaRecorder.isTypeSupported(mt)) {
        return { mimeType: mt, isNativeMp4: true };
      }
    }
  }
  if (typeof MediaRecorder !== 'undefined') {
    const webmCandidates = [
      'video/webm;codecs=h264,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm;codecs=vp9,opus',
      'video/webm',
    ];
    for (const mt of webmCandidates) {
      if (MediaRecorder.isTypeSupported(mt)) {
        return { mimeType: mt, isNativeMp4: false };
      }
    }
  }
  return { mimeType: 'video/webm', isNativeMp4: false };
}

export const ProducerStudioPage: React.FC<ProducerStudioPageProps> = ({
  onNavigate,
  onBack,
  initialSettingsOpen = false,
}) => {
  useKeepScreenAwake(true);

  const { firebaseUser, profile, capabilities, login, getIdToken } = useAuth();

  const [roomCode] = useState(() => String(Math.floor(1000 + Math.random() * 9000)));

  const [isPortraitRotate, setIsPortraitRotate] = useState(false);
  const [viewportSize, setViewportSize] = useState(() => ({
    w: window.innerWidth,
    h: window.innerHeight,
  }));
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('collection');
  const [quickDrawerOpen, setQuickDrawerOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);

  const [copied, setCopied] = useState(false);
  const [wsConnected, setWsConnected] = useState(false);
  const [cameras, setCameras] = useState<ConnectedCameraInfo[]>([]);
  const [directorCount, setDirectorCount] = useState(0);
  const [directorCueAlert, setDirectorCueAlert] = useState<string | null>(null);
  const [camConnectedAlert, setCamConnectedAlert] = useState<string | null>(null);
  const [upgradeAlert, setUpgradeAlert] = useState<string | null>(null);
  const [overlayState, setOverlayState] = useState<BroadcastOverlayConfig>(() =>
    loadSavedOverlayDraft(),
  );
  const overlayRef = useRef<BroadcastOverlayConfig>(overlayState);
  overlayRef.current = overlayState;
  const overlayImageCacheRef = useRef<OverlayImageCache>({
    logoImg: null,
    logoSrc: null,
    lowerThirdImg: null,
    lowerThirdSrc: null,
  });

  const [cameraOrder, setCameraOrder] = useState<string[]>(['cam1', 'cam2', 'cam3', 'cam4']);
  const [cameraNames, setCameraNames] = useState<Record<string, string>>({
    cam1: 'Camera 1',
    cam2: 'Camera 2',
    cam3: 'Camera 3',
    cam4: 'Camera 4',
  });
  const [productionLayout, setProductionLayout] = useState<'single' | 'pip' | 'split'>('single');

  const [productionState, setProductionState] = useState<ProductionState>({
    previewSource: 'cam2',
    programSource: 'cam1',
    isRecording: false,
    recordingSeconds: 0,
    isLive: false,
    afv: true,
    audioSourceMode: 'afv',
    masterVolume: 85,
    cameraVolumes: { cam1: 85, cam2: 85, cam3: 85, cam4: 85 },
    cameraMutes: { cam1: false, cam2: false, cam3: false, cam4: false },
    activeSceneName: 'Default Switch',
  });

  // Audio devices & metering
  const [audioInputs, setAudioInputs] = useState<MediaDeviceInfo[]>([]);
  const [audioOutputs, setAudioOutputs] = useState<MediaDeviceInfo[]>([]);
  const [selectedMicId, setSelectedMicId] = useState('');
  const [selectedOutputId, setSelectedOutputId] = useState('');
  const [monitorAudio, setMonitorAudio] = useState(false);
  const monitorAudioRef = useRef(monitorAudio);
  monitorAudioRef.current = monitorAudio;
  const [rawAudioMode, setRawAudioMode] = useState<boolean>(() => loadRawAudioPreference());
  const rawAudioModeRef = useRef(rawAudioMode);
  rawAudioModeRef.current = rawAudioMode;
  const [meterLevels, setMeterLevels] = useState<{ left: number; right: number }>({
    left: 0,
    right: 0,
  });

  // Recording options
  const [recordingQuality, setRecordingQuality] = useState<'high' | 'standard' | 'low'>('standard');
  const [recordingResolution, setRecordingResolution] = useState<'1080p' | '720p' | '480p'>('720p');
  const [recordingContainer, setRecordingContainer] = useState<'mp4' | 'webm'>('mp4');
  const recordingContainerRef = useRef<'mp4' | 'webm'>(recordingContainer);
  recordingContainerRef.current = recordingContainer;
  const [recordingError, setRecordingError] = useState<string | null>(null);
  const [mp4Status, setMp4Status] = useState<string | null>(null);
  const [readyMp4Download, setReadyMp4Download] = useState<{
    url: string;
    fileName: string;
  } | null>(null);
  const [savedRecordingModal, setSavedRecordingModal] = useState<{
    open: boolean;
    converting: boolean;
    progressPct: number;
    stageLabel: string;
    fileName: string;
    downloadUrl: string | null;
    previewUrl: string | null;
    mp4Blob: Blob | null;
    sizeBytes: number;
    durationSec: number;
    error: string | null;
  } | null>(null);
  const producerAudioStreamRef = useRef<MediaStream | null>(null);

  // Scenes & Notes
  const [scenes, setScenes] = useState<ProductionScene[]>([
    { id: 'default-1', name: 'Main Wide', layout: 'single', primarySource: 'cam1' },
    { id: 'default-2', name: 'Close-Up', layout: 'single', primarySource: 'cam2' },
  ]);
  const [notesText, setNotesText] = useState('');

  // Media Playback (Dedicated Image/GIF slot + Video slot max 3:30)
  const [mediaAssets, setMediaAssets] = useState<MediaAsset[]>([]);
  const [activeImageId, setActiveImageId] = useState<string | null>(null);
  const [activeVideoId, setActiveVideoId] = useState<string | null>(null);
  const [mediaPlaying, setMediaPlaying] = useState(false);
  const [mediaUploadError, setMediaUploadError] = useState<string | null>(null);

  // Settings & Chat Drawers
  const [settingsOpen, setSettingsOpen] = useState(initialSettingsOpen);
  const quickDrawerOpenRef = useRef(false);
  quickDrawerOpenRef.current = quickDrawerOpen;
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [unreadChat, setUnreadChat] = useState(0);

  // Built-in Producer device Camera 1 (phone camera + handheld mic)
  const [localCamActive, setLocalCamActive] = useState(false);
  const localCamActiveRef = useRef(localCamActive);
  localCamActiveRef.current = localCamActive;
  const [localFacingMode, setLocalFacingMode] = useState<'environment' | 'user'>('environment');
  const localFacingModeRef = useRef(localFacingMode);
  localFacingModeRef.current = localFacingMode;
  const localCamReservedRef = useRef(true);
  const profileDisplayNameRef = useRef(profile?.displayName);
  profileDisplayNameRef.current = profile?.displayName;
  const getIdTokenRef = useRef(getIdToken);
  getIdTokenRef.current = getIdToken;

  // Device Telemetry
  const [batteryPct, setBatteryPct] = useState<number | null>(null);
  const [telemetry, setTelemetry] = useState<PerformanceTelemetry>({
    online: navigator.onLine,
    downlinkMbps: null,
    effectiveType: 'wifi',
    cpuCores: navigator.hardwareConcurrency || 4,
    memoryUsedMb: null,
    fps: 30,
    rttMs: null,
    packetLossPct: 0,
  });

  // Facebook Live State
  const [fbModalOpen, setFbModalOpen] = useState(false);
  const [fbStreamTitle, setFbStreamTitle] = useState('FineCast Media Live Broadcast');
  const [fbStreamDesc, setFbStreamDesc] = useState('Multi-camera live broadcast powered by FineCast Media.');
  const [fbResolution, setFbResolution] = useState<'720p' | '1080p'>('720p');
  const [fbBroadcastStatus, setFbBroadcastStatus] = useState<'idle' | 'starting' | 'live' | 'error'>('idle');
  const [fbBroadcastError, setFbBroadcastError] = useState<string | null>(null);
  const [fbLiveSeconds, setFbLiveSeconds] = useState(0);
  const fbLiveIntervalRef = useRef<number | null>(null);
  const activeBroadcastIdRef = useRef<string | null>(null);
  const rtmpWsRef = useRef<WebSocket | null>(null);
  const rtmpRecorderRef = useRef<MediaRecorder | null>(null);

  // Refs for WebRTC, Canvas Compositor, WebAudio, and MediaRecorder
  const wsRef = useRef<WebSocket | null>(null);
  const iceServersRef = useRef<RTCIceServer[]>([{ urls: 'stun:stun.l.google.com:19302' }]);
  const cameraPeersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const directorPeersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const directorIdsRef = useRef<string[]>([]);
  const cameraStreamsRef = useRef<Record<string, MediaStream>>({});
  const [streamRev, setStreamRev] = useState(0);

  const leftColumnRef = useRef<HTMLElement | null>(null);
  const suppressTileClickRef = useRef(false);
  const camVideoElsRef = useRef<Record<string, HTMLVideoElement | null>>({});
  const remoteAudioSinksRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  const programCanvasRef = useRef<HTMLCanvasElement>(null);
  const mediaVideoElRef = useRef<HTMLVideoElement | null>(null);
  const mediaImageElRef = useRef<HTMLImageElement | null>(null);
  const gifPlayerRef = useRef<GifCanvasPlayer | null>(null);
  const activeImageAssetRef = useRef<MediaAsset | null>(null);
  const activeVideoAssetRef = useRef<MediaAsset | null>(null);

  // Transition state
  const transitionRef = useRef<{
    active: boolean;
    fromSource: string;
    startTime: number;
    durationMs: number;
  }>({ active: false, fromSource: 'cam1', startTime: 0, durationMs: 600 });

  // WebAudio engine refs
  const audioCtxRef = useRef<AudioContext | null>(null);
  const audioDestRef = useRef<MediaStreamAudioDestinationNode | null>(null);
  const masterGainRef = useRef<GainNode | null>(null);
  const speakerBusGainRef = useRef<GainNode | null>(null);
  const monitorGainRef = useRef<GainNode | null>(null);
  const analyserLeftRef = useRef<AnalyserNode | null>(null);
  const analyserRightRef = useRef<AnalyserNode | null>(null);
  const sourceAudioNodesRef = useRef<
    Map<
      string,
      {
        streamId: string;
        trackId: string;
        gain: GainNode;
        monitorGain: GainNode;
        source: MediaStreamAudioSourceNode;
      }
    >
  >(new Map());
  const mediaAudioGainRef = useRef<GainNode | null>(null);
  const mediaVideoAudioWiredRef = useRef(false);

  // Local Recording refs
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const recIntervalRef = useRef<number | null>(null);
  const recordingStartedAtRef = useRef<number>(0);
  const fbIntentionalStopRef = useRef(false);
  const productionStateRef = useRef(productionState);
  productionStateRef.current = productionState;

  const myClientIdRef = useRef<string | null>(null);

  // Ensure WebAudio graph initialized lazily on user studio entry
  const ensureAudioEngine = useCallback(() => {
    if (audioCtxRef.current) {
      if (audioCtxRef.current.state === 'suspended') {
        void audioCtxRef.current.resume();
      }
    } else {
      const ctx = new AudioContext();
      const masterGain = ctx.createGain();
      masterGain.gain.value = productionStateRef.current.masterVolume / 100;

      const speakerBusGain = ctx.createGain();
      speakerBusGain.gain.value = productionStateRef.current.masterVolume / 100;

      const monitorGain = ctx.createGain();
      monitorGain.gain.value = monitorAudioRef.current ? 1 : 0;

      const dest = ctx.createMediaStreamDestination();
      const splitter = ctx.createChannelSplitter(2);
      const analyserL = ctx.createAnalyser();
      const analyserR = ctx.createAnalyser();
      analyserL.fftSize = 256;
      analyserR.fftSize = 256;

      masterGain.connect(dest);
      masterGain.connect(splitter);
      splitter.connect(analyserL, 0);
      splitter.connect(analyserR, 1);

      speakerBusGain.connect(monitorGain);
      monitorGain.connect(ctx.destination);

      // Keep MediaStreamAudioDestination clocked continuously so MediaRecorder/FFmpeg always receives an audio stream
      try {
        const keepOsc = ctx.createOscillator();
        const keepGain = ctx.createGain();
        keepGain.gain.value = 0.00001;
        keepOsc.connect(keepGain);
        keepGain.connect(dest);
        keepOsc.start();
      } catch {
        // Ignore if oscillator fails
      }

      audioCtxRef.current = ctx;
      audioDestRef.current = dest;
      masterGainRef.current = masterGain;
      speakerBusGainRef.current = speakerBusGain;
      monitorGainRef.current = monitorGain;
      analyserLeftRef.current = analyserL;
      analyserRightRef.current = analyserR;
    }

    if (
      audioCtxRef.current &&
      masterGainRef.current &&
      mediaVideoElRef.current &&
      !mediaVideoAudioWiredRef.current
    ) {
      try {
        const mediaSrc = audioCtxRef.current.createMediaElementSource(mediaVideoElRef.current);
        const mediaGain = audioCtxRef.current.createGain();
        const mode =
          productionStateRef.current.audioSourceMode ||
          (productionStateRef.current.afv ? 'afv' : 'mix');
        const isVideoLive =
          productionStateRef.current.programSource === 'media2' ||
          productionStateRef.current.programSource === 'media_video' ||
          productionStateRef.current.programSource === 'media' ||
          mode === 'mix';
        mediaGain.gain.value = isVideoLive ? 1 : 0;
        mediaSrc.connect(mediaGain);
        mediaGain.connect(masterGainRef.current);
        if (speakerBusGainRef.current) {
          mediaGain.connect(speakerBusGainRef.current);
        }
        mediaAudioGainRef.current = mediaGain;
        mediaVideoAudioWiredRef.current = true;
        mediaVideoElRef.current.muted = false;
      } catch {
        // Ignore if element audio cannot be captured yet
      }
    }
  }, []);

  const applyAudioRouting = useCallback(() => {
    const state = productionStateRef.current;
    if (masterGainRef.current) {
      masterGainRef.current.gain.value = state.masterVolume / 100;
    }
    if (speakerBusGainRef.current) {
      speakerBusGainRef.current.gain.value = state.masterVolume / 100;
    }
    if (monitorGainRef.current) {
      monitorGainRef.current.gain.value = monitorAudioRef.current ? 1 : 0;
    }
    const mode: AudioSourceMode = state.audioSourceMode || (state.afv ? 'afv' : 'mix');
    for (const [camKey, node] of sourceAudioNodesRef.current.entries()) {
      const vol = (state.cameraVolumes[camKey] ?? 85) / 100;
      const muted = state.cameraMutes[camKey] ?? false;
      const allowedByMode =
        mode === 'producer_mic'
          ? camKey === 'producer_mic'
          : camKey !== 'producer_mic' &&
            (mode === 'mix' ||
              (mode === 'afv' ? state.programSource === camKey : mode === camKey));
      node.gain.gain.value = !muted && allowedByMode ? vol : 0;
      const isLocalMic =
        camKey === 'producer_mic' || (camKey === 'cam1' && localCamActiveRef.current);
      node.monitorGain.gain.value = isLocalMic ? 0 : 1;
    }
    if (mediaAudioGainRef.current) {
      const videoLive =
        state.programSource === 'media2' ||
        state.programSource === 'media_video' ||
        state.programSource === 'media';
      mediaAudioGainRef.current.gain.value = videoLive || mode === 'mix' ? 1 : 0;
    }
  }, []);

  // Attach incoming MediaStream audio into WebAudio mixer (keyed by audioTrack.id + hidden sink for Chromium WebRTC)
  const syncStreamAudioToMixer = useCallback(
    (camKey: string, stream: MediaStream) => {
      const audioTrack = stream.getAudioTracks()[0];
      if (!audioTrack || audioTrack.readyState === 'ended') return;
      ensureAudioEngine();
      const ctx = audioCtxRef.current;
      const masterGain = masterGainRef.current;
      const speakerBus = speakerBusGainRef.current;
      if (!ctx || !masterGain) return;

      const existing = sourceAudioNodesRef.current.get(camKey);
      if (existing && existing.trackId === audioTrack.id) {
        applyAudioRouting();
        return;
      }
      if (existing) {
        try {
          existing.source.disconnect();
          existing.gain.disconnect();
          existing.monitorGain.disconnect();
        } catch {
          // Ignore
        }
      }

      try {
        const audioOnlyStream = new MediaStream([audioTrack]);
        // Keep remote WebRTC audio clock alive in Chrome/Android via hidden muted <audio> sink
        if (camKey !== 'cam1' && camKey !== 'producer_mic') {
          let sink = remoteAudioSinksRef.current.get(camKey);
          if (!sink) {
            sink = document.createElement('audio');
            sink.autoplay = true;
            sink.muted = true;
            sink.setAttribute('playsinline', '');
            remoteAudioSinksRef.current.set(camKey, sink);
          }
          sink.srcObject = audioOnlyStream;
          void sink.play().catch(() => {});
        }

        const src = ctx.createMediaStreamSource(audioOnlyStream);
        const gain = ctx.createGain();
        const monitorNode = ctx.createGain();
        const isLocalMic =
          camKey === 'producer_mic' || (camKey === 'cam1' && localCamActiveRef.current);
        monitorNode.gain.value = isLocalMic ? 0 : 1;

        src.connect(gain);
        gain.connect(masterGain);
        if (speakerBus) {
          gain.connect(monitorNode);
          monitorNode.connect(speakerBus);
        }
        sourceAudioNodesRef.current.set(camKey, {
          streamId: stream.id,
          trackId: audioTrack.id,
          gain,
          monitorGain: monitorNode,
          source: src,
        });
        applyAudioRouting();
      } catch {
        // Stream may lack active audio track
      }
    },
    [applyAudioRouting, ensureAudioEngine],
  );

  // Unlock AudioContext automatically on user interaction so remote & local audio clock immediately
  useEffect(() => {
    const unlockAudio = () => {
      ensureAudioEngine();
      if (audioCtxRef.current?.state === 'suspended') {
        void audioCtxRef.current
          .resume()
          .then(() => applyAudioRouting())
          .catch(() => {});
      }
      for (const [camKey, stream] of Object.entries(cameraStreamsRef.current)) {
        syncStreamAudioToMixer(camKey, stream);
      }
      if (producerAudioStreamRef.current) {
        syncStreamAudioToMixer('producer_mic', producerAudioStreamRef.current);
      }
    };
    window.addEventListener('pointerdown', unlockAudio, { passive: true });
    window.addEventListener('touchstart', unlockAudio, { passive: true });
    window.addEventListener('keydown', unlockAudio, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlockAudio);
      window.removeEventListener('touchstart', unlockAudio);
      window.removeEventListener('keydown', unlockAudio);
    };
  }, [applyAudioRouting, ensureAudioEngine, syncStreamAudioToMixer]);

  // Apply chosen output monitoring device when supported
  useEffect(() => {
    const ctx = audioCtxRef.current as
      | (AudioContext & { setSinkId?: (id: string) => Promise<void> })
      | null;
    if (ctx && typeof ctx.setSinkId === 'function' && selectedOutputId) {
      void ctx.setSinkId(selectedOutputId).catch(() => {});
    }
  }, [selectedOutputId, streamRev]);

  // Sync audioSourceMode / AFV, volumes, and mutes to WebAudio GainNodes
  useEffect(() => {
    applyAudioRouting();
  }, [
    applyAudioRouting,
    localCamActive,
    monitorAudio,
    productionState.afv,
    productionState.audioSourceMode,
    productionState.cameraMutes,
    productionState.cameraVolumes,
    productionState.masterVolume,
    productionState.programSource,
    streamRev,
  ]);

  // Sync production state over WebSocket
  const broadcastProductionState = useCallback((next: ProductionState) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: 'production:state',
          state: next,
        }),
      );
    }
  }, []);

  const updateProductionState = useCallback(
    (patch: Partial<ProductionState>) => {
      setProductionState((prev) => {
        const next = { ...prev, ...patch };
        broadcastProductionState(next);
        return next;
      });
    },
    [broadcastProductionState],
  );

  const handleUpdateOverlay = useCallback((next: BroadcastOverlayConfig) => {
    setOverlayState(next);
    saveOverlayDraft(next);
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: 'overlay:update',
          overlay: next,
        }),
      );
    }
  }, []);

  // Preload uploaded logo & custom lower-third PNG assets for 30fps canvas drawing
  useEffect(() => {
    const cache = overlayImageCacheRef.current;
    if (overlayState.logoDataUrl !== cache.logoSrc) {
      cache.logoSrc = overlayState.logoDataUrl;
      if (overlayState.logoDataUrl) {
        const img = new Image();
        img.src = overlayState.logoDataUrl;
        cache.logoImg = img;
      } else {
        cache.logoImg = null;
      }
    }
    if (overlayState.customLowerThirdUrl !== cache.lowerThirdSrc) {
      cache.lowerThirdSrc = overlayState.customLowerThirdUrl;
      if (overlayState.customLowerThirdUrl) {
        const img = new Image();
        img.src = overlayState.customLowerThirdUrl;
        cache.lowerThirdImg = img;
      } else {
        cache.lowerThirdImg = null;
      }
    }
  }, [overlayState.logoDataUrl, overlayState.customLowerThirdUrl]);

  const refreshAudioDevices = useCallback(() => {
    navigator.mediaDevices
      ?.enumerateDevices()
      .then((devices) => {
        setAudioInputs(devices.filter((d) => d.kind === 'audioinput'));
        setAudioOutputs(devices.filter((d) => d.kind === 'audiooutput'));
      })
      .catch(() => {});
  }, []);

  // Load audio devices, room presets, ICE servers, and battery
  useEffect(() => {
    fetch('/api/webrtc/config')
      .then((r) => r.json())
      .then((d: { iceServers?: RTCIceServer[] }) => {
        if (d.iceServers) iceServersRef.current = d.iceServers;
      })
      .catch(() => {});

    refreshAudioDevices();
    navigator.mediaDevices?.addEventListener?.('devicechange', refreshAudioDevices);

    // Auto-enter landscape on Producer launch (native Screen Orientation API + CSS portrait fallback)
    const lockLandscape = async () => {
      try {
        const orientation = screen.orientation as ScreenOrientation & {
          lock?: (mode: string) => Promise<void>;
        };
        if (orientation?.lock) {
          await orientation.lock('landscape');
        }
      } catch {
        // Browsers outside fullscreen often require CSS fallback below
      }
    };
    void lockLandscape();

    const updateOrientationState = () => {
      const w = document.documentElement.clientWidth || window.innerWidth;
      const h = document.documentElement.clientHeight || window.innerHeight;
      const portrait = h > w && w < 900;
      setViewportSize({ w, h });
      setIsPortraitRotate(portrait);
    };
    updateOrientationState();
    window.addEventListener('resize', updateOrientationState);

    const nav = navigator as Navigator & {
      getBattery?: () => Promise<{ level: number; addEventListener: (e: string, cb: () => void) => void }>;
      connection?: { downlink?: number; effectiveType?: string };
    };
    if (nav.getBattery) {
      nav
        .getBattery()
        .then((b) => {
          setBatteryPct(Math.round(b.level * 100));
          b.addEventListener('levelchange', () => setBatteryPct(Math.round(b.level * 100)));
        })
        .catch(() => {});
    }

    // Register room in PostgreSQL
    void (async () => {
      try {
        await optionalAuthFetch('/api/rooms', {
          method: 'POST',
          body: JSON.stringify({ roomCode, title: 'Live Production' }),
        });
        const detailRes = await fetch(`/api/rooms/${encodeURIComponent(roomCode)}`);
        if (detailRes.ok) {
          const d = (await detailRes.json()) as {
            preset?: { scenesJson?: string; cameraConfigJson?: string; notesText?: string };
          };
          if (d.preset?.scenesJson) {
            const parsed = JSON.parse(d.preset.scenesJson) as ProductionScene[];
            if (Array.isArray(parsed) && parsed.length > 0) setScenes(parsed);
          }
          if (d.preset?.notesText) setNotesText(d.preset.notesText);
          if (d.preset?.cameraConfigJson) {
            const cfg = JSON.parse(d.preset.cameraConfigJson) as {
              names?: Record<string, string>;
              order?: string[];
            };
            if (cfg.names) {
              setCameraNames({
                cam1: 'Camera 1',
                cam2: 'Camera 2',
                cam3: 'Camera 3',
                cam4: 'Camera 4',
                ...cfg.names,
              });
            }
            if (cfg.order && cfg.order.length > 0) {
              setCameraOrder(cfg.order.includes('cam4') ? cfg.order : [...cfg.order, 'cam4']);
            }
          }
        }
      } catch {
        // Non-blocking
      }
    })();

    // Keep room warm in PostgreSQL & memory while Producer stays open
    const heartbeatId = window.setInterval(() => {
      void optionalAuthFetch('/api/rooms', {
        method: 'POST',
        body: JSON.stringify({ roomCode, title: 'Live Production' }),
      }).catch(() => {});
    }, 25000);

    return () => {
      window.clearInterval(heartbeatId);
      window.removeEventListener('resize', updateOrientationState);
      navigator.mediaDevices?.removeEventListener?.('devicechange', refreshAudioDevices);
      if (producerAudioStreamRef.current) {
        producerAudioStreamRef.current.getTracks().forEach((t) => t.stop());
        producerAudioStreamRef.current = null;
      }
      try {
        screen.orientation?.unlock?.();
      } catch {
        // Ignore
      }
      if (document.fullscreenElement) {
        void document.exitFullscreen().catch(() => {});
      }
    };
  }, [refreshAudioDevices, roomCode]);

  // Axis-aware touch, mouse-drag, and wheel scrolling for left column (works in CSS-rotated landscape & native landscape)
  useEffect(() => {
    const el = leftColumnRef.current;
    if (!el) return;

    let active = false;
    let startX = 0;
    let startY = 0;
    let startScrollTop = 0;
    let moved = false;

    const getAxisDelta = (cx: number, cy: number) =>
      isPortraitRotate ? cx - startX : startY - cy;

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      active = true;
      moved = false;
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
      startScrollTop = el.scrollTop;
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!active || e.touches.length !== 1) return;
      const cx = e.touches[0].clientX;
      const cy = e.touches[0].clientY;
      if (Math.hypot(cx - startX, cy - startY) > 14) {
        moved = true;
        suppressTileClickRef.current = true;
        el.scrollTop = startScrollTop + getAxisDelta(cx, cy);
        if (e.cancelable) e.preventDefault();
      }
    };

    const onTouchEnd = () => {
      active = false;
      if (moved) {
        window.setTimeout(() => {
          suppressTileClickRef.current = false;
        }, 80);
      }
    };

    const onMouseDown = (e: MouseEvent) => {
      if (e.button !== 0) return;
      active = true;
      moved = false;
      startX = e.clientX;
      startY = e.clientY;
      startScrollTop = el.scrollTop;
    };

    const onMouseMove = (e: MouseEvent) => {
      if (!active) return;
      if (Math.hypot(e.clientX - startX, e.clientY - startY) > 14) {
        moved = true;
        suppressTileClickRef.current = true;
        el.scrollTop = startScrollTop + getAxisDelta(e.clientX, e.clientY);
      }
    };

    const onMouseUp = () => {
      active = false;
      if (moved) {
        window.setTimeout(() => {
          suppressTileClickRef.current = false;
        }, 80);
      }
    };

    const onWheel = (e: WheelEvent) => {
      if (!isPortraitRotate) return;
      const delta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      if (delta !== 0) {
        el.scrollTop += delta;
        if (e.cancelable) e.preventDefault();
      }
    };

    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd, { passive: true });
    el.addEventListener('touchcancel', onTouchEnd, { passive: true });
    el.addEventListener('mousedown', onMouseDown);
    el.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);

    return () => {
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchEnd);
      el.removeEventListener('mousedown', onMouseDown);
      el.removeEventListener('wheel', onWheel);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [isPortraitRotate]);

  // Connect Producer to WebSocket signaling & handle WebRTC peers
  useEffect(() => {
    let closedByUser = false;
    let reconnectTimer: number | null = null;
    let pingTimer: number | null = null;

    const connect = async () => {
      if (closedByUser) return;
      const existingWs = wsRef.current;
      if (
        existingWs &&
        (existingWs.readyState === WebSocket.OPEN || existingWs.readyState === WebSocket.CONNECTING)
      ) {
        return;
      }

      const token = await Promise.race([
        getIdTokenRef.current().catch(() => null),
        new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 700)),
      ]);
      if (closedByUser) return;

      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/ws/studio`);
      wsRef.current = ws;

      ws.onopen = () => {
        setWsConnected(true);
        ws.send(
          JSON.stringify({
            type: 'room:join',
            role: 'producer',
            roomCode,
            idToken: token,
            displayName: profileDisplayNameRef.current || 'Producer',
            reserveLocalCam1: localCamReservedRef.current,
          }),
        );
        if (pingTimer) window.clearInterval(pingTimer);
        pingTimer = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping' }));
          }
        }, 15000);
      };

      ws.onmessage = async (event) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(event.data as string) as Record<string, unknown>;
        } catch {
          return;
        }

        if (msg['type'] === 'room:joined') {
          myClientIdRef.current = String(msg['clientId'] || '');
          const serverOverlay = msg['overlayState'] as BroadcastOverlayConfig | undefined;
          const serverHasContent = Boolean(
            serverOverlay &&
              (serverOverlay.enabled ||
                serverOverlay.title.trim() ||
                serverOverlay.subtitle.trim() ||
                serverOverlay.runningText.trim() ||
                (serverOverlay.topRightTag || '').trim() ||
                serverOverlay.logoDataUrl ||
                serverOverlay.customLowerThirdUrl),
          );
          if (serverOverlay && serverHasContent) {
            setOverlayState(serverOverlay);
            saveOverlayDraft(serverOverlay);
          } else {
            const localDraft = overlayRef.current;
            const localHasContent = Boolean(
              localDraft.title.trim() ||
                localDraft.subtitle.trim() ||
                localDraft.runningText.trim() ||
                (localDraft.topRightTag || '').trim() ||
                localDraft.logoDataUrl ||
                localDraft.customLowerThirdUrl,
            );
            if (localHasContent && ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: 'overlay:update', overlay: localDraft }));
            }
          }
          if (Array.isArray(msg['chatHistory'])) {
            setMessages(msg['chatHistory'] as ChatMessage[]);
          }
          return;
        }

        if (msg['type'] === 'overlay:state') {
          if (msg['overlayState']) {
            const nextOv = msg['overlayState'] as BroadcastOverlayConfig;
            setOverlayState(nextOv);
            saveOverlayDraft(nextOv);
          }
          return;
        }

        if (msg['type'] === 'camera:rejected') {
          setUpgradeAlert(
            String(msg['reason'] || 'Maximum 4 connected cameras reached for this room.'),
          );
          return;
        }

        if (msg['type'] === 'director:cue') {
          const camKey = String(msg['cameraKey'] || '').toUpperCase();
          const fromName = String(msg['fromName'] || 'Director');
          setDirectorCueAlert(`${fromName} cued ${camKey} for Preview`);
          window.setTimeout(() => setDirectorCueAlert(null), 5000);
          return;
        }

        if (msg['type'] === 'chat:message') {
          const newMsg = msg['message'] as ChatMessage;
          setMessages((prev) => {
            if (prev.some((m) => m.id === newMsg.id)) return prev;
            return [...prev, newMsg];
          });
          if (newMsg.senderRole === 'director' && !quickDrawerOpenRef.current) {
            setUnreadChat((c) => c + 1);
          }
          return;
        }

        if (msg['type'] === 'room:roster') {
          const nextCams = (msg['cameras'] as ConnectedCameraInfo[]) || [];
          setCameras(nextCams);
          setDirectorCount(Number(msg['directors'] || 0));

          // Clean up disconnected camera peers
          const activeCamIds = new Set(nextCams.map((c) => c.clientId));
          for (const [cid, pc] of cameraPeersRef.current.entries()) {
            if (!activeCamIds.has(cid)) {
              pc.close();
              cameraPeersRef.current.delete(cid);
            }
          }

          // Clear streams for slots no longer present
          const activeSlots = new Set(nextCams.map((c) => `cam${c.slot}`));
          let removedStream = false;
          for (const key of Object.keys(cameraStreamsRef.current)) {
            if (!activeSlots.has(key) && !(key === 'cam1' && localCamActiveRef.current)) {
              delete cameraStreamsRef.current[key];
              const sink = remoteAudioSinksRef.current.get(key);
              if (sink) {
                sink.pause();
                sink.srcObject = null;
                remoteAudioSinksRef.current.delete(key);
              }
              const audioNode = sourceAudioNodesRef.current.get(key);
              if (audioNode) {
                try {
                  audioNode.source.disconnect();
                  audioNode.gain.disconnect();
                  audioNode.monitorGain.disconnect();
                } catch {
                  // Ignore
                }
                sourceAudioNodesRef.current.delete(key);
              }
              removedStream = true;
            }
          }
          if (removedStream) setStreamRev((r) => r + 1);

          // Initiate WebRTC offer to newly connected cameras
          for (const cam of nextCams) {
            if (!cameraPeersRef.current.has(cam.clientId)) {
              const pc = new RTCPeerConnection({ iceServers: iceServersRef.current });
              cameraPeersRef.current.set(cam.clientId, pc);
              pc.addTransceiver('video', { direction: 'recvonly' });
              pc.addTransceiver('audio', { direction: 'recvonly' });

              pc.ontrack = (e) => {
                const camKey = `cam${cam.slot}`;
                // Minimize WebRTC jitter buffer playout delay so live feed stays near zero-lag
                try {
                  const rec = e.receiver as RTCRtpReceiver & {
                    playoutDelayHint?: number;
                    jitterBufferTarget?: number;
                  };
                  if ('playoutDelayHint' in rec) rec.playoutDelayHint = 0.04;
                  if ('jitterBufferTarget' in rec) rec.jitterBufferTarget = 40;
                } catch {
                  // Ignore unsupported receiver hints
                }

                let stream = e.streams[0] || cameraStreamsRef.current[camKey];
                if (!stream) {
                  stream = new MediaStream([e.track]);
                } else if (!stream.getTracks().some((t) => t.id === e.track.id)) {
                  stream.addTrack(e.track);
                }
                cameraStreamsRef.current[camKey] = stream;

                if (e.track.kind === 'audio' || stream.getAudioTracks().length > 0) {
                  syncStreamAudioToMixer(camKey, stream);
                }
                if (e.track.kind === 'video') {
                  const vid = camVideoElsRef.current[camKey];
                  if (vid && vid.srcObject !== stream) {
                    vid.srcObject = stream;
                    void vid.play().catch(() => {});
                  }
                  setCamConnectedAlert(`Cam ${cam.slot} connected (${cam.deviceName || cam.resolution})`);
                  window.setTimeout(() => setCamConnectedAlert(null), 4000);
                }
                setStreamRev((r) => r + 1);
              };

              pc.onicecandidate = (e) => {
                if (e.candidate && ws.readyState === WebSocket.OPEN) {
                  ws.send(
                    JSON.stringify({
                      type: 'webrtc:ice',
                      targetId: cam.clientId,
                      candidate: e.candidate,
                    }),
                  );
                }
              };

              pc.oniceconnectionstatechange = () => {
                if (pc.iceConnectionState === 'failed') {
                  pc.restartIce?.();
                }
              };

              const offer = await pc.createOffer();
              const tunedSdp = enhanceOpusSdp(offer.sdp, rawAudioModeRef.current);
              await pc.setLocalDescription({ type: offer.type, sdp: tunedSdp });
              ws.send(
                JSON.stringify({
                  type: 'webrtc:offer',
                  targetId: cam.clientId,
                  sdp: pc.localDescription,
                }),
              );
            }
          }
          // Clean up disconnected director peers & stale camera-to-director peers
          const nextDirectorIds = (msg['directorIds'] as string[]) || [];
          directorIdsRef.current = nextDirectorIds;
          const activeDirSet = new Set(nextDirectorIds);
          for (const [key, pc] of directorPeersRef.current.entries()) {
            const [dirId, streamKind] = key.split(':');
            if (!activeDirSet.has(dirId) || (streamKind !== 'program' && !cameraStreamsRef.current[streamKind])) {
              pc.close();
              directorPeersRef.current.delete(key);
            }
          }

          // Stream Program Output + connected Cameras to each connected Director
          for (const dirId of nextDirectorIds) {
            const progPeerKey = `${dirId}:program`;
            if (!directorPeersRef.current.has(progPeerKey) && programCanvasRef.current) {
              ensureAudioEngine();
              const pc = new RTCPeerConnection({ iceServers: iceServersRef.current });
              directorPeersRef.current.set(progPeerKey, pc);
              const pgmStream = programCanvasRef.current.captureStream(24);
              pgmStream.getTracks().forEach((t) => pc.addTrack(t, pgmStream));
              if (audioDestRef.current) {
                audioDestRef.current.stream
                  .getAudioTracks()
                  .forEach((t) => pc.addTrack(t, audioDestRef.current!.stream));
              }
              pc.onicecandidate = (e) => {
                if (e.candidate && ws.readyState === WebSocket.OPEN) {
                  ws.send(
                    JSON.stringify({
                      type: 'webrtc:ice',
                      targetId: dirId,
                      streamKind: 'program',
                      candidate: e.candidate,
                    }),
                  );
                }
              };
              const offer = await pc.createOffer();
              const tunedSdp = enhanceOpusSdp(offer.sdp, rawAudioModeRef.current);
              await pc.setLocalDescription({ type: offer.type, sdp: tunedSdp });
              ws.send(
                JSON.stringify({
                  type: 'webrtc:offer',
                  targetId: dirId,
                  streamKind: 'program',
                  sdp: pc.localDescription,
                }),
              );
            }

            for (const [camKey, camStream] of Object.entries(cameraStreamsRef.current)) {
              const camPeerKey = `${dirId}:${camKey}`;
              if (!directorPeersRef.current.has(camPeerKey)) {
                const pc = new RTCPeerConnection({ iceServers: iceServersRef.current });
                directorPeersRef.current.set(camPeerKey, pc);
                camStream.getVideoTracks().forEach((t) => pc.addTrack(t, camStream));
                pc.onicecandidate = (e) => {
                  if (e.candidate && ws.readyState === WebSocket.OPEN) {
                    ws.send(
                      JSON.stringify({
                        type: 'webrtc:ice',
                        targetId: dirId,
                        streamKind: camKey,
                        candidate: e.candidate,
                      }),
                    );
                  }
                };
                const offer = await pc.createOffer();
                await pc.setLocalDescription(offer);
                ws.send(
                  JSON.stringify({
                    type: 'webrtc:offer',
                    targetId: dirId,
                    streamKind: camKey,
                    sdp: pc.localDescription,
                  }),
                );
              }
            }
          }
          return;
        }

        if (msg['type'] === 'webrtc:answer') {
          const fromId = String(msg['fromId'] || '');
          const streamKind = String(msg['streamKind'] || 'camera');
          const sdp = msg['sdp'] as RTCSessionDescriptionInit;
          const pc =
            cameraPeersRef.current.get(fromId) ||
            directorPeersRef.current.get(`${fromId}:${streamKind}`);
          if (pc && sdp) {
            await pc.setRemoteDescription(new RTCSessionDescription(sdp));
          }
          return;
        }

        if (msg['type'] === 'webrtc:ice') {
          const fromId = String(msg['fromId'] || '');
          const streamKind = String(msg['streamKind'] || 'camera');
          const cand = msg['candidate'] as RTCIceCandidateInit;
          const pc =
            cameraPeersRef.current.get(fromId) ||
            directorPeersRef.current.get(`${fromId}:${streamKind}`);
          if (pc && cand) {
            try {
              await pc.addIceCandidate(new RTCIceCandidate(cand));
            } catch {
              // Ignore
            }
          }
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
        if (pingTimer) {
          window.clearInterval(pingTimer);
          pingTimer = null;
        }
        if (!closedByUser) {
          reconnectTimer = window.setTimeout(() => {
            void connect();
          }, 1500);
        }
      };
    };

    const handleResume = () => {
      if (document.visibilityState === 'visible' || navigator.onLine) {
        void connect();
      }
    };

    window.addEventListener('online', handleResume);
    document.addEventListener('visibilitychange', handleResume);
    void connect();

    return () => {
      closedByUser = true;
      window.removeEventListener('online', handleResume);
      document.removeEventListener('visibilitychange', handleResume);
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (pingTimer) window.clearInterval(pingTimer);
      for (const pc of cameraPeersRef.current.values()) pc.close();
      cameraPeersRef.current.clear();
      for (const pc of directorPeersRef.current.values()) pc.close();
      directorPeersRef.current.clear();
      for (const sink of remoteAudioSinksRef.current.values()) {
        sink.pause();
        sink.srcObject = null;
      }
      remoteAudioSinksRef.current.clear();
      wsRef.current?.close();
    };
  }, [roomCode, syncStreamAudioToMixer]);

  // Attach streams to camera tile <video> elements AND push new camera streams to any waiting Directors
  useEffect(() => {
    for (const [camKey, stream] of Object.entries(cameraStreamsRef.current)) {
      syncStreamAudioToMixer(camKey, stream);
      const el = camVideoElsRef.current[camKey];
      if (el) {
        if (el.srcObject !== stream) {
          el.srcObject = stream;
        }
        if (el.paused) {
          void el.play().catch(() => {});
        }
      }
    }

    // Forward any newly arrived camera streams to already-connected Directors
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN || directorIdsRef.current.length === 0) {
      return;
    }

    for (const [key, pc] of directorPeersRef.current.entries()) {
      const [, kind] = key.split(':');
      if (kind && kind !== 'program' && !cameraStreamsRef.current[kind]) {
        pc.close();
        directorPeersRef.current.delete(key);
      }
    }

    void (async () => {
      for (const dirId of directorIdsRef.current) {
        for (const [camKey, camStream] of Object.entries(cameraStreamsRef.current)) {
          const camPeerKey = `${dirId}:${camKey}`;
          if (!directorPeersRef.current.has(camPeerKey)) {
            const pc = new RTCPeerConnection({ iceServers: iceServersRef.current });
            directorPeersRef.current.set(camPeerKey, pc);
            camStream.getVideoTracks().forEach((t) => pc.addTrack(t, camStream));
            pc.onicecandidate = (e) => {
              if (e.candidate && ws.readyState === WebSocket.OPEN) {
                ws.send(
                  JSON.stringify({
                    type: 'webrtc:ice',
                    targetId: dirId,
                    streamKind: camKey,
                    candidate: e.candidate,
                  }),
                );
              }
            };
            pc.oniceconnectionstatechange = () => {
              if (pc.iceConnectionState === 'failed') {
                pc.restartIce?.();
              }
            };
            try {
              const offer = await pc.createOffer();
              await pc.setLocalDescription(offer);
              if (ws.readyState === WebSocket.OPEN) {
                ws.send(
                  JSON.stringify({
                    type: 'webrtc:offer',
                    targetId: dirId,
                    streamKind: camKey,
                    sdp: pc.localDescription,
                  }),
                );
              }
            } catch {
              // Ignore closed peer
            }
          }
        }
      }
    })();
  }, [streamRev, cameras, directorCount]);

  // Canvas Compositor Loop (Preview + Program Output + Smooth Crossfade Transition)
  useEffect(() => {
    let rafId = 0;
    let frameCount = 0;
    let lastFpsSample = performance.now();

    const drawSourceToCtx = (
      ctx: CanvasRenderingContext2D,
      sourceKey: string,
      w: number,
      h: number,
      alpha = 1,
    ) => {
      ctx.save();
      ctx.globalAlpha = alpha;

      const drawSingle = (srcKey: string, dx: number, dy: number, dw: number, dh: number) => {
        if (srcKey === 'media1' || srcKey === 'media_image') {
          if (
            gifPlayerRef.current?.ready &&
            gifPlayerRef.current.canvas.width > 0 &&
            gifPlayerRef.current.canvas.height > 0
          ) {
            drawContainToCtx(
              ctx,
              gifPlayerRef.current.canvas,
              gifPlayerRef.current.canvas.width,
              gifPlayerRef.current.canvas.height,
              dx,
              dy,
              dw,
              dh,
            );
            return true;
          }
          if (
            activeImageAssetRef.current &&
            mediaImageElRef.current?.complete &&
            mediaImageElRef.current.naturalWidth > 0
          ) {
            drawContainToCtx(
              ctx,
              mediaImageElRef.current,
              mediaImageElRef.current.naturalWidth,
              mediaImageElRef.current.naturalHeight,
              dx,
              dy,
              dw,
              dh,
            );
            return true;
          }
          return false;
        }
        if (srcKey === 'media2' || srcKey === 'media_video' || srcKey === 'media') {
          if (
            activeVideoAssetRef.current &&
            mediaVideoElRef.current &&
            mediaVideoElRef.current.readyState >= 2
          ) {
            drawContainToCtx(
              ctx,
              mediaVideoElRef.current,
              mediaVideoElRef.current.videoWidth || 1280,
              mediaVideoElRef.current.videoHeight || 720,
              dx,
              dy,
              dw,
              dh,
            );
            return true;
          }
          return false;
        }
        const vid = camVideoElsRef.current[srcKey];
        if (vid) {
          if (vid.paused && vid.srcObject) {
            void vid.play().catch(() => {});
          }
          if (vid.readyState >= 2) {
            ctx.drawImage(vid, dx, dy, dw, dh);
            return true;
          }
        }
        return false;
      };

      let drew = false;
      const isMediaSource = sourceKey.startsWith('media');
      if (productionLayout === 'split' && !isMediaSource) {
        const second = sourceKey === 'cam1' ? 'cam2' : 'cam1';
        const d1 = drawSingle(sourceKey, 0, 0, w / 2, h);
        const d2 = drawSingle(second, w / 2, 0, w / 2, h);
        drew = d1 || d2;
      } else if (productionLayout === 'pip' && !isMediaSource) {
        const d1 = drawSingle(sourceKey, 0, 0, w, h);
        const pipSource = sourceKey === 'cam1' ? 'cam2' : 'cam1';
        const pipW = Math.round(w * 0.28);
        const pipH = Math.round(h * 0.28);
        const d2 = drawSingle(pipSource, w - pipW - 24, h - pipH - 24, pipW, pipH);
        if (d2) {
          ctx.strokeStyle = '#3B82F6';
          ctx.lineWidth = 3;
          ctx.strokeRect(w - pipW - 24, h - pipH - 24, pipW, pipH);
        }
        drew = d1 || d2;
      } else {
        drew = drawSingle(sourceKey, 0, 0, w, h);
      }

      if (!drew) {
        ctx.fillStyle = '#0D0F13';
        ctx.fillRect(dxOrZero(0), 0, w, h);
        ctx.fillStyle = '#64748B';
        ctx.font = '600 22px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        const fallbackLabel =
          sourceKey === 'media1' || sourceKey === 'media_image'
            ? 'MEDIA 1'
            : sourceKey === 'media2' || sourceKey === 'media_video' || sourceKey === 'media'
              ? 'MEDIA 2'
              : cameraNames[sourceKey] || sourceKey;
        ctx.fillText(`${fallbackLabel.toUpperCase()} — WAITING`, w / 2, h / 2);
      }
      ctx.restore();
    };

    function dxOrZero(v: number) {
      return v;
    }

    let lastDrawnAt = 0;
    const drawOneFrame = () => {
      const now = performance.now();
      lastDrawnAt = now;
      frameCount += 1;
      if (now - lastFpsSample >= 1000) {
        const measuredFps = Math.round((frameCount * 1000) / (now - lastFpsSample));
        frameCount = 0;
        lastFpsSample = now;

        // Read audio meters
        if (analyserLeftRef.current && analyserRightRef.current) {
          const bufL = new Uint8Array(analyserLeftRef.current.frequencyBinCount);
          const bufR = new Uint8Array(analyserRightRef.current.frequencyBinCount);
          analyserLeftRef.current.getByteTimeDomainData(bufL);
          analyserRightRef.current.getByteTimeDomainData(bufR);
          const calcRms = (arr: Uint8Array) => {
            let sum = 0;
            for (let i = 0; i < arr.length; i++) {
              const v = (arr[i] - 128) / 128;
              sum += v * v;
            }
            return Math.min(100, Math.round(Math.sqrt(sum / arr.length) * 280));
          };
          setMeterLevels({ left: calcRms(bufL), right: calcRms(bufR) });
        }

        // Update telemetry
        const nav = navigator as Navigator & {
          connection?: { downlink?: number; effectiveType?: string };
        };
        const perfMem = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
        setTelemetry((t) => ({
          ...t,
          online: navigator.onLine,
          downlinkMbps: nav.connection?.downlink ?? null,
          effectiveType: nav.connection?.effectiveType || 'wifi',
          memoryUsedMb: perfMem ? Math.round(perfMem.usedJSHeapSize / (1024 * 1024)) : null,
          fps: measuredFps,
        }));
      }

      // Draw Program Canvas (skip redundant hidden preview canvas to eliminate 50% compositor lag)
      const pgmCanvas = programCanvasRef.current;
      if (pgmCanvas) {
        const gCtx = pgmCanvas.getContext('2d');
        if (gCtx) {
          gCtx.fillStyle = '#090B0E';
          gCtx.fillRect(0, 0, pgmCanvas.width, pgmCanvas.height);

          if (transitionRef.current.active) {
            const elapsed = now - transitionRef.current.startTime;
            const progress = Math.min(1, elapsed / transitionRef.current.durationMs);
            drawSourceToCtx(
              gCtx,
              transitionRef.current.fromSource,
              pgmCanvas.width,
              pgmCanvas.height,
              1 - progress,
            );
            drawSourceToCtx(
              gCtx,
              productionStateRef.current.programSource,
              pgmCanvas.width,
              pgmCanvas.height,
              progress,
            );
            if (progress >= 1) {
              transitionRef.current.active = false;
            }
          } else {
            drawSourceToCtx(
              gCtx,
              productionStateRef.current.programSource,
              pgmCanvas.width,
              pgmCanvas.height,
              1,
            );
          }

          if (
            productionStateRef.current.isLive &&
            !(overlayRef.current.enabled && (overlayRef.current.topRightTag || '').trim().length > 0)
          ) {
            gCtx.fillStyle = '#DC2626';
            gCtx.fillRect(20, 20, 74, 28);
            gCtx.fillStyle = '#FFFFFF';
            gCtx.font = '700 14px "JetBrains Mono", monospace';
            gCtx.textAlign = 'center';
            gCtx.fillText('LIVE', 57, 39);
          }

          drawBroadcastOverlay(
            gCtx,
            pgmCanvas.width,
            pgmCanvas.height,
            overlayRef.current,
            overlayImageCacheRef.current,
            now,
            productionStateRef.current.isLive,
          );
        }
      }
    };

    const renderLoop = () => {
      // Pace canvas compositor cleanly to ~30fps so 90Hz/120Hz phones do not overload encoder & lag
      if (performance.now() - lastDrawnAt >= 31) {
        drawOneFrame();
      }
      rafId = requestAnimationFrame(renderLoop);
    };

    rafId = requestAnimationFrame(renderLoop);

    // Keep 30fps canvas capture active even when Producer switches to Facebook tab on Android
    let bgWorker: Worker | null = null;
    let bgBlobUrl: string | null = null;
    try {
      const blob = new Blob(['setInterval(function(){postMessage(1);}, 33);'], {
        type: 'application/javascript',
      });
      bgBlobUrl = URL.createObjectURL(blob);
      bgWorker = new Worker(bgBlobUrl);
      bgWorker.onmessage = () => {
        if (
          document.hidden &&
          (productionStateRef.current.isLive || productionStateRef.current.isRecording) &&
          performance.now() - lastDrawnAt >= 28
        ) {
          drawOneFrame();
        }
      };
    } catch {
      bgWorker = null;
    }

    return () => {
      cancelAnimationFrame(rafId);
      if (bgWorker) bgWorker.terminate();
      if (bgBlobUrl) URL.revokeObjectURL(bgBlobUrl);
    };
  }, [cameraNames, productionLayout]);

  // WebRTC stats poll for RTT & Packet Loss
  useEffect(() => {
    const id = window.setInterval(async () => {
      const firstPc = cameraPeersRef.current.values().next().value as RTCPeerConnection | undefined;
      if (!firstPc) return;
      try {
        const stats = await firstPc.getStats();
        let rtt: number | null = null;
        let lost = 0;
        let total = 0;
        stats.forEach((report) => {
          if (report.type === 'candidate-pair' && report.state === 'succeeded') {
            if (typeof report.currentRoundTripTime === 'number') {
              rtt = Math.round(report.currentRoundTripTime * 1000);
            }
          }
          if (report.type === 'inbound-rtp' && report.kind === 'video') {
            lost += report.packetsLost || 0;
            total += (report.packetsReceived || 0) + (report.packetsLost || 0);
          }
        });
        setTelemetry((t) => ({
          ...t,
          rttMs: rtt,
          packetLossPct: total > 0 ? Number(((lost / total) * 100).toFixed(2)) : 0,
        }));
      } catch {
        // Ignore
      }
    }, 3000);
    return () => window.clearInterval(id);
  }, []);

  // Switch actions: CUT and TRANSITION
  const handleCut = () => {
    ensureAudioEngine();
    transitionRef.current.active = false;
    if (
      (productionState.previewSource === 'media2' ||
        productionState.previewSource === 'media_video') &&
      mediaVideoElRef.current &&
      mediaVideoElRef.current.paused
    ) {
      void mediaVideoElRef.current.play().catch(() => {});
    }
    updateProductionState({
      programSource: productionState.previewSource,
      previewSource: productionState.programSource,
    });
  };

  const handleTransition = () => {
    ensureAudioEngine();
    if (
      (productionState.previewSource === 'media2' ||
        productionState.previewSource === 'media_video') &&
      mediaVideoElRef.current &&
      mediaVideoElRef.current.paused
    ) {
      void mediaVideoElRef.current.play().catch(() => {});
    }
    transitionRef.current = {
      active: true,
      fromSource: productionState.programSource,
      startTime: performance.now(),
      durationMs: 600,
    };
    updateProductionState({
      programSource: productionState.previewSource,
      previewSource: productionState.programSource,
    });
  };

  // Built-in Producer device Camera 1 (phone camera + handheld mic)
  const notifyLocalCamReservation = useCallback((active: boolean) => {
    localCamReservedRef.current = active;
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'producer:local_cam', active }));
    }
  }, []);

  const stopLocalCamera = useCallback(() => {
    const s = cameraStreamsRef.current['cam1'];
    s?.getTracks().forEach((t) => t.stop());
    delete cameraStreamsRef.current['cam1'];
    const audioNode = sourceAudioNodesRef.current.get('cam1');
    if (audioNode) {
      try {
        audioNode.source.disconnect();
        audioNode.gain.disconnect();
        audioNode.monitorGain.disconnect();
      } catch {
        // Ignore
      }
      sourceAudioNodesRef.current.delete('cam1');
    }
    localCamActiveRef.current = false;
    setLocalCamActive(false);
    notifyLocalCamReservation(false);
    setStreamRev((r) => r + 1);
  }, [notifyLocalCamReservation]);

  const startLocalCamera = useCallback(
    async (facingOverride?: 'environment' | 'user', silentOnFail = false) => {
      ensureAudioEngine();
      const targetFacing = facingOverride || localFacingModeRef.current;

      // Release existing local camera stream first (critical on Android when switching Front <-> Back)
      const prevStream = cameraStreamsRef.current['cam1'];
      if (prevStream) {
        prevStream.getTracks().forEach((t) => t.stop());
        delete cameraStreamsRef.current['cam1'];
      }
      const prevNode = sourceAudioNodesRef.current.get('cam1');
      if (prevNode) {
        try {
          prevNode.source.disconnect();
          prevNode.gain.disconnect();
          prevNode.monitorGain.disconnect();
        } catch {
          // Ignore
        }
        sourceAudioNodesRef.current.delete('cam1');
      }

      const primaryAudio = buildAudioCaptureConstraints(
        selectedMicId || undefined,
        rawAudioModeRef.current,
        true,
      );
      const fallbackAudio = buildAudioCaptureConstraints(
        selectedMicId || undefined,
        rawAudioModeRef.current,
        false,
      );

      let stream: MediaStream | null = null;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: targetFacing },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: primaryAudio,
        });
      } catch {
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: targetFacing } },
            audio: fallbackAudio,
          });
        } catch {
          try {
            stream = await navigator.mediaDevices.getUserMedia({
              video: { facingMode: { ideal: targetFacing } },
              audio: true,
            });
          } catch {
            try {
              stream = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: { ideal: targetFacing } },
                audio: false,
              });
            } catch (err) {
              localCamActiveRef.current = false;
              setLocalCamActive(false);
              const errName = err instanceof Error ? err.name : '';
              if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
                notifyLocalCamReservation(false);
              }
              if (!silentOnFail) {
                setRecordingError(
                  'Could not access phone camera/mic. Allow Camera & Microphone permissions in browser settings.',
                );
              }
              return;
            }
          }
        }
      }

      refreshAudioDevices();
      cameraStreamsRef.current['cam1'] = stream;
      localCamActiveRef.current = true;
      setLocalCamActive(true);
      setLocalFacingMode(targetFacing);
      notifyLocalCamReservation(true);
      syncStreamAudioToMixer('cam1', stream);
      const vid = camVideoElsRef.current['cam1'];
      if (vid) {
        vid.srcObject = stream;
        void vid.play().catch(() => {});
      }
      setStreamRev((r) => r + 1);
    },
    [ensureAudioEngine, notifyLocalCamReservation, refreshAudioDevices, selectedMicId, syncStreamAudioToMixer],
  );

  // Live-update Producer audio capture when user selects a mixer/soundcard or toggles Original Audio
  const audioPrefMountedRef = useRef(false);
  useEffect(() => {
    const mode = productionState.audioSourceMode || (productionState.afv ? 'afv' : 'mix');
    const needsStandaloneMixer = mode === 'producer_mic';
    const shouldRefreshCam1Audio = audioPrefMountedRef.current && localCamActiveRef.current;
    audioPrefMountedRef.current = true;

    if (!needsStandaloneMixer) {
      const oldProdStream = producerAudioStreamRef.current;
      if (oldProdStream) {
        oldProdStream.getTracks().forEach((t) => t.stop());
        producerAudioStreamRef.current = null;
      }
      const oldProdNode = sourceAudioNodesRef.current.get('producer_mic');
      if (oldProdNode) {
        try {
          oldProdNode.source.disconnect();
          oldProdNode.gain.disconnect();
          oldProdNode.monitorGain.disconnect();
        } catch {
          // Ignore
        }
        sourceAudioNodesRef.current.delete('producer_mic');
      }
    }

    if (!needsStandaloneMixer && !shouldRefreshCam1Audio) return;

    let cancelled = false;
    void (async () => {
      ensureAudioEngine();
      let audioStream: MediaStream | null = null;
      try {
        audioStream = await navigator.mediaDevices.getUserMedia({
          video: false,
          audio: buildAudioCaptureConstraints(selectedMicId || undefined, rawAudioMode, true),
        });
      } catch {
        try {
          audioStream = await navigator.mediaDevices.getUserMedia({
            video: false,
            audio: buildAudioCaptureConstraints(undefined, rawAudioMode, false),
          });
        } catch {
          return;
        }
      }

      if (cancelled || !audioStream) {
        audioStream?.getTracks().forEach((t) => t.stop());
        return;
      }

      refreshAudioDevices();

      if (needsStandaloneMixer) {
        const prevProd = producerAudioStreamRef.current;
        if (prevProd) prevProd.getTracks().forEach((t) => t.stop());
        producerAudioStreamRef.current = audioStream;
        syncStreamAudioToMixer('producer_mic', audioStream);
        setStreamRev((r) => r + 1);
      } else if (shouldRefreshCam1Audio && cameraStreamsRef.current['cam1']) {
        const camStream = cameraStreamsRef.current['cam1'];
        const newAudioTrack = audioStream.getAudioTracks()[0];
        if (!newAudioTrack) return;
        const oldAudioTracks = camStream.getAudioTracks();
        oldAudioTracks.forEach((t) => {
          camStream.removeTrack(t);
          t.stop();
        });
        camStream.addTrack(newAudioTrack);
        const clonedStream = new MediaStream([newAudioTrack]);
        // Force syncStreamAudioToMixer to rebuild source node with the new track
        const existingNode = sourceAudioNodesRef.current.get('cam1');
        if (existingNode) {
          try {
            existingNode.source.disconnect();
            existingNode.gain.disconnect();
            existingNode.monitorGain.disconnect();
          } catch {
            // Ignore
          }
          sourceAudioNodesRef.current.delete('cam1');
        }
        syncStreamAudioToMixer('cam1', clonedStream);
        setStreamRev((r) => r + 1);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [ensureAudioEngine, productionState.afv, productionState.audioSourceMode, rawAudioMode, refreshAudioDevices, selectedMicId, syncStreamAudioToMixer]);

  const toggleLocalCamera = useCallback(async () => {
    if (localCamActiveRef.current) {
      stopLocalCamera();
      return;
    }
    await startLocalCamera();
  }, [startLocalCamera, stopLocalCamera]);

  const flipLocalCamera = useCallback(async () => {
    const nextFacing: 'environment' | 'user' =
      localFacingModeRef.current === 'environment' ? 'user' : 'environment';
    setLocalFacingMode(nextFacing);
    await startLocalCamera(nextFacing);
  }, [startLocalCamera]);

  // Automatically open device Camera 1 + handheld mic when entering Producer Studio
  useEffect(() => {
    let active = true;
    void (async () => {
      if (!active) return;
      await startLocalCamera('environment', true);
    })();
    return () => {
      active = false;
      const s = cameraStreamsRef.current['cam1'];
      if (s && localCamActiveRef.current) {
        s.getTracks().forEach((t) => t.stop());
        delete cameraStreamsRef.current['cam1'];
      }
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Recording Engine (MediaRecorder with Subscription Time Enforcement)
  const stopRecording = useCallback(() => {
    if (recIntervalRef.current) {
      window.clearInterval(recIntervalRef.current);
      recIntervalRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    updateProductionState({ isRecording: false });
  }, [updateProductionState]);

  const startRecording = async () => {
    ensureAudioEngine();
    if (audioCtxRef.current && audioCtxRef.current.state !== 'running') {
      await audioCtxRef.current.resume().catch(() => {});
    }
    // Guarantee every active camera & mixer audio track is wired & routed before capturing MediaRecorder
    for (const [camKey, stream] of Object.entries(cameraStreamsRef.current)) {
      syncStreamAudioToMixer(camKey, stream);
    }
    if (producerAudioStreamRef.current) {
      syncStreamAudioToMixer('producer_mic', producerAudioStreamRef.current);
    }
    applyAudioRouting();

    setRecordingError(null);
    const canvas = programCanvasRef.current;
    if (!canvas) return;

    const videoStream = canvas.captureStream(30);
    videoStream.getVideoTracks().forEach((t) => {
      t.contentHint = 'motion';
    });
    const tracks: MediaStreamTrack[] = [...videoStream.getVideoTracks()];
    if (audioDestRef.current) {
      const destAudioTracks = audioDestRef.current.stream.getAudioTracks();
      destAudioTracks.forEach((t) => {
        t.enabled = true;
      });
      tracks.push(...destAudioTracks);
    }
    const combined = new MediaStream(tracks);

    const preferMp4 = recordingContainerRef.current === 'mp4';
    const { mimeType, isNativeMp4 } = pickBestRecorderMime(preferMp4);

    try {
      recordedChunksRef.current = [];
      const recorder = new MediaRecorder(combined, {
        mimeType,
        videoBitsPerSecond: BITRATE_MAP[recordingQuality],
        audioBitsPerSecond: 128_000,
      });

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) recordedChunksRef.current.push(e.data);
      };

      recorder.onstop = () => {
        const rawBlob = new Blob(recordedChunksRef.current, { type: mimeType });
        const elapsedMs = Math.max(500, Date.now() - (recordingStartedAtRef.current || Date.now()));
        const durationSec = Math.max(1, Math.round(elapsedMs / 1000));
        const baseName = `finecast-${roomCode}-${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}`;

        setReadyMp4Download((prev) => {
          if (prev?.url.startsWith('blob:')) URL.revokeObjectURL(prev.url);
          return null;
        });
        setSavedRecordingModal((prev) => {
          if (prev?.previewUrl?.startsWith('blob:')) URL.revokeObjectURL(prev.previewUrl);
          if (prev?.downloadUrl?.startsWith('blob:') && prev.downloadUrl !== prev.previewUrl) {
            URL.revokeObjectURL(prev.downloadUrl);
          }
          return null;
        });

        // Always finalize MP4 through the server (+faststart & H.264/AAC check) so Android DownloadManager
        // receives a real HTTP attachment URL and indexes the file directly in Phone Files & Gallery.
        void (async () => {
          const localPreviewUrl =
            isNativeMp4 && rawBlob.size > 0 ? URL.createObjectURL(rawBlob) : null;

          if (recordingContainerRef.current === 'mp4') {
            setMp4Status(isNativeMp4 ? 'Saving MP4 to Phone (10%)...' : 'Preparing MP4 video (0%)...');
            setSavedRecordingModal({
              open: true,
              converting: true,
              progressPct: isNativeMp4 ? 12 : 4,
              stageLabel: isNativeMp4 ? 'Preparing MP4 download for Gallery...' : 'Preparing MP4 video...',
              fileName: `${baseName}.mp4`,
              downloadUrl: null,
              previewUrl: localPreviewUrl,
              mp4Blob: isNativeMp4 ? rawBlob : null,
              sizeBytes: rawBlob.size,
              durationSec,
              error: null,
            });
            try {
              const mp4Result = await convertVideoBlobToMp4(rawBlob, baseName, (pct, stage) => {
                const label =
                  stage === 'uploading'
                    ? `Preparing MP4 (${pct}%)...`
                    : stage === 'converting'
                      ? `Optimizing MP4 for Phone Gallery (${pct}%)...`
                      : `Finalizing MP4 (${pct}%)...`;
                setMp4Status(label);
                setSavedRecordingModal((prev) =>
                  prev ? { ...prev, progressPct: pct, stageLabel: label } : prev,
                );
              });
              const preferredUrl = mp4Result.serverDownloadUrl || mp4Result.downloadUrl;
              const previewUrl = mp4Result.downloadUrl || localPreviewUrl || preferredUrl;
              if (localPreviewUrl && previewUrl !== localPreviewUrl) {
                URL.revokeObjectURL(localPreviewUrl);
              }
              setMp4Status(null);
              setReadyMp4Download({ url: preferredUrl, fileName: mp4Result.fileName });
              setSavedRecordingModal({
                open: true,
                converting: false,
                progressPct: 100,
                stageLabel: 'MP4 Ready',
                fileName: mp4Result.fileName,
                downloadUrl: preferredUrl,
                previewUrl,
                mp4Blob: mp4Result.mp4Blob.size > 0 ? mp4Result.mp4Blob : rawBlob,
                sizeBytes: mp4Result.mp4Blob.size || rawBlob.size,
                durationSec,
                error: null,
              });
              triggerFileDownload(preferredUrl, mp4Result.fileName);
              return;
            } catch {
              setMp4Status(null);
              if (isNativeMp4 && localPreviewUrl) {
                const fileName = `${baseName}.mp4`;
                setReadyMp4Download({ url: localPreviewUrl, fileName });
                setSavedRecordingModal({
                  open: true,
                  converting: false,
                  progressPct: 100,
                  stageLabel: 'MP4 Ready (Offline Save)',
                  fileName,
                  downloadUrl: localPreviewUrl,
                  previewUrl: localPreviewUrl,
                  mp4Blob: rawBlob,
                  sizeBytes: rawBlob.size,
                  durationSec,
                  error: null,
                });
                triggerFileDownload(localPreviewUrl, fileName);
                return;
              }
            }
          }
          const finalBlob = await fixWebmDuration(rawBlob, elapsedMs).catch(() => rawBlob);
          const url = URL.createObjectURL(finalBlob);
          const webmName = `${baseName}.webm`;
          setSavedRecordingModal({
            open: true,
            converting: false,
            progressPct: 100,
            stageLabel: 'Saved Video Backup (.webm)',
            fileName: webmName,
            downloadUrl: url,
            previewUrl: url,
            mp4Blob: finalBlob,
            sizeBytes: finalBlob.size,
            durationSec,
            error:
              recordingContainerRef.current === 'mp4'
                ? 'Server MP4 converter unreachable — saved WebM backup cleanly.'
                : null,
          });
          triggerFileDownload(url, webmName);
        })();
      };

      recordingStartedAtRef.current = Date.now();
      // Omit timeslice for native MP4 so browser writes one clean contiguous non-fragmented MP4 file
      if (isNativeMp4) {
        recorder.start();
      } else {
        recorder.start(1000);
      }
      mediaRecorderRef.current = recorder;

      updateProductionState({ isRecording: true, recordingSeconds: 0 });
      const startedAt = recordingStartedAtRef.current;
      recIntervalRef.current = window.setInterval(() => {
        const elapsed = Math.floor((Date.now() - startedAt) / 1000);
        const maxSec = capabilities.maxRecordingSeconds;
        if (maxSec !== null && elapsed >= maxSec) {
          stopRecording();
          setUpgradeAlert(
            `Recording stopped at ${maxSec / 60} minutes (${capabilities.plan.toUpperCase()} Plan limit). Upgrade to Monthly or Lifetime for extended recording.`,
          );
          return;
        }
        updateProductionState({ recordingSeconds: elapsed });
      }, 1000);
    } catch (err: unknown) {
      setRecordingError(
        err instanceof Error ? err.message : 'Browser MediaRecorder failed to initialize.',
      );
    }
  };

  const toggleRecording = () => {
    if (productionState.isRecording) {
      stopRecording();
    } else {
      void startRecording();
    }
  };

  // Facebook Live RTMPS Broadcast Start & Stop (Single pinned /ws/rtmp connection)
  const handleStartFacebookLive = async (payload?: StartFacebookLivePayload) => {
    if (!firebaseUser) {
      setFbBroadcastError('Please sign in first.');
      return;
    }
    ensureAudioEngine();
    if (audioCtxRef.current?.state === 'suspended') {
      void audioCtxRef.current.resume().catch(() => {});
    }
    fbIntentionalStopRef.current = false;
    setFbBroadcastStatus('starting');
    setFbBroadcastError(null);

    try {
      const token = await getIdToken();
      if (!token) {
        setFbBroadcastStatus('error');
        setFbBroadcastError('Authentication expired. Please sign in again.');
        return;
      }

      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const rtmpWs = new WebSocket(`${proto}//${window.location.host}/ws/rtmp?direct=1`);
      rtmpWsRef.current = rtmpWs;

      const startRecorderPipeline = (maxDurationSeconds: number | null) => {
        const canvas = programCanvasRef.current;
        if (!canvas) return;
        const streamTracks = [...canvas.captureStream(30).getVideoTracks()];
        if (audioDestRef.current) {
          streamTracks.push(...audioDestRef.current.stream.getAudioTracks());
        }
        const stream = new MediaStream(streamTracks);
        const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus')
          ? 'video/webm;codecs=vp8,opus'
          : MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')
            ? 'video/webm;codecs=vp9,opus'
            : 'video/webm';
        const rec = new MediaRecorder(stream, {
          mimeType,
          videoBitsPerSecond: fbResolution === '1080p' ? 4_000_000 : 2_500_000,
        });
        rec.ondataavailable = (ev) => {
          if (ev.data.size > 0 && rtmpWs.readyState === WebSocket.OPEN) {
            rtmpWs.send(ev.data);
          }
        };
        rec.start(250);
        rtmpRecorderRef.current = rec;
        setFbLiveSeconds(0);
        updateProductionState({ isLive: true });

        if (fbLiveIntervalRef.current) {
          window.clearInterval(fbLiveIntervalRef.current);
        }
        const liveStartedAt = Date.now();
        const maxFbSec = maxDurationSeconds ?? capabilities.maxFacebookLiveSeconds;
        fbLiveIntervalRef.current = window.setInterval(() => {
          const elapsed = Math.floor((Date.now() - liveStartedAt) / 1000);
          if (typeof maxFbSec === 'number' && maxFbSec > 0 && elapsed >= maxFbSec) {
            void handleStopFacebookLive();
            const limitMsg = `Free 7-day trial stream reached the ${Math.round(maxFbSec / 60)}-minute limit. Subscribe to Monthly (KSh 1,500/mo) for unlimited streaming.`;
            setFbBroadcastError(limitMsg);
            setUpgradeAlert(limitMsg);
            return;
          }
          setFbLiveSeconds(elapsed);
        }, 1000);
      };

      rtmpWs.onopen = () => {
        rtmpWs.send(
          JSON.stringify({
            type: 'rtmp:start',
            idToken: token,
            mode: payload?.mode || 'oauth',
            serverUrl: payload?.serverUrl,
            streamKey: payload?.streamKey,
            title: fbStreamTitle,
            description: fbStreamDesc,
            resolution: fbResolution,
          }),
        );
      };

      rtmpWs.onmessage = (event) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(event.data as string) as Record<string, unknown>;
        } catch {
          return;
        }
        if (msg['type'] === 'rtmp:ready') {
          activeBroadcastIdRef.current = String(msg['broadcastId'] || '');
          const maxDur =
            typeof msg['maxDurationSeconds'] === 'number'
              ? (msg['maxDurationSeconds'] as number)
              : null;
          startRecorderPipeline(maxDur);
          return;
        }
        if (msg['type'] === 'rtmp:live') {
          setFbBroadcastStatus('live');
          return;
        }
        if (msg['type'] === 'rtmp:error' || msg['type'] === 'rtmp:limit_reached') {
          const errMsg = String(
            msg['error'] || 'Facebook RTMPS rejected the stream. Verify your Stream Key.',
          );
          fbIntentionalStopRef.current = true;
          if (fbLiveIntervalRef.current) {
            window.clearInterval(fbLiveIntervalRef.current);
            fbLiveIntervalRef.current = null;
          }
          if (rtmpRecorderRef.current && rtmpRecorderRef.current.state !== 'inactive') {
            rtmpRecorderRef.current.stop();
          }
          rtmpWs.close();
          setFbBroadcastStatus(msg['type'] === 'rtmp:limit_reached' ? 'idle' : 'error');
          setFbBroadcastError(errMsg);
          if (msg['type'] === 'rtmp:limit_reached') {
            setUpgradeAlert(errMsg);
          } else {
            setRecordingError(errMsg);
          }
          updateProductionState({ isLive: false });
        }
      };

      rtmpWs.onerror = () => {
        if (fbLiveIntervalRef.current) {
          window.clearInterval(fbLiveIntervalRef.current);
          fbLiveIntervalRef.current = null;
        }
        setFbBroadcastStatus('error');
        setFbBroadcastError('RTMPS relay connection error.');
        updateProductionState({ isLive: false });
      };

      rtmpWs.onclose = () => {
        if (fbLiveIntervalRef.current) {
          window.clearInterval(fbLiveIntervalRef.current);
          fbLiveIntervalRef.current = null;
        }
        if (rtmpRecorderRef.current && rtmpRecorderRef.current.state !== 'inactive') {
          rtmpRecorderRef.current.stop();
        }
        if (!fbIntentionalStopRef.current) {
          setFbBroadcastStatus((prev) => (prev === 'live' || prev === 'starting' ? 'error' : prev));
          setFbBroadcastError((prev) =>
            prev || 'Facebook stream connection closed. Check your Stream Key or internet connection.',
          );
          updateProductionState({ isLive: false });
        }
      };
    } catch {
      setFbBroadcastStatus('error');
      setFbBroadcastError('Failed to connect to Facebook Live API.');
    }
  };

  const handleStopFacebookLive = async () => {
    fbIntentionalStopRef.current = true;
    if (fbLiveIntervalRef.current) {
      window.clearInterval(fbLiveIntervalRef.current);
      fbLiveIntervalRef.current = null;
    }
    try {
      if (rtmpRecorderRef.current && rtmpRecorderRef.current.state !== 'inactive') {
        rtmpRecorderRef.current.stop();
      }
      if (rtmpWsRef.current?.readyState === WebSocket.OPEN) {
        rtmpWsRef.current.send(JSON.stringify({ type: 'rtmp:stop' }));
      }
      rtmpWsRef.current?.close();
    } finally {
      activeBroadcastIdRef.current = null;
      setFbBroadcastStatus('idle');
      setFbLiveSeconds(0);
      updateProductionState({ isLive: false });
    }
  };

  // Preset persistence helpers
  const persistPresets = async (next: {
    scenes?: ProductionScene[];
    names?: Record<string, string>;
    order?: string[];
    notes?: string;
  }) => {
    try {
      await optionalAuthFetch(`/api/rooms/${encodeURIComponent(roomCode)}/preset`, {
        method: 'PUT',
        body: JSON.stringify({
          ...(next.scenes ? { scenesJson: JSON.stringify(next.scenes) } : {}),
          ...(next.names || next.order
            ? {
                cameraConfigJson: JSON.stringify({
                  names: next.names || cameraNames,
                  order: next.order || cameraOrder,
                }),
              }
            : {}),
          ...(next.notes !== undefined ? { notesText: next.notes } : {}),
        }),
      });
    } catch {
      // Ignore
    }
  };

  const handleSendChat = (text: string) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'chat:send', message: text }));
    }
  };

  const formatTime = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const canvasDim = CANVAS_DIMS[recordingResolution];
  const visibleCameraSlots = cameraOrder.includes('cam4') ? cameraOrder : [...cameraOrder, 'cam4'];

  const activeImageAsset = mediaAssets.find((a) => a.id === activeImageId) || null;
  const activeVideoAsset = mediaAssets.find((a) => a.id === activeVideoId) || null;
  activeImageAssetRef.current = activeImageAsset;
  activeVideoAssetRef.current = activeVideoAsset;

  // Decode animated GIF frames cleanly for HTML5 Program/Preview canvas playback
  useEffect(() => {
    gifPlayerRef.current?.dispose();
    gifPlayerRef.current = null;
    if (
      activeImageAsset &&
      (activeImageAsset.mimeType === 'image/gif' || /\.gif$/i.test(activeImageAsset.name))
    ) {
      gifPlayerRef.current = new GifCanvasPlayer(activeImageAsset.url);
    }
    return () => {
      gifPlayerRef.current?.dispose();
      gifPlayerRef.current = null;
    };
  }, [activeImageAsset]);

  // Handle media file uploads (Images/GIFs + Videos capped at 3:30 / 210s)
  const handleUploadMedia = async (files: FileList) => {
    setMediaUploadError(null);
    for (const file of Array.from(files)) {
      const isVideo =
        file.type.startsWith('video/') || /\.(mp4|webm|mov|m4v|ogg)$/i.test(file.name);
      const isImage =
        file.type.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(file.name);

      if (!isVideo && !isImage) {
        setMediaUploadError(
          `Unsupported file "${file.name}". Upload PNG, JPG, WebP, GIF, MP4, or WebM.`,
        );
        continue;
      }

      const objectUrl = URL.createObjectURL(file);

      if (isImage) {
        const asset: MediaAsset = {
          id: crypto.randomUUID(),
          name: file.name,
          type: 'image',
          mimeType: file.type || (file.name.toLowerCase().endsWith('.gif') ? 'image/gif' : 'image/png'),
          url: objectUrl,
        };
        setMediaAssets((prev) => [...prev, asset]);
        setActiveImageId((prevId) => prevId || asset.id);
        continue;
      }

      // Probe video duration (Max 3:30 = 210 seconds)
      try {
        const durationSec = await new Promise<number>((resolve, reject) => {
          const probe = document.createElement('video');
          probe.preload = 'metadata';
          probe.onloadedmetadata = () => resolve(probe.duration);
          probe.onerror = () => reject(new Error('Invalid video file.'));
          probe.src = objectUrl;
        });

        if (Number.isFinite(durationSec) && durationSec > 210) {
          URL.revokeObjectURL(objectUrl);
          setMediaUploadError(
            `"${file.name}" is ${formatTime(Math.round(durationSec))} long. Maximum allowed video length is 03:30.`,
          );
          continue;
        }

        const asset: MediaAsset = {
          id: crypto.randomUUID(),
          name: file.name,
          type: 'video',
          mimeType: file.type,
          durationSeconds: Number.isFinite(durationSec) ? Math.round(durationSec) : undefined,
          url: objectUrl,
        };
        setMediaAssets((prev) => [...prev, asset]);
        setActiveVideoId((prevId) => prevId || asset.id);
      } catch {
        URL.revokeObjectURL(objectUrl);
        setMediaUploadError(`Could not load video "${file.name}". Try MP4 or WebM.`);
      }
    }
  };

  const meterSegments = 18;
  const activeLeftSegments = Math.round((meterLevels.left / 100) * meterSegments);
  const activeRightSegments = Math.round((meterLevels.right / 100) * meterSegments);

  return (
    <div
      className="bg-[#000000] text-[#F1F5F9] select-none overflow-hidden"
      style={
        isPortraitRotate
          ? {
              position: 'fixed',
              top: 0,
              left: `${viewportSize.w}px`,
              width: `${viewportSize.h}px`,
              height: `${viewportSize.w}px`,
              transform: 'rotate(90deg)',
              transformOrigin: 'top left',
              zIndex: 40,
            }
          : {
              width: '100%',
              height: '100dvh',
            }
      }
    >

      {/* Alert Toast Banner (MP4 Conversion / Ready Download / Subscription Limit / Recording Error / Director Cue / Camera Connected) */}
      {(mp4Status || readyMp4Download || upgradeAlert || recordingError || directorCueAlert || camConnectedAlert) && (
        <div
          className={`absolute top-2 left-1/2 -translate-x-1/2 z-30 flex items-center gap-3 rounded border px-3 py-1.5 text-xs shadow-lg ${
            mp4Status
              ? 'border-blue-500/60 bg-[#0D1524]/95 text-blue-200'
              : readyMp4Download && !upgradeAlert && !recordingError
                ? 'border-emerald-500/60 bg-[#0D1A12]/95 text-emerald-200'
                : camConnectedAlert && !upgradeAlert && !recordingError && !directorCueAlert
                  ? 'border-emerald-500/60 bg-[#0D1A12]/95 text-emerald-200'
                  : 'border-amber-500/60 bg-[#14171D]/95 text-amber-200'
          }`}
        >
          <AlertTriangle
            className={`h-3.5 w-3.5 shrink-0 ${
              mp4Status
                ? 'text-blue-400'
                : (readyMp4Download || camConnectedAlert) && !upgradeAlert && !recordingError && !directorCueAlert
                  ? 'text-emerald-400'
                  : 'text-amber-400'
            }`}
          />
          <span>
            {mp4Status ||
              (readyMp4Download && !upgradeAlert && !recordingError
                ? `MP4 Ready: ${readyMp4Download.fileName}`
                : upgradeAlert || recordingError || directorCueAlert || camConnectedAlert)}
          </span>
          {readyMp4Download && !mp4Status && (
            <a
              href={readyMp4Download.url}
              download={readyMp4Download.fileName}
              className="rounded bg-emerald-600 px-2.5 py-0.5 text-[11px] font-semibold text-white hover:bg-emerald-500"
            >
              Download MP4
            </a>
          )}
          {upgradeAlert && !mp4Status && (
            <button
              type="button"
              onClick={() => onNavigate('subscriptions')}
              className="rounded bg-blue-600 px-2 py-0.5 text-[11px] font-semibold text-white cursor-pointer"
            >
              Upgrade
            </button>
          )}
          {!mp4Status && (
            <button
              type="button"
              onClick={() => {
                setReadyMp4Download((prev) => {
                  if (prev?.url.startsWith('blob:')) URL.revokeObjectURL(prev.url);
                  return null;
                });
                setUpgradeAlert(null);
                setRecordingError(null);
                setDirectorCueAlert(null);
                setCamConnectedAlert(null);
              }}
              className="text-[#CBD5E1] hover:text-white cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}

      {/* EXACT SCREENSHOT-MATCHED 4-ZONE LANDSCAPE LAYOUT */}
      <div className="flex h-full w-full min-h-0 overflow-hidden bg-[#000000]">
        {/* 1. LEFT COLUMN: SCROLLABLE EQUAL-SIZED WINDOWS (CAM 1-4, MEDIA 1, MEDIA 2) */}
        <section
          ref={leftColumnRef}
          className="w-[29%] h-full min-h-0 flex flex-col gap-1.5 p-1.5 shrink-0 overflow-y-auto overscroll-contain touch-none select-none [&::-webkit-scrollbar]:w-1 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-[#3A3A3A]"
        >
          {visibleCameraSlots.map((camKey) => {
            const slotNum = Number(camKey.replace('cam', ''));
            const cam = cameras.find((c) => c.slot === slotNum);
            const hasLocal = camKey === 'cam1' && localCamActive;
            const isConnected = Boolean(cam || hasLocal);
            const isLocked = slotNum > capabilities.maxCameras;
            const isProgram = productionState.programSource === camKey;
            const isPreview = productionState.previewSource === camKey;

            return (
              <div
                key={camKey}
                onClick={() => {
                  if (suppressTileClickRef.current) return;
                  if (isLocked) {
                    setUpgradeAlert(
                      `Camera ${slotNum} requires an upgraded subscription plan.`,
                    );
                    return;
                  }
                  ensureAudioEngine();
                  const vid = camVideoElsRef.current[camKey];
                  if (vid && vid.paused && vid.srcObject) {
                    void vid.play().catch(() => {});
                  }
                  if (productionState.programSource !== camKey) {
                    transitionRef.current.active = false;
                    updateProductionState({
                      programSource: camKey,
                      previewSource: productionState.programSource,
                    });
                  }
                }}
                className={`relative h-[calc((100%-12px)/3)] min-h-[72px] shrink-0 flex bg-[#000000] overflow-hidden cursor-pointer border-2 transition-colors ${
                  isProgram
                    ? 'border-[#C90A24]'
                    : isPreview
                      ? 'border-[#6BAE45]'
                      : 'border-[#262626] hover:border-[#3A3A3A]'
                }`}
              >
                <div className="relative flex-1 h-full flex items-center justify-center bg-[#000000]">
                  <video
                    ref={(el) => {
                      camVideoElsRef.current[camKey] = el;
                    }}
                    autoPlay
                    playsInline
                    muted
                    className={`h-full w-full object-cover pointer-events-none ${isConnected ? 'opacity-100' : 'opacity-0 absolute inset-0'}`}
                  />
                  {!isConnected && (
                    <div className="flex flex-col items-center justify-center text-center px-2 gap-1.5">
                      {isLocked ? (
                        <div className="flex items-center gap-1.5 text-amber-400">
                          <Lock className="h-3.5 w-3.5" />
                          <span className="text-xs font-medium">Cam {slotNum} (Paid)</span>
                        </div>
                      ) : camKey === 'cam1' ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void startLocalCamera();
                            if (productionState.programSource !== 'cam1') {
                              updateProductionState({
                                programSource: 'cam1',
                                previewSource: productionState.programSource,
                              });
                            }
                          }}
                          className="inline-flex items-center gap-1.5 rounded border border-emerald-500/60 bg-emerald-950/60 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-900/70 cursor-pointer"
                        >
                          <Video className="h-3.5 w-3.5" />
                          <span>Open Phone Cam 1</span>
                        </button>
                      ) : (
                        <span className="text-xs sm:text-sm font-medium text-[#9CA3AF]">
                          Cam {slotNum} Waiting
                        </span>
                      )}
                    </div>
                  )}

                  {isConnected && (
                    <span className="absolute top-1 left-1.5 rounded bg-black/75 px-1.5 py-0.5 font-mono text-[10px] text-white">
                      Cam {slotNum}
                      {hasLocal ? ' (Phone)' : ''}
                      {isProgram ? ' · PGM' : isPreview ? ' · PVW' : ''}
                    </span>
                  )}

                  {hasLocal && (
                    <div className="absolute bottom-1 right-1.5 flex items-center gap-1">
                      <button
                        type="button"
                        title={
                          localFacingMode === 'environment'
                            ? 'Switch to Front Camera'
                            : 'Switch to Back Camera'
                        }
                        onClick={(e) => {
                          e.stopPropagation();
                          void flipLocalCamera();
                        }}
                        className="rounded bg-black/80 border border-[#3A3A3A] p-1 text-white hover:border-blue-400 cursor-pointer"
                      >
                        <SwitchCamera className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        title="Turn Off Phone Cam 1"
                        onClick={(e) => {
                          e.stopPropagation();
                          stopLocalCamera();
                        }}
                        className="rounded bg-black/80 border border-[#3A3A3A] p-1 text-red-400 hover:border-red-400 cursor-pointer"
                      >
                        <VideoOff className="h-3 w-3" />
                      </button>
                    </div>
                  )}
                </div>

                {/* Inner-right vertical signal/tally strip matching screenshot */}
                <div className="w-2.5 h-full border-l border-[#1C1C1C] bg-[#080808] flex flex-col justify-between p-[1px]">
                  {Array.from({ length: 8 }).map((_, idx) => (
                    <div
                      key={idx}
                      className={`w-full flex-1 my-[1px] ${
                        isProgram
                          ? 'bg-[#C90A24]/80'
                          : isPreview
                            ? 'bg-[#6BAE45]/80'
                            : isConnected
                              ? 'bg-[#22C55E]/60'
                              : 'bg-[#161616]'
                      }`}
                    />
                  ))}
                </div>
              </div>
            );
          })}

          {/* Media 1 Tile (Same height & tally strip as Cam 1-4; Click displays immediately in Live monitor) */}
          {(() => {
            const isM1Program =
              productionState.programSource === 'media1' ||
              productionState.programSource === 'media_image';
            const isM1Preview =
              productionState.previewSource === 'media1' ||
              productionState.previewSource === 'media_image';
            return (
              <div
                onClick={() => {
                  if (suppressTileClickRef.current) return;
                  ensureAudioEngine();
                  if (!activeImageAsset) {
                    setSettingsTab('media');
                    setSettingsOpen(true);
                    return;
                  }
                  transitionRef.current.active = false;
                  updateProductionState({
                    programSource: 'media1',
                    previewSource: productionState.programSource.startsWith('media')
                      ? productionState.previewSource
                      : productionState.programSource,
                  });
                }}
                title={
                  activeImageAsset
                    ? `Tap to display Media 1 Live: ${activeImageAsset.name}`
                    : 'Upload to Media 1 in Settings'
                }
                className={`relative h-[calc((100%-12px)/3)] min-h-[72px] shrink-0 flex bg-[#000000] overflow-hidden cursor-pointer border-2 transition-colors ${
                  isM1Program
                    ? 'border-[#C90A24]'
                    : isM1Preview
                      ? 'border-[#6BAE45]'
                      : 'border-[#262626] hover:border-[#3A3A3A]'
                }`}
              >
                <div className="relative flex-1 h-full flex items-center justify-center bg-[#000000]">
                  {activeImageAsset ? (
                    <img
                      ref={mediaImageElRef}
                      src={activeImageAsset.url}
                      alt={activeImageAsset.name}
                      draggable={false}
                      className="h-full w-full object-contain bg-black pointer-events-none"
                    />
                  ) : (
                    <div className="flex flex-col items-center justify-center text-center px-2 text-[#9CA3AF]">
                      <ImageIcon className="h-4 w-4 text-[#64748B] mb-0.5" />
                      <span className="text-xs sm:text-sm font-medium">Media 1</span>
                    </div>
                  )}
                  {activeImageAsset && (
                    <span className="absolute top-1 left-1.5 rounded bg-black/75 px-1.5 py-0.5 font-mono text-[10px] text-white">
                      Media 1{isM1Program ? ' · PGM' : isM1Preview ? ' · PVW' : ''}
                    </span>
                  )}
                </div>

                {/* Inner-right vertical signal/tally strip */}
                <div className="w-2.5 h-full border-l border-[#1C1C1C] bg-[#080808] flex flex-col justify-between p-[1px]">
                  {Array.from({ length: 8 }).map((_, idx) => (
                    <div
                      key={idx}
                      className={`w-full flex-1 my-[1px] ${
                        isM1Program
                          ? 'bg-[#C90A24]/80'
                          : isM1Preview
                            ? 'bg-[#6BAE45]/80'
                            : activeImageAsset
                              ? 'bg-[#22C55E]/60'
                              : 'bg-[#161616]'
                      }`}
                    />
                  ))}
                </div>
              </div>
            );
          })()}

          {/* Media 2 Tile (Same height & tally strip as Cam 1-4; Click plays & displays immediately in Live monitor) */}
          {(() => {
            const isM2Program =
              productionState.programSource === 'media2' ||
              productionState.programSource === 'media_video' ||
              productionState.programSource === 'media';
            const isM2Preview =
              productionState.previewSource === 'media2' ||
              productionState.previewSource === 'media_video' ||
              productionState.previewSource === 'media';
            return (
              <div
                onClick={() => {
                  if (suppressTileClickRef.current) return;
                  ensureAudioEngine();
                  if (!activeVideoAsset) {
                    setSettingsTab('media');
                    setSettingsOpen(true);
                    return;
                  }
                  transitionRef.current.active = false;
                  updateProductionState({
                    programSource: 'media2',
                    previewSource: productionState.programSource.startsWith('media')
                      ? productionState.previewSource
                      : productionState.programSource,
                  });
                  const el = mediaVideoElRef.current;
                  if (el && el.paused) {
                    void el.play().catch(() => {});
                  }
                }}
                title={
                  activeVideoAsset
                    ? `Tap to play & display Media 2 Live: ${activeVideoAsset.name}`
                    : 'Upload to Media 2 (max 03:30) in Settings'
                }
                className={`relative h-[calc((100%-12px)/3)] min-h-[72px] shrink-0 flex bg-[#000000] overflow-hidden cursor-pointer border-2 transition-colors ${
                  isM2Program
                    ? 'border-[#C90A24]'
                    : isM2Preview
                      ? 'border-[#6BAE45]'
                      : 'border-[#262626] hover:border-[#3A3A3A]'
                }`}
              >
                <div className="relative flex-1 h-full flex items-center justify-center bg-[#000000]">
                  <video
                    ref={mediaVideoElRef}
                    src={activeVideoAsset?.url || undefined}
                    preload="auto"
                    loop
                    playsInline
                    muted={!mediaVideoAudioWiredRef.current}
                    onLoadedData={(e) => {
                      const el = e.currentTarget;
                      if (
                        el.paused &&
                        el.currentTime === 0 &&
                        Number.isFinite(el.duration) &&
                        el.duration > 0.2
                      ) {
                        el.currentTime = 0.1;
                      }
                    }}
                    onPlay={() => setMediaPlaying(true)}
                    onPause={() => setMediaPlaying(false)}
                    className={`h-full w-full object-contain bg-black pointer-events-none ${
                      activeVideoAsset
                        ? 'opacity-100'
                        : 'opacity-0 absolute inset-0'
                    }`}
                  />
                  {!activeVideoAsset && (
                    <div className="flex flex-col items-center justify-center text-center px-2 text-[#9CA3AF]">
                      <Film className="h-4 w-4 text-[#64748B] mb-0.5" />
                      <span className="text-xs sm:text-sm font-medium">Media 2</span>
                    </div>
                  )}
                  {activeVideoAsset && (
                    <>
                      <span className="absolute top-1 left-1.5 rounded bg-black/75 px-1.5 py-0.5 font-mono text-[10px] text-white">
                        Media 2{isM2Program ? ' · PGM' : isM2Preview ? ' · PVW' : ''}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          ensureAudioEngine();
                          const el = mediaVideoElRef.current;
                          if (!el) return;
                          if (el.paused) void el.play().catch(() => {});
                          else el.pause();
                        }}
                        title={mediaPlaying ? 'Pause Media 2' : 'Play Media 2'}
                        className="absolute bottom-1 right-1 rounded bg-blue-600/90 hover:bg-blue-500 p-1 text-white cursor-pointer"
                      >
                        {mediaPlaying ? (
                          <Pause className="h-3 w-3" />
                        ) : (
                          <Play className="h-3 w-3" />
                        )}
                      </button>
                    </>
                  )}
                </div>

                {/* Inner-right vertical signal/tally strip */}
                <div className="w-2.5 h-full border-l border-[#1C1C1C] bg-[#080808] flex flex-col justify-between p-[1px]">
                  {Array.from({ length: 8 }).map((_, idx) => (
                    <div
                      key={idx}
                      className={`w-full flex-1 my-[1px] ${
                        isM2Program
                          ? 'bg-[#C90A24]/80'
                          : isM2Preview
                            ? 'bg-[#6BAE45]/80'
                            : activeVideoAsset
                              ? 'bg-[#22C55E]/60'
                              : 'bg-[#161616]'
                      }`}
                    />
                  ))}
                </div>
              </div>
            );
          })()}
        </section>

        {/* 2. MIDDLE STRIP: ORIGINAL FINECAST STUDIO HUB, ROOM PIN & TELEMETRY */}
        <section className="w-[14%] min-w-[112px] sm:min-w-[120px] h-full flex flex-col items-center justify-between py-2 px-1 sm:px-1.5 shrink-0 border-x border-[#161616] bg-[#030406]">
          {/* Top BACK + MENU + HELP + CHAT Row */}
          <div className="w-full space-y-1">
            <div className="w-full grid grid-cols-2 gap-1">
              <button
                type="button"
                onClick={onBack}
                aria-label="Back to Studio Menu"
                title="Back to Studio Menu"
                className="flex items-center justify-center gap-0.5 border border-[#262626] bg-[#0B0D10] hover:border-[#4B5563] hover:bg-[#12151B] py-1.5 px-1 text-[9px] font-mono font-semibold tracking-wider text-[#D1D5DB] hover:text-white cursor-pointer transition-colors"
              >
                <ChevronLeft className="h-3 w-3 shrink-0" />
                <span>BACK</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setSettingsTab('collection');
                  setSettingsOpen(true);
                }}
                aria-label="Open Production Settings"
                className="flex items-center justify-center gap-1 border border-[#262626] bg-[#0B0D10] hover:border-[#4B5563] hover:bg-[#12151B] py-1.5 px-1 text-[9px] font-mono font-semibold tracking-wider text-[#D1D5DB] hover:text-white cursor-pointer transition-colors"
              >
                <SlidersHorizontal className="h-3 w-3 text-[#6BAE45] shrink-0" />
                <span>MENU</span>
              </button>
            </div>
            <div className="w-full grid grid-cols-2 gap-1">
              <button
                type="button"
                onClick={() => setHelpOpen(true)}
                aria-label="Open Producer Help Guide"
                className="flex items-center justify-center gap-1 border border-emerald-600/40 bg-emerald-950/30 hover:border-emerald-400 py-1 px-1 text-[9px] font-mono font-semibold tracking-wider text-emerald-300 cursor-pointer transition-colors"
              >
                <HelpCircle className="h-3 w-3 shrink-0" />
                <span>HELP</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setQuickDrawerOpen((o) => !o);
                  setUnreadChat(0);
                }}
                aria-label="Crew Chat and Quick Controls"
                title="Crew Chat & Tools"
                className="relative flex items-center justify-center gap-1 border border-[#262626] bg-[#0B0D10] hover:border-blue-500 py-1 px-1 text-[9px] font-mono font-semibold tracking-wider text-[#D1D5DB] hover:text-white cursor-pointer transition-colors"
              >
                <MessageSquare className="h-3 w-3 text-blue-400 shrink-0" />
                <span>CHAT</span>
                {unreadChat > 0 && (
                  <span className="h-1.5 w-1.5 rounded-full bg-[#C90A24]" />
                )}
              </button>
            </div>
          </div>

          {/* Center Original FineCast Emblem + Room PIN Module + LIVE Button */}
          <div className="w-full flex-1 min-h-0 flex flex-col items-center justify-evenly text-center gap-1 py-1">
            {/* Original FineCast Media Emblem (Broadcast Lens & 3-Color Signal Spectrum) */}
            <div className="flex flex-col items-center select-none">
              <svg
                width="40"
                height="28"
                viewBox="0 0 44 32"
                fill="none"
                aria-hidden="true"
              >
                <rect
                  x="1"
                  y="1"
                  width="42"
                  height="30"
                  rx="4"
                  fill="#0B0D10"
                  stroke="#2E3440"
                  strokeWidth="1.5"
                />
                {/* Left broadcast aperture ring */}
                <circle cx="13" cy="16" r="6.5" stroke="#FFFFFF" strokeWidth="1.8" />
                <circle cx="13" cy="16" r="2.6" fill="#C90A24" />
                {/* Right vertical signal bars using studio palette */}
                <rect x="24" y="13" width="3.5" height="10" rx="1" fill="#4B5563" />
                <rect x="29.5" y="8" width="3.5" height="15" rx="1" fill="#6BAE45" />
                <rect x="35" y="10.5" width="3.5" height="12.5" rx="1" fill="#C90A24" />
              </svg>
              <div className="mt-1 font-display text-xs sm:text-sm font-bold tracking-wider text-white leading-none">
                FINECAST
              </div>
              <div className="mt-0.5 flex w-full items-center justify-center gap-1">
                <span className="h-[2px] w-3 bg-[#4B5563]" />
                <span className="text-[7px] font-mono tracking-[0.22em] text-[#9CA3AF]">
                  STUDIO
                </span>
                <span className="h-[2px] w-3 bg-[#C90A24]" />
              </div>
            </div>

            {/* Room PIN Pairing Box */}
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard.writeText(roomCode);
                setCopied(true);
                window.setTimeout(() => setCopied(false), 1500);
              }}
              title="Tap to copy Room Code"
              className="w-full border border-[#262626] bg-[#090B0E] hover:border-[#6BAE45]/70 px-1.5 py-1.5 flex flex-col items-center gap-0.5 cursor-pointer transition-colors"
            >
              <div className="flex items-center gap-1.5 text-[8px] font-mono tracking-[0.2em] text-[#9CA3AF]">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    wsConnected ? 'bg-[#00E600]' : 'bg-[#4B5563]'
                  }`}
                />
                <span>ROOM PIN</span>
              </div>
              <span className="font-mono text-lg sm:text-xl font-bold tracking-[0.14em] text-white leading-none">
                {roomCode}
              </span>
              <span className="text-[8px] font-mono text-[#6BAE45]">
                {copied ? 'COPIED!' : `${cameras.length}/4 CAMS`}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                const inviteUrl = `${window.location.origin}/?mode=app&view=director&room=${encodeURIComponent(roomCode)}`;
                if (navigator.share) {
                  void navigator
                    .share({
                      title: `FINECAST Room ${roomCode}`,
                      text: `Join Director Room ${roomCode}`,
                      url: inviteUrl,
                    })
                    .catch(() => {
                      void navigator.clipboard.writeText(inviteUrl);
                      setCopied(true);
                      window.setTimeout(() => setCopied(false), 1800);
                    });
                } else {
                  void navigator.clipboard.writeText(inviteUrl);
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 1800);
                }
              }}
              title="Share exact Director invite link for this server"
              className="w-full border border-[#262626] bg-[#0B0D10] hover:border-[#4B5563] py-1 px-1 text-[8px] font-mono tracking-wider text-[#9CA3AF] hover:text-white cursor-pointer"
            >
              {copied ? 'LINK COPIED' : 'INVITE LINK'}
            </button>

            <div className="w-full flex flex-col items-center gap-1">
              <div className="text-[9px] font-mono leading-tight text-[#8E929B]">
                <span className={fbBroadcastStatus === 'live' ? 'text-[#C90A24] font-bold' : ''}>
                  {fbBroadcastStatus === 'live'
                    ? 'ON AIR · LIVE'
                    : wsConnected
                      ? 'ONLINE · SYNCED'
                      : 'CONNECTING...'}
                </span>
              </div>

              {/* LIVE Button under ONLINE · SYNCED with Red background */}
              <button
                type="button"
                onClick={() => setFbModalOpen(true)}
                className={`w-full py-1.5 px-2 text-[10px] font-bold tracking-wider text-white transition-colors cursor-pointer ${
                  fbBroadcastStatus === 'live'
                    ? 'bg-[#E0102C] ring-1 ring-white/50 animate-pulse'
                    : 'bg-[#C90A24] hover:bg-[#E0102C] active:bg-[#AA081E]'
                }`}
              >
                {fbBroadcastStatus === 'live' ? `LIVE · ${formatTime(fbLiveSeconds)}` : 'LIVE'}
              </button>
            </div>
          </div>

          {/* Bottom Compact Broadcast Telemetry Strip */}
          <div className="w-full grid grid-cols-2 gap-1 text-[9px] font-mono">
            <div className="border border-[#1E222A] bg-[#090B0E] py-1 px-1 text-center">
              <div className="text-[7px] text-[#6B7280]">FPS</div>
              <div className="font-bold text-[#6BAE45]">{telemetry.fps}</div>
            </div>
            <div className="border border-[#1E222A] bg-[#090B0E] py-1 px-1 text-center">
              <div className="text-[7px] text-[#6B7280]">PWR</div>
              <div className="font-bold text-[#00E600]">{batteryPct ?? 100}%</div>
            </div>
          </div>
        </section>

        {/* 3. RIGHT AREA: LARGE PROGRAM MONITOR + BOTTOM MIXER & CUT/TRANSITION/REC */}
        <section className="flex-1 min-w-0 h-full flex flex-col gap-2 py-1.5 pr-1.5">
          {/* Top: Large Program Output Monitor */}
          <div className="relative flex-[2] min-h-0 border border-[#333333] bg-[#000000] flex items-center justify-center overflow-hidden">
            <canvas
              ref={programCanvasRef}
              width={canvasDim.width}
              height={canvasDim.height}
              className="h-full w-full object-contain"
            />

            {productionState.previewSource !== productionState.programSource && (
              <span className="absolute top-2 left-2.5 rounded bg-black/75 px-2 py-0.5 font-mono text-[10px] text-[#6BAE45]">
                NEXT:{' '}
                {(
                  cameraNames[productionState.previewSource] ||
                  (productionState.previewSource === 'media1' ||
                  productionState.previewSource === 'media_image'
                    ? 'MEDIA 1'
                    : productionState.previewSource === 'media2' ||
                        productionState.previewSource === 'media_video' ||
                        productionState.previewSource === 'media'
                      ? 'MEDIA 2'
                      : productionState.previewSource)
                ).toUpperCase()}
              </span>
            )}

            {productionState.isRecording && (
              <span className="absolute top-2 right-2.5 rounded bg-[#C90A24] px-2 py-0.5 font-mono text-[10px] font-bold text-white">
                REC {formatTime(productionState.recordingSeconds)}
              </span>
            )}

            {(overlayState.enabled ||
              overlayState.title.trim() ||
              overlayState.subtitle.trim() ||
              overlayState.runningText.trim() ||
              (overlayState.topRightTag || '').trim() ||
              overlayState.logoDataUrl ||
              overlayState.customLowerThirdUrl) && (
              <button
                type="button"
                onClick={() =>
                  handleUpdateOverlay({
                    ...overlayState,
                    enabled: !overlayState.enabled,
                  })
                }
                className={`absolute bottom-2 right-2.5 rounded px-2.5 py-1 font-mono text-[9.5px] font-bold text-white shadow cursor-pointer transition-colors ${
                  overlayState.enabled
                    ? 'bg-[#C90A24]/95 hover:bg-[#E0102C]'
                    : 'bg-[#15181F]/90 border border-[#343B48] hover:border-[#6BAE45] text-[#CBD5E1]'
                }`}
              >
                {overlayState.enabled ? 'LOWER 3RD ON · OFF' : 'LOWER 3RD · GO LIVE'}
              </button>
            )}
          </div>

          {/* Bottom: Vertical L/R Audio Meters with Centered AFV Controls + Square CUT / TRANSITION / REC */}
          <div className="flex-1 min-h-[100px] sm:min-h-[108px] max-h-[168px] flex gap-1.5 sm:gap-2">
            {/* Vertical Stereo Meters (L left | AFV Center | R right) */}
            <div className="w-[35%] min-w-[132px] sm:min-w-[152px] h-full bg-[#101010] border border-[#222222] px-1.5 sm:px-2 py-1.5 flex items-stretch gap-1.5 sm:gap-2">
              {/* Left Channel Vertical LED Bar */}
              <div className="flex flex-col items-center gap-1 w-3 sm:w-3.5 shrink-0 h-full">
                <div className="flex-1 w-2 sm:w-2.5 flex flex-col-reverse gap-[1.5px] min-h-0">
                  {Array.from({ length: meterSegments }).map((_, idx) => {
                    const lit = idx < activeLeftSegments;
                    const color =
                      idx >= meterSegments - 3
                        ? 'bg-[#EF4444]'
                        : idx >= meterSegments - 6
                          ? 'bg-[#EAB308]'
                          : 'bg-[#22C55E]';
                    return (
                      <div
                        key={idx}
                        className={`w-full flex-1 ${lit ? color : 'bg-[#262626]'}`}
                      />
                    );
                  })}
                </div>
                <span className="font-mono text-[9px] font-bold text-[#9CA3AF] leading-none">
                  L
                </span>
              </div>

              {/* Center AFV / Mic Source & Audio Monitoring Controls */}
              <div className="flex-1 min-w-0 flex flex-col items-center justify-center gap-1.5 text-center">
                <div
                  className="flex items-center justify-center gap-1"
                  title="AFV = Audio Follow Video (switches mic automatically with the Live camera)"
                >
                  <span
                    className={`h-2 w-2 shrink-0 inline-block ${
                      (productionState.audioSourceMode || 'afv') === 'afv'
                        ? 'bg-[#00E600]'
                        : (productionState.audioSourceMode || 'afv') === 'mix'
                          ? 'bg-[#EAB308]'
                          : 'bg-[#C90A24]'
                    }`}
                  />
                  <span className="font-mono text-[9px] font-bold tracking-wider text-[#CBD5E1]">
                    AFV
                  </span>
                  <span className="font-mono text-[8px] text-[#64748B] hidden sm:inline">
                    · {rawAudioMode ? 'ORIG' : 'MIC'}
                  </span>
                </div>

                <select
                  aria-label="Choose Camera or Mixer Audio Source"
                  title="Choose AFV (Auto Follow Video), Mixer / Line-In, or a single Camera Mic"
                  value={productionState.audioSourceMode || (productionState.afv ? 'afv' : 'mix')}
                  onChange={(e) => {
                    ensureAudioEngine();
                    if (audioCtxRef.current?.state === 'suspended') {
                      void audioCtxRef.current.resume().catch(() => {});
                    }
                    const nextMode = e.target.value as AudioSourceMode;
                    updateProductionState({
                      audioSourceMode: nextMode,
                      afv: nextMode === 'afv',
                    });
                  }}
                  className="w-full bg-[#181A1F] border border-[#2C313C] px-1 py-1 text-[9px] sm:text-[10px] font-mono font-semibold text-[#E5E7EB] text-center focus:outline-none focus:border-[#6BAE45] cursor-pointer"
                >
                  <option value="afv">AFV (FOLLOW CAM)</option>
                  <option value="producer_mic">MIXER / LINE-IN</option>
                  <option value="cam1">CAM 1 ORIGINAL</option>
                  <option value="cam2">CAM 2 ORIGINAL</option>
                  <option value="cam3">CAM 3 ORIGINAL</option>
                  <option value="cam4">CAM 4 ORIGINAL</option>
                  <option value="mix">MIX ALL MICS</option>
                </select>

                <div className="w-full grid grid-cols-2 gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      ensureAudioEngine();
                      if (audioCtxRef.current?.state === 'suspended') {
                        void audioCtxRef.current.resume().catch(() => {});
                      }
                      setMonitorAudio((m) => !m);
                    }}
                    title={
                      monitorAudio
                        ? 'Speaker Monitoring ON (Tap to mute)'
                        : 'Speaker Monitoring OFF (Tap to unmute)'
                    }
                    className={`inline-flex items-center justify-center gap-0.5 py-1 border text-[8.5px] font-mono font-semibold cursor-pointer ${
                      monitorAudio
                        ? 'border-[#6BAE45]/70 bg-[#132210] text-[#6BAE45]'
                        : 'border-[#2C313C] bg-[#181A1F] text-[#9CA3AF]'
                    }`}
                  >
                    {monitorAudio ? (
                      <Volume2 className="h-2.5 w-2.5 shrink-0" />
                    ) : (
                      <VolumeX className="h-2.5 w-2.5 shrink-0" />
                    )}
                    <span>{monitorAudio ? 'SPK' : 'MUTE'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setSettingsTab('audio');
                      setSettingsOpen(true);
                    }}
                    className="border border-[#2C313C] bg-[#181A1F] py-1 text-[8.5px] font-mono font-semibold tracking-wider text-[#9CA3AF] hover:text-white cursor-pointer"
                  >
                    AUDIO
                  </button>
                </div>
              </div>

              {/* Right Channel Vertical LED Bar */}
              <div className="flex flex-col items-center gap-1 w-3 sm:w-3.5 shrink-0 h-full">
                <div className="flex-1 w-2 sm:w-2.5 flex flex-col-reverse gap-[1.5px] min-h-0">
                  {Array.from({ length: meterSegments }).map((_, idx) => {
                    const lit = idx < activeRightSegments;
                    const color =
                      idx >= meterSegments - 3
                        ? 'bg-[#EF4444]'
                        : idx >= meterSegments - 6
                          ? 'bg-[#EAB308]'
                          : 'bg-[#22C55E]';
                    return (
                      <div
                        key={idx}
                        className={`w-full flex-1 ${lit ? color : 'bg-[#262626]'}`}
                      />
                    );
                  })}
                </div>
                <span className="font-mono text-[9px] font-bold text-[#9CA3AF] leading-none">
                  R
                </span>
              </div>
            </div>

            {/* CUT | TRANSITION | REC Square Boxes */}
            <div className="flex-1 min-w-0 h-full grid grid-cols-3 gap-1 sm:gap-2 items-center justify-items-center">
              <button
                type="button"
                onClick={handleCut}
                className="w-full max-w-[96px] aspect-square flex items-center justify-center bg-[#6D6D6D] hover:bg-[#7D7D7D] active:bg-[#5E5E5E] text-white text-[10px] sm:text-xs font-bold tracking-wide px-1 cursor-pointer transition-colors"
              >
                CUT
              </button>

              <button
                type="button"
                onClick={handleTransition}
                className="w-full max-w-[96px] aspect-square flex items-center justify-center bg-[#6BAE45] hover:bg-[#7AC052] active:bg-[#5D983B] text-white text-[7.5px] sm:text-[9px] md:text-[10.5px] lg:text-[11px] font-bold tracking-normal px-0.5 text-center leading-none whitespace-nowrap cursor-pointer transition-colors"
              >
                TRANSITION
              </button>

              <button
                type="button"
                onClick={toggleRecording}
                className="w-full max-w-[96px] aspect-square flex flex-col items-center justify-center bg-[#C90A24] hover:bg-[#DF122E] active:bg-[#AA081E] text-white text-[10px] sm:text-xs font-bold tracking-wide px-1 cursor-pointer transition-colors"
              >
                <span>REC</span>
                {productionState.isRecording && (
                  <span className="mt-0.5 font-mono text-[9px] font-normal">
                    {formatTime(productionState.recordingSeconds)}
                  </span>
                )}
              </button>
            </div>
          </div>
        </section>

      </div>

      {/* QUICK CREW CHAT & STUDIO TOOLS SLIDE-OVER */}
      {quickDrawerOpen && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setQuickDrawerOpen(false);
          }}
          className="absolute inset-0 z-50 flex justify-end bg-black/75"
        >
          <div className="flex h-full max-h-full w-full max-w-[380px] flex-col border-l border-[#262626] bg-[#101216] p-4 gap-3 overflow-hidden">
            <div className="flex items-center justify-between border-b border-[#22262E] pb-2.5">
              <div className="flex items-center gap-2 text-xs font-bold text-white">
                <MessageSquare className="h-4 w-4 text-blue-400" />
                <span>CREW CHAT &amp; QUICK TOOLS</span>
              </div>
              <button
                type="button"
                onClick={() => setQuickDrawerOpen(false)}
                className="rounded p-1 text-[#9CA3AF] hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2 text-[11px]">
              <button
                type="button"
                onClick={() => void toggleLocalCamera()}
                className={`flex items-center justify-center gap-1.5 rounded border py-2 font-medium cursor-pointer ${
                  localCamActive
                    ? 'border-emerald-500 bg-emerald-950/40 text-emerald-300'
                    : 'border-[#2C313C] bg-[#161920] text-[#E2E8F0]'
                }`}
              >
                <Video className="h-3.5 w-3.5" />
                <span>{localCamActive ? 'Stop Cam 1' : 'Use Device Cam 1'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setQuickDrawerOpen(false);
                  setSettingsTab('collection');
                  setSettingsOpen(true);
                }}
                className="rounded bg-blue-600 py-2 font-semibold text-white cursor-pointer"
              >
                All Settings
              </button>

              <button
                type="button"
                onClick={() => {
                  const dirUrl = `${window.location.origin}/?mode=app&view=director&room=${encodeURIComponent(roomCode)}`;
                  void navigator.clipboard.writeText(dirUrl);
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 1800);
                }}
                className="rounded border border-[#2C313C] bg-[#161920] py-2 font-semibold text-emerald-300 cursor-pointer"
              >
                {copied ? 'Director Link Copied' : 'Copy Director Link'}
              </button>

              <button
                type="button"
                onClick={() => {
                  const camUrl = `${window.location.origin}/?mode=app&view=camera&room=${encodeURIComponent(roomCode)}`;
                  void navigator.clipboard.writeText(camUrl);
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 1800);
                }}
                className="rounded border border-[#2C313C] bg-[#161920] py-2 font-semibold text-blue-300 cursor-pointer"
              >
                {copied ? 'Camera Link Copied' : 'Copy Camera Link'}
              </button>

              <button
                type="button"
                onClick={() => {
                  setQuickDrawerOpen(false);
                  setSettingsTab('graphics');
                  setSettingsOpen(true);
                }}
                className={`rounded border py-2 font-semibold cursor-pointer ${
                  overlayState.enabled
                    ? 'border-red-500/60 bg-red-950/40 text-red-200'
                    : 'border-[#2C313C] bg-[#161920] text-[#E2E8F0]'
                }`}
              >
                {overlayState.enabled ? 'Lower Third & GFX (ON)' : 'Lower Third & GFX'}
              </button>

              <button
                type="button"
                onClick={() => {
                  setQuickDrawerOpen(false);
                  setHelpOpen(true);
                }}
                className="flex items-center justify-center gap-1.5 rounded border border-emerald-500/40 bg-emerald-950/30 py-2 font-semibold text-emerald-300 cursor-pointer"
              >
                <HelpCircle className="h-3.5 w-3.5" />
                <span>Studio Help</span>
              </button>

              {!firebaseUser ? (
                <button
                  type="button"
                  onClick={() => void login()}
                  className="col-span-2 rounded border border-emerald-500/40 bg-emerald-950/30 py-2 font-semibold text-emerald-300 cursor-pointer"
                >
                  Sign In ({capabilities.plan.toUpperCase()} Plan)
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onNavigate('subscriptions')}
                  className="col-span-2 rounded border border-[#2C313C] bg-[#161920] py-2 font-mono text-[#CBD5E1] cursor-pointer"
                >
                  Plan: {capabilities.plan.toUpperCase()} · Manage Subscription
                </button>
              )}
            </div>

            <div className="text-[11px] text-[#94A3B8] flex justify-between px-1">
              <span>Directors connected: {directorCount}</span>
              <span>Room: {roomCode}</span>
            </div>

            <div className="flex-1 min-h-0">
              <StudioChatPanel
                messages={messages}
                role="producer"
                connected={wsConnected}
                onSendMessage={handleSendChat}
              />
            </div>
          </div>
        </div>
      )}

      {/* SETTINGS DRAWER */}
      <SettingsDrawer
        open={settingsOpen}
        initialTab={settingsTab}
        onClose={() => setSettingsOpen(false)}
        roomCode={roomCode}
        capabilities={capabilities}
        cameras={cameras}
        cameraNames={cameraNames}
        onRenameCamera={(k, name) => {
          const next = { ...cameraNames, [k]: name };
          setCameraNames(next);
          void persistPresets({ names: next });
        }}
        cameraOrder={cameraOrder}
        onMoveCamera={(k, dir) => {
          const idx = cameraOrder.indexOf(k);
          const swap = idx + dir;
          if (idx < 0 || swap < 0 || swap >= cameraOrder.length) return;
          const next = [...cameraOrder];
          [next[idx], next[swap]] = [next[swap], next[idx]];
          setCameraOrder(next);
          void persistPresets({ order: next });
        }}
        productionLayout={productionLayout}
        onChangeLayout={setProductionLayout}
        onDisconnectCamera={(cid) => {
          const pc = cameraPeersRef.current.get(cid);
          pc?.close();
          cameraPeersRef.current.delete(cid);
        }}
        productionState={productionState}
        onUpdateProductionState={updateProductionState}
        audioInputs={audioInputs}
        audioOutputs={audioOutputs}
        selectedMicId={selectedMicId}
        onSelectMic={setSelectedMicId}
        selectedOutputId={selectedOutputId}
        onSelectOutput={setSelectedOutputId}
        monitorAudio={monitorAudio}
        onToggleMonitorAudio={() => {
          ensureAudioEngine();
          setMonitorAudio((m) => !m);
        }}
        rawAudioMode={rawAudioMode}
        onToggleRawAudioMode={() => {
          ensureAudioEngine();
          setRawAudioMode((prev) => {
            const next = !prev;
            saveRawAudioPreference(next);
            return next;
          });
        }}
        onRefreshAudioDevices={refreshAudioDevices}
        recordingQuality={recordingQuality}
        onChangeRecordingQuality={setRecordingQuality}
        recordingResolution={recordingResolution}
        onChangeRecordingResolution={setRecordingResolution}
        recordingContainer={recordingContainer}
        onChangeRecordingContainer={setRecordingContainer}
        recordingFormat={
          pickBestRecorderMime(recordingContainer === 'mp4').isNativeMp4
            ? 'Direct MP4 (H.264 + AAC · Instant Save)'
            : MediaRecorder.isTypeSupported('video/webm;codecs=h264,opus')
              ? 'H.264/Opus -> MP4 (H.264/AAC)'
              : 'WebM -> MP4 (H.264/AAC)'
        }
        onToggleRecord={toggleRecording}
        scenes={scenes}
        onSaveScenes={(next) => {
          setScenes(next);
          void persistPresets({ scenes: next });
        }}
        onActivateScene={(sc) => {
          setProductionLayout(sc.layout);
          updateProductionState({
            programSource: sc.primarySource,
            activeSceneName: sc.name,
          });
        }}
        mediaAssets={mediaAssets}
        activeImageId={activeImageId}
        activeVideoId={activeVideoId}
        mediaPlaying={mediaPlaying}
        mediaUploadError={mediaUploadError}
        onUploadMedia={(files) => void handleUploadMedia(files)}
        onSendImageToPreview={(id) => {
          ensureAudioEngine();
          setActiveImageId(id);
          updateProductionState({ previewSource: 'media1' });
        }}
        onSendVideoToPreview={(id) => {
          ensureAudioEngine();
          setActiveVideoId(id);
          updateProductionState({ previewSource: 'media2' });
        }}
        onDeleteMedia={(id) => {
          const target = mediaAssets.find((a) => a.id === id);
          if (target) URL.revokeObjectURL(target.url);
          setMediaAssets((prev) => prev.filter((a) => a.id !== id));
          if (activeImageId === id) setActiveImageId(null);
          if (activeVideoId === id) {
            mediaVideoElRef.current?.pause();
            setActiveVideoId(null);
          }
        }}
        onToggleMediaPlay={() => {
          ensureAudioEngine();
          const el = mediaVideoElRef.current;
          if (!el) return;
          if (el.paused) void el.play().catch(() => {});
          else el.pause();
        }}
        onStopMedia={() => {
          const el = mediaVideoElRef.current;
          if (!el) return;
          el.pause();
          el.currentTime = 0;
        }}
        notesText={notesText}
        onSaveNotes={(txt) => {
          setNotesText(txt);
          void persistPresets({ notes: txt });
        }}
        telemetry={telemetry}
        fbStreamTitle={fbStreamTitle}
        fbStreamDesc={fbStreamDesc}
        fbResolution={fbResolution}
        onChangeFbTitle={setFbStreamTitle}
        onChangeFbDesc={setFbStreamDesc}
        onChangeFbRes={setFbResolution}
        fbBroadcastStatus={fbBroadcastStatus}
        fbBroadcastError={fbBroadcastError}
        onStartFacebookLive={() => void handleStartFacebookLive()}
        onStopFacebookLive={() => void handleStopFacebookLive()}
        onOpenFacebookModal={() => {
          setSettingsOpen(false);
          setFbModalOpen(true);
        }}
        overlayState={overlayState}
        onChangeOverlay={handleUpdateOverlay}
        onNavigate={onNavigate}
      />

      {/* FACEBOOK LIVE CONNECTION & CREDENTIALS MODAL (TRIGGERED BY LIVE BUTTON) */}
      <FacebookLiveModal
        open={fbModalOpen}
        onClose={() => setFbModalOpen(false)}
        capabilities={capabilities}
        fbStreamTitle={fbStreamTitle}
        fbStreamDesc={fbStreamDesc}
        fbResolution={fbResolution}
        onChangeFbTitle={setFbStreamTitle}
        onChangeFbDesc={setFbStreamDesc}
        onChangeFbRes={setFbResolution}
        fbBroadcastStatus={fbBroadcastStatus}
        fbBroadcastError={fbBroadcastError}
        fbLiveSeconds={fbLiveSeconds}
        onStartFacebookLive={(payload) => void handleStartFacebookLive(payload)}
        onStopFacebookLive={() => void handleStopFacebookLive()}
        onNavigate={onNavigate}
      />

      <StudioHelpModal open={helpOpen} initialRole="producer" onClose={() => setHelpOpen(false)} />

      {/* RECORDING COMPLETE: INSTANT PREVIEW & DIRECT SAVE TO PHONE MODAL */}
      {savedRecordingModal?.open && (
        <div
          className="fixed inset-0 z-[75] flex items-center justify-center bg-black/85 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="saved-recording-title"
        >
          <div className="w-full max-w-md rounded-xl border border-[#2C313C] bg-[#121419] p-5 text-[#F1F5F9] shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                {savedRecordingModal.converting ? (
                  <Loader2 className="h-5 w-5 animate-spin text-blue-400 shrink-0" />
                ) : (
                  <CheckCircle2 className="h-5 w-5 text-emerald-400 shrink-0" />
                )}
                <div>
                  <h3 id="saved-recording-title" className="font-display text-base font-bold text-white">
                    {savedRecordingModal.converting
                      ? 'Preparing Your MP4 Video...'
                      : 'Recording Saved (MP4 Ready)'}
                  </h3>
                  <p className="font-mono text-[11px] text-[#94A3B8] truncate max-w-[270px]">
                    {savedRecordingModal.fileName} · {(savedRecordingModal.sizeBytes / (1024 * 1024)).toFixed(1)} MB ·{' '}
                    {formatTime(savedRecordingModal.durationSec)}
                  </p>
                </div>
              </div>
              {!savedRecordingModal.converting && (
                <button
                  type="button"
                  onClick={() => {
                    setSavedRecordingModal((prev) => {
                      if (prev?.previewUrl?.startsWith('blob:')) URL.revokeObjectURL(prev.previewUrl);
                      if (prev?.downloadUrl?.startsWith('blob:') && prev.downloadUrl !== prev.previewUrl) {
                        URL.revokeObjectURL(prev.downloadUrl);
                      }
                      return null;
                    });
                  }}
                  className="rounded p-1 text-[#94A3B8] hover:bg-[#1E222B] hover:text-white cursor-pointer"
                  aria-label="Close"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            {savedRecordingModal.converting ? (
              <div className="space-y-2 py-2">
                <div className="flex justify-between text-xs text-[#CBD5E1]">
                  <span>{savedRecordingModal.stageLabel}</span>
                  <span className="font-mono font-bold text-blue-400">{savedRecordingModal.progressPct}%</span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded bg-[#0B0C0E]">
                  <div
                    className="h-full bg-blue-500 transition-all duration-200"
                    style={{ width: `${savedRecordingModal.progressPct}%` }}
                  />
                </div>
              </div>
            ) : (
              <>
                {savedRecordingModal.previewUrl && (
                  <video
                    controls
                    playsInline
                    src={savedRecordingModal.previewUrl}
                    className="w-full aspect-video rounded-lg border border-[#282D37] bg-black"
                  />
                )}

                {savedRecordingModal.error && (
                  <p className="rounded border border-amber-500/40 bg-amber-950/40 px-3 py-2 text-xs text-amber-200">
                    {savedRecordingModal.error}
                  </p>
                )}

                <div className="flex flex-col gap-2">
                  {savedRecordingModal.downloadUrl && (
                    <a
                      href={savedRecordingModal.downloadUrl}
                      download={savedRecordingModal.fileName}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-3 text-sm font-bold text-white hover:bg-emerald-500"
                    >
                      <Download className="h-4 w-4" />
                      <span>Download / Save MP4 to Phone</span>
                    </a>
                  )}

                  {savedRecordingModal.mp4Blob &&
                    typeof navigator.share === 'function' &&
                    (() => {
                      try {
                        const f = new File(
                          [savedRecordingModal.mp4Blob],
                          savedRecordingModal.fileName,
                          { type: savedRecordingModal.mp4Blob.type || 'video/mp4' },
                        );
                        return navigator.canShare?.({ files: [f] });
                      } catch {
                        return false;
                      }
                    })() && (
                      <button
                        type="button"
                        onClick={() => {
                          if (!savedRecordingModal.mp4Blob) return;
                          const f = new File(
                            [savedRecordingModal.mp4Blob],
                            savedRecordingModal.fileName,
                            { type: savedRecordingModal.mp4Blob.type || 'video/mp4' },
                          );
                          void navigator.share({
                            title: savedRecordingModal.fileName,
                            files: [f],
                          }).catch(() => {});
                        }}
                        className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-[#2C313C] bg-[#181B22] px-4 py-2.5 text-xs font-semibold text-[#E2E8F0] hover:border-blue-500 cursor-pointer"
                      >
                        <Share2 className="h-4 w-4 text-blue-400" />
                        <span>Save to Gallery / Share Video</span>
                      </button>
                    )}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default ProducerStudioPage;
