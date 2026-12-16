import { useEffect } from 'react';

/**
 * Keeps the device screen awake (No Sleep) using the Screen Wake Lock API
 * paired with a silent lightweight video loop keepalive for Android/iOS browsers
 * and embedded webviews where WakeLock may be restricted or released.
 */
export function useKeepScreenAwake(enabled = true) {
  useEffect(() => {
    if (!enabled || typeof window === 'undefined' || typeof document === 'undefined') {
      return;
    }

    let disposed = false;
    let wakeLock: WakeLockSentinel | null = null;
    let fallbackVideo: HTMLVideoElement | null = null;
    let fallbackCanvas: HTMLCanvasElement | null = null;
    let fallbackTimer: number | null = null;
    let fallbackStream: MediaStream | null = null;
    let fallbackStarted = false;

    const acquireWakeLock = async () => {
      if (disposed || document.visibilityState !== 'visible') return;
      try {
        const nav = navigator as Navigator & {
          wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinel> };
        };
        if (nav.wakeLock && !wakeLock) {
          const sentinel = await nav.wakeLock.request('screen');
          if (disposed) {
            void sentinel.release().catch(() => {});
            return;
          }
          wakeLock = sentinel;
          sentinel.addEventListener('release', () => {
            if (wakeLock === sentinel) wakeLock = null;
          });
        }
      } catch {
        // Screen Wake Lock may be denied by browser/iframe policy; silent video fallback covers it
      }
    };

    const startSilentVideoKeepalive = () => {
      if (disposed || fallbackStarted) return;
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 2;
        canvas.height = 2;
        const ctx = canvas.getContext('2d');
        if (!ctx || typeof canvas.captureStream !== 'function') return;

        let tick = 0;
        const draw = () => {
          tick = (tick + 1) % 2;
          ctx.fillStyle = tick === 0 ? '#000000' : '#010101';
          ctx.fillRect(0, 0, 2, 2);
        };
        draw();

        const stream = canvas.captureStream(1);
        const video = document.createElement('video');
        video.setAttribute('playsinline', '');
        video.setAttribute('muted', '');
        video.muted = true;
        video.loop = true;
        video.autoplay = true;
        video.srcObject = stream;
        video.style.position = 'fixed';
        video.style.width = '1px';
        video.style.height = '1px';
        video.style.opacity = '0.001';
        video.style.pointerEvents = 'none';
        video.style.left = '-10px';
        video.style.top = '-10px';
        video.setAttribute('aria-hidden', 'true');
        document.body.appendChild(video);

        fallbackCanvas = canvas;
        fallbackVideo = video;
        fallbackStream = stream;
        fallbackStarted = true;
        fallbackTimer = window.setInterval(draw, 2500);

        void video.play().catch(() => {});
      } catch {
        // Ignore if captureStream is unsupported
      }
    };

    const handleUserWake = () => {
      void acquireWakeLock();
      if (!fallbackStarted) {
        startSilentVideoKeepalive();
      } else if (fallbackVideo && fallbackVideo.paused) {
        void fallbackVideo.play().catch(() => {});
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void acquireWakeLock();
        if (fallbackVideo && fallbackVideo.paused) {
          void fallbackVideo.play().catch(() => {});
        }
      }
    };

    void acquireWakeLock();
    startSilentVideoKeepalive();

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pointerdown', handleUserWake, { passive: true });
    window.addEventListener('touchstart', handleUserWake, { passive: true });
    window.addEventListener('keydown', handleUserWake, { passive: true });

    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pointerdown', handleUserWake);
      window.removeEventListener('touchstart', handleUserWake);
      window.removeEventListener('keydown', handleUserWake);

      if (fallbackTimer !== null) {
        window.clearInterval(fallbackTimer);
        fallbackTimer = null;
      }
      if (fallbackStream) {
        fallbackStream.getTracks().forEach((t) => t.stop());
        fallbackStream = null;
      }
      if (fallbackVideo) {
        fallbackVideo.pause();
        fallbackVideo.srcObject = null;
        fallbackVideo.remove();
        fallbackVideo = null;
      }
      fallbackCanvas = null;

      if (wakeLock) {
        void wakeLock.release().catch(() => {});
        wakeLock = null;
      }
    };
  }, [enabled]);
}
