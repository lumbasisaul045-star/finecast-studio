import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Battery,
  Camera,
  HelpCircle,
  Home,
  Mic,
  MicOff,
  RefreshCw,
  SlidersHorizontal,
  SwitchCamera,
  Wifi,
} from 'lucide-react';
import { BrandMark } from '../components/BrandMark';
import { StudioHelpModal } from '../components/StudioHelpModal';
import {
  buildAudioCaptureConstraints,
  enhanceOpusSdp,
  loadRawAudioPreference,
  saveRawAudioPreference,
} from '../lib/audioCapture';
import { useKeepScreenAwake } from '../lib/wakeLock';
import type { AppView, ProductionState } from '../types';

interface CameraStudioPageProps {
  onNavigate: (view: AppView) => void;
  onBack: () => void;
  onOpenSettings: () => void;
  initialRoomCode?: string;
}

interface DiscoveredRoom {
  roomCode: string;
  title: string;
  activeCameraCount: number;
  liveActive: boolean;
  sameWifiMatch: boolean;
}

const RESOLUTION_CONSTRAINTS: Record<'1080p' | '720p' | '480p', { width: number; height: number }> = {
  '1080p': { width: 1920, height: 1080 },
  '720p': { width: 1280, height: 720 },
  '480p': { width: 854, height: 480 },
};

