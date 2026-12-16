import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Camera,
  HelpCircle,
  Home,
  Layers,
  MessageSquare,
  Radio,
  RefreshCw,
  SlidersHorizontal,
  Wifi,
} from 'lucide-react';
import { BrandMark } from '../components/BrandMark';
import { BroadcastGraphicsPanel } from '../components/BroadcastGraphicsPanel';
import { StudioChatPanel } from '../components/StudioChatPanel';
import { StudioHelpModal } from '../components/StudioHelpModal';
import { useKeepScreenAwake } from '../lib/wakeLock';
import {
  DEFAULT_BROADCAST_OVERLAY,
  type AppView,
  type BroadcastOverlayConfig,
  type ChatMessage,
  type ConnectedCameraInfo,
  type ProductionState,
} from '../types';

interface DirectorStudioPageProps {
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

export const DirectorStudioPage: React.FC<DirectorStudioPageProps> = ({
  onNavigate,
  onBack,
  onOpenSettings,
  initialRoomCode = '',
}) => {
  useKeepScreenAwake(true);

  const [roomCode, setRoomCode] = useState(initialRoomCode);
  const [directorName, setDirectorName] = useState('Director');
  const [searchingRoom, setSearchingRoom] = useState(false);
  const [joined, setJoined] = useState(false);
  const [wsConnected, setWsConnected] = useState(false);
  const [producerOnline, setProducerOnline] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [discoveredRooms, setDiscoveredRooms] = useState<DiscoveredRoom[]>([]);
  const [overlayState, setOverlayState] = useState<BroadcastOverlayConfig>(DEFAULT_BROADCAST_OVERLAY);
  const [rightTab, setRightTab] = useState<'graphics' | 'chat'>('graphics');
  const [helpOpen, setHelpOpen] = useState(false);

  const [cameras, setCameras] = useState<ConnectedCameraInfo[]>([]);
  const [productionState, setProductionState] = useState<ProductionState>({
    previewSource: 'cam1',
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
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [selectedMonitorCam, setSelectedMonitorCam] = useState<string>('cam1');

  const [programStream, setProgramStream] = useState<MediaStream | null>(null);
  const [cameraStreams, setCameraStreams] = useState<Record<string, MediaStream>>({});

  const programVideoRef = useRef<HTMLVideoElement>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const peerRef = useRef<RTCPeerConnection | null>(null);
  const camPeersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const iceServersRef = useRef<RTCIceServer[]>([{ urls: 'stun:stun.l.google.com:19302' }]);

  const fetchRooms = useCallback(async () => {
    try {
      const res = await fetch('/api/rooms/discover');
      if (res.ok) {
        const data = (await res.json()) as { rooms?: DiscoveredRoom[] };
        setDiscoveredRooms(data.rooms || []);
      }
    } catch {
      // Ignore
    }
  }, []);

  useEffect(() => {
    void fetchRooms();
    const discoverTimer = !joined ? window.setInterval(() => void fetchRooms(), 3500) : null;
    fetch('/api/webrtc/config')
      .then((r) => r.json())
      .then((d: { iceServers?: RTCIceServer[] }) => {
        if (d.iceServers) iceServersRef.current = d.iceServers;
      })
      .catch(() => {});

    return () => {
      if (discoverTimer) window.clearInterval(discoverTimer);
      peerRef.current?.close();
      for (const pc of camPeersRef.current.values()) pc.close();
      camPeersRef.current.clear();
      wsRef.current?.close();
    };
  }, [fetchRooms, joined]);

  useEffect(() => {
    if (programVideoRef.current && programStream) {
      programVideoRef.current.srcObject = programStream;
      void programVideoRef.current.play().catch(() => {});
    }
  }, [programStream]);

  const joinRoom = async (overrideCode?: string) => {
    const cleanCode = (overrideCode ?? roomCode).replace(/\s+/g, '').toUpperCase();
    if (!cleanCode) {
      setError('Enter the exact 4-digit production room PIN from the Producer screen.');
      return;
    }
    setRoomCode(cleanCode);
    setError(null);
    setSearchingRoom(true);

    try {
      const verifyRes = await fetch(`/api/rooms/${encodeURIComponent(cleanCode)}/verify`);
      const verifyData = (await verifyRes.json().catch(() => ({}))) as {
        active?: boolean;
        error?: string;
      };
      if (!verifyRes.ok || !verifyData.active) {
        setSearchingRoom(false);
        setError(
          verifyData.error ||
            `Room ${cleanCode} not found or Producer is offline. Enter the exact code shown on Producer.`,
        );
        void fetchRooms();
        return;
      }
    } catch {
      setSearchingRoom(false);
      setError('Unable to verify room code. Check your internet connection.');
      return;
    }

    setSearchingRoom(false);
    peerRef.current?.close();
    for (const pc of camPeersRef.current.values()) pc.close();
    camPeersRef.current.clear();
    wsRef.current?.close();

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${window.location.host}/ws/studio`);
    wsRef.current = ws;

    ws.onopen = () => {
      setWsConnected(true);
      ws.send(
        JSON.stringify({
          type: 'room:join',
          role: 'director',
          roomCode: cleanCode,
          displayName: directorName.trim() || 'Director',
        }),
      );
      const pingId = window.setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'ping' }));
        } else {
          window.clearInterval(pingId);
        }
      }, 20000);
    };

    ws.onmessage = async (event) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(event.data as string) as Record<string, unknown>;
      } catch {
        return;
      }

      if (msg['type'] === 'error') {
        if (msg['code'] === 'ROOM_NOT_FOUND') {
          setJoined(false);
          ws.close();
        }
        setError(String(msg['message'] || 'Unable to join room.'));
        return;
      }

      if (msg['type'] === 'room:producer_offline') {
        setProducerOnline(false);
        setError('Producer disconnected from this room.');
        return;
      }

      if (msg['type'] === 'room:joined') {
        setJoined(true);
        setProducerOnline(true);
        setError(null);
        if (msg['productionState']) {
          setProductionState(msg['productionState'] as ProductionState);
        }
        if (msg['overlayState']) {
          setOverlayState(msg['overlayState'] as BroadcastOverlayConfig);
        }
        if (Array.isArray(msg['chatHistory'])) {
          setMessages(msg['chatHistory'] as ChatMessage[]);
        }
        return;
      }

      if (msg['type'] === 'room:roster') {
        setCameras((msg['cameras'] as ConnectedCameraInfo[]) || []);
        setProducerOnline(Number(msg['producers'] || 0) > 0);
        if (msg['productionState']) {
          setProductionState(msg['productionState'] as ProductionState);
        }
        return;
      }

      if (msg['type'] === 'overlay:state') {
        if (msg['overlayState']) {
          setOverlayState(msg['overlayState'] as BroadcastOverlayConfig);
        }
        return;
      }

      if (msg['type'] === 'production:state') {
        if (msg['productionState']) {
          setProductionState(msg['productionState'] as ProductionState);
        }
        return;
      }

      if (msg['type'] === 'chat:message') {
        const newMsg = msg['message'] as ChatMessage;
        setMessages((prev) => {
          if (prev.some((m) => m.id === newMsg.id)) return prev;
          return [...prev, newMsg];
        });
        if (newMsg.senderRole === 'producer') {
          setUnreadCount((c) => c + 1);
        }
        return;
      }

      // Receive WebRTC feed from Producer (Program + Camera monitors)
      if (msg['type'] === 'webrtc:offer') {
        const fromId = String(msg['fromId'] || '');
        const streamKind = String(msg['streamKind'] || 'program');
        const sdp = msg['sdp'] as RTCSessionDescriptionInit;
        if (!fromId || !sdp) return;

        if (streamKind === 'program') {
          peerRef.current?.close();
          const pc = new RTCPeerConnection({ iceServers: iceServersRef.current });
          peerRef.current = pc;

          pc.ontrack = (e) => {
            const incoming = e.streams[0];
            if (incoming) {
              setProgramStream(incoming);
            }
          };
          pc.onicecandidate = (e) => {
            if (e.candidate && ws.readyState === WebSocket.OPEN) {
              ws.send(
                JSON.stringify({
                  type: 'webrtc:ice',
                  targetId: fromId,
                  streamKind: 'program',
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

          await pc.setRemoteDescription(new RTCSessionDescription(sdp));
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          ws.send(
            JSON.stringify({
              type: 'webrtc:answer',
              targetId: fromId,
              streamKind: 'program',
              sdp: pc.localDescription,
            }),
          );
        } else if (streamKind.startsWith('cam')) {
          camPeersRef.current.get(streamKind)?.close();
          const camPc = new RTCPeerConnection({ iceServers: iceServersRef.current });
          camPeersRef.current.set(streamKind, camPc);
          camPc.ontrack = (e) => {
            const incoming = e.streams[0];
            if (incoming) {
              setCameraStreams((prev) => ({ ...prev, [streamKind]: incoming }));
            }
          };
          camPc.onicecandidate = (e) => {
            if (e.candidate && ws.readyState === WebSocket.OPEN) {
              ws.send(
                JSON.stringify({
                  type: 'webrtc:ice',
                  targetId: fromId,
                  streamKind,
                  candidate: e.candidate,
                }),
              );
            }
          };
          camPc.oniceconnectionstatechange = () => {
            if (camPc.iceConnectionState === 'failed') {
              camPc.restartIce?.();
            }
          };
          await camPc.setRemoteDescription(new RTCSessionDescription(sdp));
          const answer = await camPc.createAnswer();
          await camPc.setLocalDescription(answer);
          ws.send(
            JSON.stringify({
              type: 'webrtc:answer',
              targetId: fromId,
              streamKind,
              sdp: camPc.localDescription,
            }),
          );
        }
        return;
      }

      if (msg['type'] === 'webrtc:ice') {
        const streamKind = String(msg['streamKind'] || 'program');
        const cand = msg['candidate'] as RTCIceCandidateInit;
        const targetPc =
          streamKind === 'program' ? peerRef.current : camPeersRef.current.get(streamKind);
        if (targetPc && cand) {
          try {
            await targetPc.addIceCandidate(new RTCIceCandidate(cand));
          } catch {
            // Ignore
          }
        }
      }
    };

    ws.onclose = () => {
      setWsConnected(false);
    };
  };

  const sendChatMessage = (text: string) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'chat:send', message: text }));
      setUnreadCount(0);
    }
  };

  const handleUpdateOverlay = useCallback((next: BroadcastOverlayConfig) => {
    setOverlayState(next);
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: 'overlay:update',
          overlay: next,
        }),
      );
    }
  }, []);

  const sendCameraCue = (camKey: string) => {
    setSelectedMonitorCam(camKey);
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: 'director:cue',
          cameraKey: camKey,
          action: 'preview_request',
        }),
      );
    }
  };

  const formatTime = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  return (
    <div className="min-h-screen bg-[#0B0C0E] text-[#F1F5F9] flex flex-col">
      {/* Top Studio Bar */}
      <header className="border-b border-[#22262E] bg-[#121419] px-4 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1 rounded border border-[#2C313C] bg-[#191C23] px-2.5 py-1.5 text-[11px] font-medium text-[#E2E8F0] cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>BACK</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('studio-menu')}
              className="inline-flex items-center gap-1 rounded border border-[#2C313C] bg-[#191C23] px-2.5 py-1.5 text-[11px] font-medium text-[#E2E8F0] cursor-pointer"
            >
              <Home className="h-3.5 w-3.5" />
              <span>HOME MENU</span>
            </button>
            <div className="hidden sm:block pl-2">
              <BrandMark compact theme="dark" />
            </div>
          </div>

          <div className="flex items-center gap-3 text-xs">
            {joined && (
              <>
                <span className="font-mono text-[#CBD5E1]">ROOM: {roomCode}</span>
                {productionState.isLive && (
                  <span className="rounded bg-red-600 px-2 py-0.5 font-mono text-[11px] font-bold text-white">
                    LIVE
                  </span>
                )}
                {productionState.isRecording && (
                  <span className="rounded border border-red-500/60 bg-red-950/60 px-2 py-0.5 font-mono text-[11px] text-red-300">
                    REC {formatTime(productionState.recordingSeconds)}
                  </span>
                )}
              </>
            )}
            <button
              type="button"
              onClick={() => setHelpOpen(true)}
              className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-950/40 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-900/50 cursor-pointer"
            >
              <HelpCircle className="h-3.5 w-3.5" />
              <span>HELP</span>
            </button>
            <button
              type="button"
              onClick={onOpenSettings}
              className="inline-flex items-center gap-1 rounded bg-blue-600 px-2.5 py-1.5 text-[11px] font-semibold text-white cursor-pointer"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>SETTINGS</span>
            </button>
          </div>
        </div>
      </header>

      {!joined ? (
        <main className="mx-auto flex w-full max-w-[460px] flex-1 flex-col justify-center px-5 py-8">
          <div className="rounded-lg border border-[#262B35] bg-[#14171D] p-6 space-y-5">
            <div>
              <p className="text-xs font-medium text-red-400">Director Monitoring Desk</p>
              <h1 className="mt-1 font-display text-xl font-bold text-[#F1F5F9]">
                Join Production Room
              </h1>
              <p className="mt-1 text-xs text-[#94A3B8]">
                Monitor connected cameras, Program output, audio levels, and communicate live with
                the Producer.
              </p>
            </div>

            {searchingRoom && (
              <div className="flex items-center justify-center gap-2 rounded border border-blue-500/40 bg-blue-950/30 p-3 text-xs text-blue-200">
                <RefreshCw className="h-3.5 w-3.5 animate-spin text-blue-400" />
                <span>Searching room {roomCode}...</span>
              </div>
            )}

            {error && (
              <div className="rounded border border-red-500/40 bg-red-950/40 p-3 text-xs text-red-200">
                {error}
              </div>
            )}

            <div className="space-y-3">
              <div>
                <label className="block text-xs text-[#CBD5E1] mb-1">Room Code</label>
                <input
                  type="text"
                  value={roomCode}
                  onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
                  placeholder="e.g. 6819"
                  className="w-full rounded border border-[#2C313C] bg-[#0B0C0E] px-3 py-2.5 text-center font-mono text-base font-bold uppercase text-[#F1F5F9]"
                />
              </div>
              <div>
                <label className="block text-xs text-[#CBD5E1] mb-1">Director Name</label>
                <input
                  type="text"
                  value={directorName}
                  onChange={(e) => setDirectorName(e.target.value)}
                  className="w-full rounded border border-[#2C313C] bg-[#0B0C0E] px-3 py-2 text-xs text-[#F1F5F9]"
                />
              </div>
              <button
                type="button"
                disabled={searchingRoom}
                onClick={() => void joinRoom()}
                className="w-full rounded bg-red-600 py-2.5 text-xs font-bold text-white hover:bg-red-500 disabled:opacity-60 cursor-pointer"
              >
                {searchingRoom ? 'SEARCHING ROOM...' : 'ENTER DIRECTOR DASHBOARD'}
              </button>
            </div>

            <div className="border-t border-[#22262E] pt-4">
              <div className="flex items-center justify-between mb-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#CBD5E1]">
                  <Wifi className="h-3.5 w-3.5 text-emerald-400" />
                  <span>Active Rooms (Data / Hotspot / Wi-Fi)</span>
                </span>
                <button
                  type="button"
                  onClick={() => void fetchRooms()}
                  className="inline-flex items-center gap-1 text-[11px] text-blue-400 cursor-pointer"
                >
                  <RefreshCw className="h-3 w-3" />
                  <span>Refresh</span>
                </button>
              </div>
              <div className="space-y-1.5">
                {discoveredRooms.length === 0 ? (
                  <p className="text-[11px] text-[#64748B]">
                    No active rooms on <span className="font-mono text-[#94A3B8]">{window.location.hostname}</span>. Ensure Producer is open on this exact same website URL.
                  </p>
                ) : (
                  discoveredRooms.map((rm) => (
                    <button
                      key={rm.roomCode}
                      type="button"
                      onClick={() => void joinRoom(rm.roomCode)}
                      className="flex w-full items-center justify-between rounded border border-[#282D37] bg-[#0B0C0E] px-3 py-2 text-xs hover:border-red-500 cursor-pointer"
                    >
                      <span className="font-mono font-bold text-[#F1F5F9]">{rm.roomCode}</span>
                      <span className="font-mono text-[11px] text-emerald-400">
                        {rm.activeCameraCount} cams →
                      </span>
                    </button>
                  ))
                )}
              </div>
            </div>
          </div>
        </main>
      ) : (
        <main className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-3 p-3 overflow-hidden">
          {/* Left & Center: Cameras + Program Monitor + Audio Levels */}
          <div className="lg:col-span-8 flex flex-col gap-3 min-h-0">
            {/* Program Output + Status */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
              <div className="md:col-span-8 rounded border border-red-600/60 bg-[#121419] overflow-hidden flex flex-col">
                <div className="flex items-center justify-between bg-red-600/20 border-b border-red-600/40 px-3 py-1.5 text-xs">
                  <span className="font-bold text-red-300">
                    PROGRAM OUTPUT ·{' '}
                    {productionState.programSource === 'media1' ||
                    productionState.programSource === 'media_image'
                      ? 'MEDIA 1'
                      : productionState.programSource === 'media2' ||
                          productionState.programSource === 'media_video'
                        ? 'MEDIA 2'
                        : productionState.programSource.toUpperCase()}{' '}
                    LIVE
                  </span>
                  <span className="font-mono text-[11px] text-[#E2E8F0]">
                    {productionState.activeSceneName}
                  </span>
                </div>
                <div className="relative aspect-video bg-black flex items-center justify-center">
                  {programStream ? (
                    <video
                      ref={programVideoRef}
                      autoPlay
                      playsInline
                      className="h-full w-full object-contain"
                    />
                  ) : (
                    <div className="text-center p-4">
                      <Radio className="h-7 w-7 text-[#475569] mx-auto" />
                      <p className="mt-2 text-xs text-[#94A3B8]">
                        Waiting for Producer Program video feed...
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {/* Production Telemetry & Audio Monitor */}
              <div className="md:col-span-4 rounded border border-[#262B35] bg-[#14171D] p-3 flex flex-col justify-between gap-3 text-xs">
                <div className="space-y-2">
                  <p className="font-semibold text-[#F1F5F9]">Broadcast Telemetry</p>
                  <div className="flex justify-between">
                    <span className="text-[#94A3B8]">Program Source</span>
                    <span className="font-mono font-bold text-red-400">
                      {productionState.programSource === 'media1' ||
                      productionState.programSource === 'media_image'
                        ? 'MEDIA 1'
                        : productionState.programSource === 'media2' ||
                            productionState.programSource === 'media_video'
                          ? 'MEDIA 2'
                          : productionState.programSource.toUpperCase()}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#94A3B8]">Preview Staged</span>
                    <span className="font-mono font-bold text-emerald-400">
                      {productionState.previewSource === 'media1' ||
                      productionState.previewSource === 'media_image'
                        ? 'MEDIA 1'
                        : productionState.previewSource === 'media2' ||
                            productionState.previewSource === 'media_video'
                          ? 'MEDIA 2'
                          : productionState.previewSource.toUpperCase()}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#94A3B8]">Recording</span>
                    <span className="font-mono text-[#F1F5F9]">
                      {productionState.isRecording
                        ? `REC ${formatTime(productionState.recordingSeconds)}`
                        : 'IDLE'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#94A3B8]">Audio Source</span>
                    <span className="font-mono text-emerald-400">
                      {(() => {
                        const mode =
                          productionState.audioSourceMode || (productionState.afv ? 'afv' : 'mix');
                        if (mode === 'afv') return 'AFV (AUTO)';
                        if (mode === 'mix') return 'MIX ALL';
                        if (mode === 'producer_mic') return 'MIXER / LINE-IN';
                        return `${mode.toUpperCase()} ORIG`;
                      })()}
                    </span>
                  </div>
                </div>

                {/* Audio Level Monitors */}
                <div className="border-t border-[#22262E] pt-3 space-y-2">
                  <div className="flex justify-between">
                    <span className="text-[#94A3B8]">Master Audio Level</span>
                    <span className="font-mono text-emerald-400">
                      {productionState.masterVolume}%
                    </span>
                  </div>
                  <div className="h-2 w-full rounded bg-[#0B0C0E] overflow-hidden">
                    <div
                      className="h-full bg-emerald-500 transition-all"
                      style={{ width: `${productionState.masterVolume}%` }}
                    />
                  </div>
                  {['cam1', 'cam2', 'cam3', 'cam4'].map((ck) => {
                    const vol = productionState.cameraVolumes[ck] ?? 85;
                    const muted = productionState.cameraMutes[ck] ?? false;
                    return (
                      <div key={ck} className="flex items-center gap-2 text-[11px]">
                        <span className="w-10 font-mono text-[#94A3B8]">{ck.toUpperCase()}</span>
                        <div className="flex-1 h-1.5 rounded bg-[#0B0C0E] overflow-hidden">
                          <div
                            className={`h-full ${muted ? 'bg-red-500/40' : 'bg-blue-500'}`}
                            style={{ width: `${muted ? 0 : vol}%` }}
                          />
                        </div>
                        <span className="w-8 text-right font-mono text-[#64748B]">
                          {muted ? 'MUTE' : `${vol}%`}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Connected Cameras Multiview */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {[1, 2, 3, 4].map((slot) => {
                const camKey = `cam${slot}`;
                const cam = cameras.find((c) => c.slot === slot);
                const isLive = productionState.programSource === camKey;
                const isPreview = productionState.previewSource === camKey && !isLive;
                const stream = cameraStreams[camKey];

                return (
                  <button
                    key={camKey}
                    type="button"
                    onClick={() => sendCameraCue(camKey)}
                    className={`rounded border bg-[#14171D] overflow-hidden text-left transition-colors cursor-pointer ${
                      isLive
                        ? 'border-red-600'
                        : isPreview
                          ? 'border-emerald-500'
                          : selectedMonitorCam === camKey
                            ? 'border-blue-500'
                            : 'border-[#262B35]'
                    }`}
                  >
                    <div className="flex items-center justify-between px-3 py-1.5 bg-[#191C23] border-b border-[#22262E] text-[11px]">
                      <span className="font-semibold text-[#F1F5F9]">
                        Camera {slot} {cam ? `· ${cam.deviceName}` : stream && slot === 1 ? '· Producer Phone' : ''}
                      </span>
                      <span
                        className={`font-mono font-bold ${
                          isLive
                            ? 'text-red-400'
                            : isPreview
                              ? 'text-emerald-400'
                              : cam || stream
                                ? 'text-blue-400'
                                : 'text-[#64748B]'
                        }`}
                      >
                        {isLive ? 'LIVE' : isPreview ? 'PVW' : cam || stream ? 'READY' : 'WAITING'}
                      </span>
                    </div>
                    <div className="aspect-video bg-black flex items-center justify-center">
                      {stream ? (
                        <video
                          autoPlay
                          playsInline
                          muted
                          ref={(el) => {
                            if (el) {
                              if (el.srcObject !== stream) {
                                el.srcObject = stream;
                              }
                              if (el.paused) {
                                void el.play().catch(() => {});
                              }
                            }
                          }}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex flex-col items-center gap-1 text-[#64748B]">
                          <Camera className="h-5 w-5" />
                          <span className="font-mono text-[10px]">
                            {cam ? `${cam.resolution} CONNECTED` : 'CAMERA WAITING'}
                          </span>
                        </div>
                      )}
                    </div>
                    <div className="px-3 py-1.5 text-[10px] text-[#94A3B8] flex justify-between">
                      <span>Click to cue Producer</span>
                      <span className="font-mono">
                        {cam?.battery !== null && cam?.battery !== undefined
                          ? `BAT ${cam.battery}%`
                          : ''}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Column: Broadcast Graphics (Lower Third / Running Text / Logo) + Producer Chat */}
          <div className="lg:col-span-4 flex flex-col min-h-[420px] rounded border border-[#262B35] bg-[#111318] overflow-hidden">
            {!producerOnline && (
              <div className="bg-amber-950/70 border-b border-amber-500/40 px-3 py-1.5 text-[11px] text-amber-200">
                Producer is currently offline in Room {roomCode}.
              </div>
            )}

            {/* Tab Switcher */}
            <div className="grid grid-cols-2 border-b border-[#22262E] bg-[#161920] shrink-0">
              <button
                type="button"
                onClick={() => setRightTab('graphics')}
                className={`flex items-center justify-center gap-1.5 py-2.5 text-xs font-semibold cursor-pointer border-b-2 transition-colors ${
                  rightTab === 'graphics'
                    ? 'border-red-500 bg-[#111318] text-white'
                    : 'border-transparent text-[#94A3B8] hover:text-white'
                }`}
              >
                <Layers className="h-3.5 w-3.5 text-red-400" />
                <span>Lower Third &amp; GFX</span>
                {overlayState.enabled && (
                  <span className="h-2 w-2 rounded-full bg-red-500" title="On Air" />
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  setRightTab('chat');
                  setUnreadCount(0);
                }}
                className={`flex items-center justify-center gap-1.5 py-2.5 text-xs font-semibold cursor-pointer border-b-2 transition-colors ${
                  rightTab === 'chat'
                    ? 'border-blue-500 bg-[#111318] text-white'
                    : 'border-transparent text-[#94A3B8] hover:text-white'
                }`}
              >
                <MessageSquare className="h-3.5 w-3.5 text-blue-400" />
                <span>Producer Chat</span>
                {unreadCount > 0 && (
                  <span className="rounded bg-blue-600 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                    {unreadCount}
                  </span>
                )}
              </button>
            </div>

            {rightTab === 'graphics' ? (
              <div className="flex-1 min-h-0 overflow-y-auto p-3">
                <BroadcastGraphicsPanel
                  overlay={overlayState}
                  onChangeOverlay={handleUpdateOverlay}
                />
              </div>
            ) : (
              <div className="flex-1 min-h-0" onClick={() => setUnreadCount(0)}>
                <StudioChatPanel
                  messages={messages}
                  role="director"
                  connected={wsConnected}
                  onSendMessage={sendChatMessage}
                />
              </div>
            )}
          </div>
        </main>
      )}

      <StudioHelpModal open={helpOpen} initialRole="director" onClose={() => setHelpOpen(false)} />
    </div>
  );
};

export default DirectorStudioPage;