export const CameraStudioPage: React.FC<CameraStudioPageProps> = ({
  onNavigate,
  onBack,
  onOpenSettings,
  initialRoomCode = '',
}) => {
  useKeepScreenAwake(true);

  const [roomCode, setRoomCode] = useState(initialRoomCode);
  const [deviceName, setDeviceName] = useState(() => {
    const isMobile = /Android|iPhone|iPad/i.test(navigator.userAgent);
    return isMobile ? 'Mobile Camera' : 'Studio Camera';
  });
  const [resolution, setResolution] = useState<'1080p' | '720p' | '480p'>('720p');
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [discoveredRooms, setDiscoveredRooms] = useState<DiscoveredRoom[]>([]);
  const [discovering, setDiscovering] = useState(false);

  const [status, setStatus] = useState<'setup' | 'searching' | 'connecting' | 'connected' | 'error'>('setup');
  const [streamRev, setStreamRev] = useState(0);
  const [isPortraitRotate, setIsPortraitRotate] = useState(false);
  const [viewportSize, setViewportSize] = useState(() => ({
    w: document.documentElement.clientWidth || window.innerWidth,
    h: document.documentElement.clientHeight || window.innerHeight,
  }));
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [upgradeRequired, setUpgradeRequired] = useState(false);
  const [assignedSlot, setAssignedSlot] = useState<number | null>(null);
  const [micMuted, setMicMuted] = useState(false);
  const [audioInputs, setAudioInputs] = useState<MediaDeviceInfo[]>([]);
  const [selectedMicId, setSelectedMicId] = useState('');
  const [rawAudioMode, setRawAudioMode] = useState<boolean>(() => loadRawAudioPreference());
  const rawAudioModeRef = useRef(rawAudioMode);
  rawAudioModeRef.current = rawAudioMode;
  const [batteryPct, setBatteryPct] = useState<number | null>(null);
  const [productionState, setProductionState] = useState<ProductionState | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const peerMapRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const iceServersRef = useRef<RTCIceServer[]>([{ urls: 'stun:stun.l.google.com:19302' }]);
  const reconnectTimerRef = useRef<number | null>(null);
  const intentionalCloseRef = useRef(false);

  const fetchDiscoveredRooms = useCallback(async () => {
    setDiscovering(true);
    try {
      const res = await fetch('/api/rooms/discover');
      if (res.ok) {
        const data = (await res.json()) as { rooms?: DiscoveredRoom[] };
        setDiscoveredRooms(data.rooms || []);
      }
    } catch {
      // Ignore discovery network failures
    } finally {
      setDiscovering(false);
    }
  }, []);

  const refreshAudioDevices = useCallback(() => {
    navigator.mediaDevices
      ?.enumerateDevices()
      .then((devices) => {
        setAudioInputs(devices.filter((d) => d.kind === 'audioinput'));
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    void fetchDiscoveredRooms();
    refreshAudioDevices();
    navigator.mediaDevices?.addEventListener?.('devicechange', refreshAudioDevices);
    const discoverTimer =
      status === 'setup' || status === 'error'
        ? window.setInterval(() => void fetchDiscoveredRooms(), 3500)
        : null;
    fetch('/api/webrtc/config')
      .then((r) => r.json())
      .then((d: { iceServers?: RTCIceServer[] }) => {
        if (d.iceServers) iceServersRef.current = d.iceServers;
      })
      .catch(() => {});

    return () => {
      if (discoverTimer) window.clearInterval(discoverTimer);
      navigator.mediaDevices?.removeEventListener?.('devicechange', refreshAudioDevices);
    };
  }, [fetchDiscoveredRooms, refreshAudioDevices, status]);

  useEffect(() => {

    // Read device battery if supported (Chrome Android)
    const nav = navigator as Navigator & {
      getBattery?: () => Promise<{ level: number; addEventListener: (e: string, cb: () => void) => void }>;
    };
    if (nav.getBattery) {
      nav
        .getBattery()
        .then((bat) => {
          setBatteryPct(Math.round(bat.level * 100));
          bat.addEventListener('levelchange', () => {
            const next = Math.round(bat.level * 100);
            setBatteryPct(next);
            if (wsRef.current?.readyState === WebSocket.OPEN) {
              wsRef.current.send(JSON.stringify({ type: 'camera:telemetry', battery: next }));
            }
          });
        })
        .catch(() => {});
    }
  }, []);

  const cleanupConnections = useCallback(() => {
    if (reconnectTimerRef.current) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    for (const pc of peerMapRef.current.values()) {
      pc.close();
    }
    peerMapRef.current.clear();
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
  }, []);

  const stopMediaStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }, []);

  useEffect(() => {
    const updateOrientation = () => {
      const w = document.documentElement.clientWidth || window.innerWidth;
      const h = document.documentElement.clientHeight || window.innerHeight;
      setViewportSize({ w, h });
      const activeCamera = status === 'connected' || status === 'connecting';
      setIsPortraitRotate(activeCamera && h > w && w < 900);
    };
    updateOrientation();
    window.addEventListener('resize', updateOrientation);
    return () => window.removeEventListener('resize', updateOrientation);
  }, [status]);

  useEffect(() => {
    return () => {
      intentionalCloseRef.current = true;
      cleanupConnections();
      stopMediaStream();
      try {
        screen.orientation?.unlock?.();
      } catch {
        // Ignore
      }
      if (document.fullscreenElement) {
        void document.exitFullscreen().catch(() => {});
      }
    };
  }, [cleanupConnections, stopMediaStream]);

  const tuneVideoSenderLowLatency = useCallback(
    (pc: RTCPeerConnection) => {
      const targetBitrate =
        resolution === '1080p' ? 2_500_000 : resolution === '720p' ? 1_500_000 : 800_000;
      for (const sender of pc.getSenders()) {
        if (sender.track?.kind === 'video') {
          try {
            sender.track.contentHint = 'motion';
            const params = sender.getParameters();
            if (!params.encodings || params.encodings.length === 0) {
              params.encodings = [{}];
            }
            params.degradationPreference = 'maintain-framerate';
            params.encodings[0].maxBitrate = targetBitrate;
            params.encodings[0].maxFramerate = 30;
            void sender.setParameters(params).catch(() => {});
          } catch {
            // Ignore unsupported parameters
          }
        }
      }
    },
    [resolution],
  );

  const ensurePeerConnection = useCallback(
    (targetId: string) => {
      const existing = peerMapRef.current.get(targetId);
      if (existing) return existing;

      const pc = new RTCPeerConnection({ iceServers: iceServersRef.current });
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => {
          if (track.kind === 'video') track.contentHint = 'motion';
          pc.addTrack(track, streamRef.current!);
        });
        tuneVideoSenderLowLatency(pc);
      }

    pc.onicecandidate = (e) => {
      if (e.candidate && wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(
          JSON.stringify({
            type: 'webrtc:ice',
            targetId,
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

    peerMapRef.current.set(targetId, pc);
    return pc;
  }, [tuneVideoSenderLowLatency]);

  const connectWebSocket = useCallback(
    (code: string) => {
      cleanupConnections();
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/ws/studio`);
      wsRef.current = ws;

      ws.onopen = () => {
        ws.send(
          JSON.stringify({
            type: 'room:join',
            role: 'camera',
            roomCode: code,
            deviceName: deviceName.trim() || 'Camera',
            facingMode,
            resolution,
            battery: batteryPct,
          }),
        );
      };

      ws.onmessage = async (event) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(event.data as string) as Record<string, unknown>;
        } catch {
          return;
        }

        if (msg['type'] === 'error') {
          intentionalCloseRef.current = true;
          const errCode = String(msg['code'] || '');
          if (errCode === 'CAMERA_LIMIT_REACHED') {
            setUpgradeRequired(true);
          }
          if (errCode === 'ROOM_NOT_FOUND' || errCode === 'CAMERA_LIMIT_REACHED') {
            stopMediaStream();
            cleanupConnections();
            try {
              screen.orientation?.unlock?.();
            } catch {
              // Ignore
            }
            if (document.fullscreenElement) {
              void document.exitFullscreen().catch(() => {});
            }
          }
          setStatus('error');
          setErrorMessage(String(msg['message'] || 'Failed to join production room.'));
          return;
        }

        if (msg['type'] === 'room:producer_offline') {
          setErrorMessage('Producer disconnected from this room. Waiting for Producer...');
          return;
        }

        if (msg['type'] === 'room:joined') {
          setStatus('connected');
          setErrorMessage(null);
          setUpgradeRequired(false);
          setAssignedSlot(Number(msg['slot'] || 1));
          setProductionState(msg['productionState'] as ProductionState);
          return;
        }

        if (msg['type'] === 'room:roster' || msg['type'] === 'production:state') {
          if (msg['productionState']) {
            setProductionState(msg['productionState'] as ProductionState);
          }
          return;
        }

        if (msg['type'] === 'webrtc:offer') {
          const fromId = String(msg['fromId'] || '');
          const sdp = msg['sdp'] as RTCSessionDescriptionInit;
          if (!fromId || !sdp) return;

          // Recreate peer connection if fresh offer arrives
          const old = peerMapRef.current.get(fromId);
          if (old) {
            old.close();
            peerMapRef.current.delete(fromId);
          }
          const pc = ensurePeerConnection(fromId);
          await pc.setRemoteDescription(new RTCSessionDescription(sdp));
          const answer = await pc.createAnswer();
          const tunedSdp = enhanceOpusSdp(answer.sdp, rawAudioModeRef.current);
          await pc.setLocalDescription({ type: answer.type, sdp: tunedSdp });
          tuneVideoSenderLowLatency(pc);
          ws.send(
            JSON.stringify({
              type: 'webrtc:answer',
              targetId: fromId,
              sdp: pc.localDescription,
            }),
          );
          return;
        }

        if (msg['type'] === 'webrtc:ice') {
          const fromId = String(msg['fromId'] || '');
          const cand = msg['candidate'] as RTCIceCandidateInit;
          const pc = peerMapRef.current.get(fromId);
          if (pc && cand) {
            try {
              await pc.addIceCandidate(new RTCIceCandidate(cand));
            } catch {
              // Ignore late ICE candidates
            }
          }
        }
      };

      ws.onclose = () => {
        if (!intentionalCloseRef.current && status !== 'error') {
          setErrorMessage('Connection interrupted. Attempting automatic reconnection...');
          reconnectTimerRef.current = window.setTimeout(() => {
            connectWebSocket(code);
          }, 2500);
        }
      };

      ws.onerror = () => {
        setErrorMessage('WebSocket connection error. Verify your internet (mobile data, hotspot, or Wi-Fi).');
      };
    },
    [batteryPct, cleanupConnections, deviceName, ensurePeerConnection, facingMode, resolution, status, stopMediaStream],
  );

  const requestCameraLandscape = () => {
    try {
      const isMobileLike = window.matchMedia?.('(pointer: coarse)').matches || window.innerWidth < 1024;
      if (isMobileLike && document.documentElement.requestFullscreen && !document.fullscreenElement) {
        void document.documentElement
          .requestFullscreen()
          .then(() => {
            const orientation = screen.orientation as ScreenOrientation & {
              lock?: (mode: string) => Promise<void>;
            };
            return orientation?.lock?.('landscape');
          })
          .catch(() => {});
      } else {
        const orientation = screen.orientation as ScreenOrientation & {
          lock?: (mode: string) => Promise<void>;
        };
        void orientation?.lock?.('landscape')?.catch?.(() => {});
      }
    } catch {
      // Measured CSS rotation fallback handles portrait viewports automatically
    }
  };

  const startCameraAndJoin = async (overrideCode?: string) => {
    const cleanCode = (overrideCode ?? roomCode).replace(/\s+/g, '').toUpperCase();
    if (!cleanCode) {
      setErrorMessage('Please enter the exact 4-digit room code displayed on the Producer dashboard.');
      return;
    }

    setRoomCode(cleanCode);
    setErrorMessage(null);
    setUpgradeRequired(false);
    setStatus('searching');
    intentionalCloseRef.current = false;

    try {
      const verifyRes = await fetch(`/api/rooms/${encodeURIComponent(cleanCode)}/verify`);
      const verifyData = (await verifyRes.json().catch(() => ({}))) as {
        active?: boolean;
        error?: string;
      };
      if (!verifyRes.ok || !verifyData.active) {
        setStatus('error');
        setErrorMessage(
          verifyData.error ||
            `Room ${cleanCode} not found or Producer is offline. Enter the exact code shown on Producer.`,
        );
        void fetchDiscoveredRooms();
        return;
      }
    } catch {
      setStatus('error');
      setErrorMessage('Unable to verify room code. Check your internet connection and try again.');
      return;
    }

    requestCameraLandscape();
    setStatus('connecting');

    try {
      stopMediaStream();
      const dims = RESOLUTION_CONSTRAINTS[resolution];
      const primaryAudio = buildAudioCaptureConstraints(selectedMicId || undefined, rawAudioMode, true);
      const fallbackAudio = buildAudioCaptureConstraints(selectedMicId || undefined, rawAudioMode, false);
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facingMode },
            width: { ideal: dims.width },
            height: { ideal: dims.height },
            frameRate: { ideal: 30 },
          },
          audio: primaryAudio,
        });
      } catch {
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: facingMode },
              width: { ideal: dims.width },
              height: { ideal: dims.height },
            },
            audio: fallbackAudio,
          });
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: facingMode } },
            audio: true,
          });
        }
      }
      stream.getVideoTracks().forEach((t) => {
        t.contentHint = 'motion';
      });
      stream.getAudioTracks().forEach((t) => {
        t.enabled = !micMuted;
      });
      refreshAudioDevices();
      streamRef.current = stream;
      setStreamRev((r) => r + 1);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        void videoRef.current.play().catch(() => {});
      }
      connectWebSocket(cleanCode);
    } catch (err: unknown) {
      setStatus('error');
      try {
        screen.orientation?.unlock?.();
      } catch {
        // Ignore
      }
      if (document.fullscreenElement) {
        void document.exitFullscreen().catch(() => {});
      }
      const msg =
        err instanceof Error
          ? err.message
          : 'Camera and microphone permission was denied or device camera is unavailable.';
      setErrorMessage(`Camera permission error: ${msg}`);
    }
  };

  const handleFlipCameraLive = async () => {
    const nextFacing = facingMode === 'environment' ? 'user' : 'environment';
    setFacingMode(nextFacing);
    if (!streamRef.current) return;
    try {
      const dims = RESOLUTION_CONSTRAINTS[resolution];
      const newStream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: nextFacing },
          width: { ideal: dims.width },
          height: { ideal: dims.height },
        },
        audio: false,
      });
      const newVideoTrack = newStream.getVideoTracks()[0];
      const oldVideoTrack = streamRef.current.getVideoTracks()[0];
      if (oldVideoTrack) {
        streamRef.current.removeTrack(oldVideoTrack);
        oldVideoTrack.stop();
      }
      streamRef.current.addTrack(newVideoTrack);
      setStreamRev((r) => r + 1);
      if (videoRef.current) {
        videoRef.current.srcObject = streamRef.current;
        void videoRef.current.play().catch(() => {});
      }
      for (const pc of peerMapRef.current.values()) {
        const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
        if (sender) {
          await sender.replaceTrack(newVideoTrack);
        }
      }
    } catch {
      setErrorMessage('Unable to switch camera lens on this device.');
    }
  };

  const toggleMic = () => {
    if (!streamRef.current) return;
    const next = !micMuted;
    streamRef.current.getAudioTracks().forEach((t) => {
      t.enabled = !next;
    });
    setMicMuted(next);
  };

  const switchCameraAudioLive = async (nextMicId: string, nextRawMode: boolean) => {
    setSelectedMicId(nextMicId);
    setRawAudioMode(nextRawMode);
    saveRawAudioPreference(nextRawMode);
    if (!streamRef.current) return;
    try {
      let audioStream: MediaStream;
      try {
        audioStream = await navigator.mediaDevices.getUserMedia({
          video: false,
          audio: buildAudioCaptureConstraints(nextMicId || undefined, nextRawMode, true),
        });
      } catch {
        audioStream = await navigator.mediaDevices.getUserMedia({
          video: false,
          audio: buildAudioCaptureConstraints(undefined, nextRawMode, false),
        });
      }
      const newAudioTrack = audioStream.getAudioTracks()[0];
      if (!newAudioTrack) return;
      newAudioTrack.enabled = !micMuted;
      streamRef.current.getAudioTracks().forEach((oldTrack) => {
        streamRef.current?.removeTrack(oldTrack);
        oldTrack.stop();
      });
      streamRef.current.addTrack(newAudioTrack);
      for (const pc of peerMapRef.current.values()) {
        const sender = pc.getSenders().find((s) => s.track?.kind === 'audio');
        if (sender) {
          await sender.replaceTrack(newAudioTrack);
        }
      }
      refreshAudioDevices();
    } catch {
      setErrorMessage('Could not switch audio input on this device.');
    }
  };

  const handleLeaveRoom = () => {
    intentionalCloseRef.current = true;
    cleanupConnections();
    stopMediaStream();
    setStatus('setup');
    setAssignedSlot(null);
    try {
      screen.orientation?.unlock?.();
    } catch {
      // Ignore
    }
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    }
  };

  useEffect(() => {
    if ((status === 'connected' || status === 'connecting') && videoRef.current && streamRef.current) {
      if (videoRef.current.srcObject !== streamRef.current) {
        videoRef.current.srcObject = streamRef.current;
      }
      if (videoRef.current.paused) {
        void videoRef.current.play().catch(() => {});
      }
    }
  }, [status, streamRev]);

  const camKey = assignedSlot ? `cam${assignedSlot}` : '';
  const isLiveOnAir = Boolean(camKey && productionState?.programSource === camKey);
  const isInPreview = Boolean(camKey && productionState?.previewSource === camKey && !isLiveOnAir);

  return (
    <div
      className={
        isPortraitRotate
          ? 'bg-[#000000] text-[#F1F5F9] flex flex-col overflow-hidden'
          : status === 'connected' || status === 'connecting'
            ? 'h-[100dvh] w-full bg-[#000000] text-[#F1F5F9] flex flex-col overflow-hidden'
            : 'min-h-screen bg-[#0B0C0E] text-[#F1F5F9] flex flex-col'
      }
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
          : undefined
      }
    >
      {/* Compact Broadcast Header */}
      <header className="shrink-0 border-b border-[#1E222A] bg-[#0E1014] px-3 py-1.5">
        <div className="mx-auto flex max-w-[1100px] items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                handleLeaveRoom();
                onBack();
              }}
              className="inline-flex items-center gap-1 rounded border border-[#2C313C] bg-[#191C23] px-2 py-1 text-[11px] font-medium text-[#E2E8F0] cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>BACK</span>
            </button>
            <button
              type="button"
              onClick={() => {
                handleLeaveRoom();
                onNavigate('studio-menu');
              }}
              className="inline-flex items-center gap-1 rounded border border-[#2C313C] bg-[#191C23] px-2 py-1 text-[11px] font-medium text-[#E2E8F0] cursor-pointer"
            >
              <Home className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">HOME</span>
            </button>
            <div className="hidden md:block pl-2">
              <BrandMark compact theme="dark" />
            </div>
          </div>

          {(status === 'connected' || status === 'connecting') && (
            <div
              className={`px-2.5 py-0.5 rounded font-mono text-[10px] sm:text-[11px] font-bold truncate max-w-[260px] sm:max-w-none ${
                status === 'connecting'
                  ? 'bg-blue-600/20 border border-blue-500/40 text-blue-300'
                  : isLiveOnAir
                    ? 'bg-[#C90A24] text-white'
                    : isInPreview
                      ? 'bg-[#6BAE45] text-white'
                      : 'bg-emerald-600/25 border border-emerald-500/50 text-emerald-300'
              }`}
            >
              {status === 'connecting'
                ? `CONNECTING TO PRODUCER ${roomCode}...`
                : isLiveOnAir
                  ? `CAM ${assignedSlot} CONNECTED · ON AIR`
                  : isInPreview
                    ? `CAM ${assignedSlot} CONNECTED · PREVIEW`
                    : `CAM ${assignedSlot} CONNECTED`}
            </div>
          )}

          <div className="flex items-center gap-2 shrink-0">
            <span className="font-mono text-[11px] text-[#94A3B8]">
              {status === 'connected'
                ? `${roomCode} · ${resolution}`
                : status === 'connecting'
                  ? roomCode
                  : 'CAMERA NODE'}
            </span>
            {batteryPct !== null && (status === 'connected' || status === 'connecting') && (
              <span className="hidden sm:inline-flex items-center gap-0.5 font-mono text-[11px] text-[#00E600]">
                <Battery className="h-3.5 w-3.5" />
                {batteryPct}%
              </span>
            )}
            <button
              type="button"
              onClick={() => setHelpOpen(true)}
              className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-950/40 px-2 py-1 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-900/50 cursor-pointer"
            >
              <HelpCircle className="h-3.5 w-3.5" />
              <span>HELP</span>
            </button>
            <button
              type="button"
              onClick={onOpenSettings}
              className="inline-flex items-center gap-1 rounded bg-blue-600 px-2 py-1 text-[11px] font-semibold text-white cursor-pointer"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">SETTINGS</span>
            </button>
          </div>
        </div>
      </header>

      {status === 'connected' || status === 'connecting' ? (
        <main className="flex-1 min-h-0 flex items-center justify-center bg-[#000000] p-2">
          {/* Native Android Landscape Camera Layout + 720px Bounded Desktop Frame */}
          <div className="flex h-full w-full md:max-w-[840px] md:max-h-[420px] items-center justify-center gap-2">
            {/* Proportional 16:9 Undistorted Camera Viewfinder */}
            <div className="flex-1 min-w-0 h-full flex items-center justify-center">
              <div
                className={`relative h-full max-h-full max-w-full aspect-video overflow-hidden rounded bg-[#050505] border-2 flex items-center justify-center ${
                  isLiveOnAir
                    ? 'border-[#C90A24]'
                    : isInPreview
                      ? 'border-[#6BAE45]'
                      : 'border-[#262B35]'
                }`}
              >
                <video
                  ref={(el) => {
                    videoRef.current = el;
                    if (el && streamRef.current && el.srcObject !== streamRef.current) {
                      el.srcObject = streamRef.current;
                      void el.play().catch(() => {});
                    }
                  }}
                  autoPlay
                  playsInline
                  muted
                  className="h-full w-full object-contain"
                />
                {streamRev === 0 && (
                  <div className="absolute inset-0 flex items-center justify-center text-xs font-mono text-[#94A3B8]">
                    Starting camera feed...
                  </div>
                )}
                {errorMessage && (
                  <div className="absolute top-2 left-2 right-2 rounded bg-amber-950/90 border border-amber-500/50 px-2.5 py-1.5 text-[11px] text-amber-200">
                    {errorMessage}
                  </div>
                )}
              </div>
            </div>

            {/* Right-Side Vertical Camera Control Rail (Android Camera Landscape Style) */}
            <aside className="w-[74px] sm:w-[86px] shrink-0 h-full flex flex-col justify-center gap-2 rounded border border-[#1E222A] bg-[#0E1014] p-1.5">
              <button
                type="button"
                onClick={handleFlipCameraLive}
                className="flex-1 flex flex-col items-center justify-center gap-1 rounded border border-[#2C313C] bg-[#161920] px-1 text-[10px] font-semibold text-[#F1F5F9] hover:border-blue-500 cursor-pointer"
              >
                <SwitchCamera className="h-4 w-4 text-blue-400" />
                <span>{facingMode === 'environment' ? 'Back' : 'Front'}</span>
              </button>

              <button
                type="button"
                onClick={toggleMic}
                className={`flex-1 flex flex-col items-center justify-center gap-1 rounded border px-1 text-[10px] font-semibold cursor-pointer ${
                  micMuted
                    ? 'border-red-500/50 bg-red-950/40 text-red-300'
                    : 'border-emerald-500/40 bg-emerald-950/30 text-emerald-300'
                }`}
              >
                {micMuted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                <span>{micMuted ? 'Muted' : 'Mic Live'}</span>
              </button>

              <button
                type="button"
                onClick={() => void switchCameraAudioLive(selectedMicId, !rawAudioMode)}
                title="Toggle Original Mixer / Soundcard Audio vs Voice Echo-Cancel"
                className={`flex-1 flex flex-col items-center justify-center gap-0.5 rounded border px-1 text-[9px] font-mono font-semibold cursor-pointer ${
                  rawAudioMode
                    ? 'border-blue-500/60 bg-blue-950/40 text-blue-300'
                    : 'border-[#2C313C] bg-[#161920] text-[#94A3B8]'
                }`}
              >
                <span>{rawAudioMode ? 'ORIG' : 'VOICE'}</span>
                <span className="text-[8px] opacity-80">{rawAudioMode ? 'MIXER' : 'DSP'}</span>
              </button>

              <button
                type="button"
                onClick={handleLeaveRoom}
                className="flex-1 flex flex-col items-center justify-center rounded bg-[#C90A24] px-1 text-[10px] font-bold text-white hover:bg-[#E0102C] cursor-pointer"
              >
                LEAVE
              </button>
            </aside>
          </div>
        </main>
      ) : (
        <main className="mx-auto flex w-full max-w-[460px] flex-1 flex-col justify-center px-5 py-8">
          <div className="rounded-lg border border-[#262B35] bg-[#14171D] p-6 space-y-5">
            <div className="text-center">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-md bg-emerald-600/15 border border-emerald-500/30 text-emerald-400">
                <Camera className="h-5 w-5" />
              </div>
              <h1 className="mt-3 font-display text-lg font-bold tracking-wide text-[#F1F5F9]">
                ENTER ROOM CODE
              </h1>
              <p className="mt-1 text-xs text-[#94A3B8]">
                Connect via Mobile Data, Hotspot, or Wi-Fi from your phone or computer.
              </p>
            </div>

            {status === 'searching' && (
              <div className="flex items-center justify-center gap-2.5 rounded border border-blue-500/40 bg-blue-950/30 p-3 text-xs font-medium text-blue-200">
                <RefreshCw className="h-4 w-4 animate-spin text-blue-400" />
                <span>Searching room {roomCode}...</span>
              </div>
            )}

            {errorMessage && (
              <div className="rounded border border-red-500/50 bg-red-950/40 p-3 text-xs text-red-200 space-y-2">
                <p>{errorMessage}</p>
                {upgradeRequired && (
                  <button
                    type="button"
                    onClick={() => onNavigate('subscriptions')}
                    className="rounded bg-blue-600 px-3 py-1.5 text-[11px] font-semibold text-white cursor-pointer"
                  >
                    Upgrade Subscription Plan
                  </button>
                )}
              </div>
            )}

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#CBD5E1] mb-1.5">
                  Production Room Code
                </label>
                <input
                  type="text"
                  value={roomCode}
                  onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
                  placeholder="e.g. 6819"
                  className="w-full rounded border border-[#2C313C] bg-[#0B0C0E] px-3.5 py-2.5 text-center font-mono text-base font-bold tracking-widest text-[#F1F5F9] uppercase focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#CBD5E1] mb-1.5">
                  Camera Label
                </label>
                <input
                  type="text"
                  value={deviceName}
                  onChange={(e) => setDeviceName(e.target.value)}
                  placeholder="e.g. Pulpit Wide / Handheld"
                  className="w-full rounded border border-[#2C313C] bg-[#0B0C0E] px-3 py-2 text-xs text-[#F1F5F9] focus:border-emerald-500 focus:outline-none"
                />
              </div>

              {/* Resolution */}
              <div>
                <label className="block text-xs font-medium text-[#CBD5E1] mb-1.5">
                  Video Resolution
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(['1080p', '720p', '480p'] as const).map((res) => (
                    <button
                      key={res}
                      type="button"
                      onClick={() => setResolution(res)}
                      className={`rounded border py-2 font-mono text-xs font-semibold cursor-pointer ${
                        resolution === res
                          ? 'border-emerald-500 bg-emerald-600/20 text-emerald-300'
                          : 'border-[#2C313C] bg-[#0B0C0E] text-[#94A3B8]'
                      }`}
                    >
                      {res}
                    </button>
                  ))}
                </div>
              </div>

              {/* Front / Back Camera */}
              <div>
                <label className="block text-xs font-medium text-[#CBD5E1] mb-1.5">
                  Camera Lens
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setFacingMode('environment')}
                    className={`rounded border py-2 text-xs font-semibold cursor-pointer ${
                      facingMode === 'environment'
                        ? 'border-blue-500 bg-blue-600/20 text-blue-300'
                        : 'border-[#2C313C] bg-[#0B0C0E] text-[#94A3B8]'
                    }`}
                  >
                    Back Camera
                  </button>
                  <button
                    type="button"
                    onClick={() => setFacingMode('user')}
                    className={`rounded border py-2 text-xs font-semibold cursor-pointer ${
                      facingMode === 'user'
                        ? 'border-blue-500 bg-blue-600/20 text-blue-300'
                        : 'border-[#2C313C] bg-[#0B0C0E] text-[#94A3B8]'
                    }`}
                  >
                    Front Camera
                  </button>
                </div>
              </div>

              {/* Audio Input (Original Phone / Mixer / Soundcard) */}
              <div className="rounded border border-[#242933] bg-[#0E1116] p-3 space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-medium text-[#CBD5E1]">
                    Audio Source (Phone / Mixer / Soundcard)
                  </label>
                  <button
                    type="button"
                    onClick={refreshAudioDevices}
                    className="inline-flex items-center gap-1 text-[11px] text-blue-400 hover:text-blue-300 cursor-pointer"
                  >
                    <RefreshCw className="h-3 w-3" />
                    <span>Scan</span>
                  </button>
                </div>
                <select
                  value={selectedMicId}
                  onChange={(e) => setSelectedMicId(e.target.value)}
                  className="w-full rounded border border-[#2C313C] bg-[#0B0C0E] px-3 py-2 text-xs text-[#F1F5F9]"
                >
                  <option value="">Default Phone Audio / USB Soundcard</option>
                  {audioInputs.map((d) => (
                    <option key={d.deviceId} value={d.deviceId}>
                      {d.label || `Audio Input (${d.deviceId.slice(0, 6)})`}
                    </option>
                  ))}
                </select>
                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="text-[11px] text-[#94A3B8]">
                    Keep original mixer/soundcard quality (no speaker DSP)
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const next = !rawAudioMode;
                      setRawAudioMode(next);
                      saveRawAudioPreference(next);
                    }}
                    className={`shrink-0 rounded px-2.5 py-1 text-[10px] font-bold cursor-pointer ${
                      rawAudioMode
                        ? 'bg-emerald-600 text-white'
                        : 'border border-[#2C313C] bg-[#161920] text-[#94A3B8]'
                    }`}
                  >
                    {rawAudioMode ? 'ORIGINAL ON' : 'ECHO CANCEL'}
                  </button>
                </div>
              </div>

              <button
                type="button"
                disabled={status === 'searching'}
                onClick={() => void startCameraAndJoin()}
                className="w-full rounded-md bg-emerald-600 py-3 text-xs font-bold tracking-wide text-white hover:bg-emerald-500 disabled:opacity-60 cursor-pointer"
              >
                {status === 'searching' ? 'SEARCHING ROOM...' : 'JOIN ROOM'}
              </button>
            </div>

            {/* Active Rooms Discovery (Any Network: Mobile Data, Hotspot, or Wi-Fi) */}
            <div className="border-t border-[#22262E] pt-4">
              <div className="flex items-center justify-between mb-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#CBD5E1]">
                  <Wifi className="h-3.5 w-3.5 text-emerald-400" />
                  <span>Active Rooms (Data / Hotspot / Wi-Fi)</span>
                </span>
                <button
                  type="button"
                  onClick={() => void fetchDiscoveredRooms()}
                  className="inline-flex items-center gap-1 text-[11px] text-blue-400 hover:text-blue-300 cursor-pointer"
                >
                  <RefreshCw className={`h-3 w-3 ${discovering ? 'animate-spin' : ''}`} />
                  <span>Scan</span>
                </button>
              </div>

              {discoveredRooms.length === 0 ? (
                <p className="text-[11px] text-[#64748B]">
                  No active rooms on <span className="font-mono text-[#94A3B8]">{window.location.hostname}</span>. Open Producer on this exact same website URL or enter the 4-digit PIN above.
                </p>
              ) : (
                <div className="space-y-1.5 max-h-36 overflow-y-auto">
                  {discoveredRooms.map((rm) => (
                    <button
                      key={rm.roomCode}
                      type="button"
                      onClick={() => {
                        setRoomCode(rm.roomCode);
                        void startCameraAndJoin(rm.roomCode);
                      }}
                      className="flex w-full items-center justify-between rounded border border-[#282D37] bg-[#0B0C0E] px-3 py-2 text-left text-xs hover:border-emerald-500 cursor-pointer"
                    >
                      <div>
                        <span className="font-mono font-bold text-[#F1F5F9]">{rm.roomCode}</span>
                        <span className="ml-2 text-[11px] text-[#94A3B8]">
                          {rm.sameWifiMatch ? 'Same Network' : 'Online · Data/Hotspot'}
                        </span>
                      </div>
                      <span className="font-mono text-[11px] text-emerald-400">
                        {rm.activeCameraCount} cams →
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </main>
      )}

      <StudioHelpModal open={helpOpen} initialRole="camera" onClose={() => setHelpOpen(false)} />
    </div>
  );
};

export default CameraStudioPage;
