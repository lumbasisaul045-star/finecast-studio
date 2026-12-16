import { DEFAULT_BROADCAST_OVERLAY, type BroadcastOverlayConfig } from '../types';

const OVERLAY_DRAFT_STORAGE_KEY = 'finecast_overlay_draft_v1';

export function loadSavedOverlayDraft(): BroadcastOverlayConfig {
  try {
    const raw = window.localStorage.getItem(OVERLAY_DRAFT_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_BROADCAST_OVERLAY };
    const parsed = JSON.parse(raw) as Partial<BroadcastOverlayConfig>;
    return {
      ...DEFAULT_BROADCAST_OVERLAY,
      ...parsed,
      // Always start preview overlay OFF on fresh studio launch until user clicks Switch to Live
      enabled: false,
      tickerBgColor: parsed.tickerBgColor || DEFAULT_BROADCAST_OVERLAY.tickerBgColor,
      clockBgColor: parsed.clockBgColor || DEFAULT_BROADCAST_OVERLAY.clockBgColor,
      cardBgColor: parsed.cardBgColor || DEFAULT_BROADCAST_OVERLAY.cardBgColor,
      accentColor: parsed.accentColor || DEFAULT_BROADCAST_OVERLAY.accentColor,
      topRightTag: parsed.topRightTag || '',
      topRightTagBgColor:
        parsed.topRightTagBgColor || DEFAULT_BROADCAST_OVERLAY.topRightTagBgColor,
    };
  } catch {
    return { ...DEFAULT_BROADCAST_OVERLAY };
  }
}

export function saveOverlayDraft(overlay: BroadcastOverlayConfig): void {
  try {
    window.localStorage.setItem(OVERLAY_DRAFT_STORAGE_KEY, JSON.stringify(overlay));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export interface OverlayImageCache {
  logoImg: HTMLImageElement | null;
  logoSrc: string | null;
  lowerThirdImg: HTMLImageElement | null;
  lowerThirdSrc: string | null;
}

export async function compressOverlayImage(file: File, maxWidth = 1280): Promise<string> {
  const rawUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Invalid image format.'));
    el.src = rawUrl;
  });

  const scale = img.width > maxWidth ? maxWidth / img.width : 1;
  const targetW = Math.max(1, Math.round(img.width * scale));
  const targetH = Math.max(1, Math.round(img.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return rawUrl;

  ctx.clearRect(0, 0, targetW, targetH);
  ctx.drawImage(img, 0, 0, targetW, targetH);
  return canvas.toDataURL('image/png');
}

function parseHexRgb(hex: string): { r: number; g: number; b: number } | null {
  const clean = (hex || '').trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
  };
}

function isLightColor(hex: string): boolean {
  const rgb = parseHexRgb(hex);
  if (!rgb) return false;
  const luminance = 0.299 * rgb.r + 0.587 * rgb.g + 0.114 * rgb.b;
  return luminance > 160;
}

function hexWithAlpha(hex: string, alpha: number, fallbackRgba: string): string {
  const rgb = parseHexRgb(hex);
  if (!rgb) return fallbackRgba;
  return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha})`;
}

export function drawBroadcastOverlay(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  overlay: BroadcastOverlayConfig,
  cache: OverlayImageCache,
  nowMs: number,
  isLiveBadgeActive: boolean,
) {
  if (!overlay.enabled) return;

  ctx.save();

  const accentHex = overlay.accentColor || '#C90A24';
  const tickerHex = overlay.tickerBgColor || '#0A0C10';
  const clockHex = overlay.clockBgColor || '#C90A24';
  const cardHex = overlay.cardBgColor || '#0F1218';

  const leftOffset = Math.round(w * 0.025);
  const rightOffset = Math.round(w * 0.025);
  const topOffset = Math.round(h * 0.032);

  // 1. Station / Event Logo (Top-Right Corner Only)
  if (overlay.logoDataUrl && cache.logoImg?.complete && cache.logoImg.naturalWidth > 0) {
    const maxLogoH = Math.round(h * 0.11);
    const maxLogoW = Math.round(w * 0.22);
    const ratio = Math.min(maxLogoW / cache.logoImg.naturalWidth, maxLogoH / cache.logoImg.naturalHeight);
    const drawW = Math.round(cache.logoImg.naturalWidth * ratio);
    const drawH = Math.round(cache.logoImg.naturalHeight * ratio);
    ctx.drawImage(cache.logoImg, w - drawW - rightOffset, topOffset, drawW, drawH);
  }

  // 1b. Top-Left Corner Live / Location Tag (e.g. "LIVE", "LIVE KAKAMEGA")
  const cornerTag = (overlay.topRightTag || '').trim();
  if (cornerTag.length > 0) {
    const tagBgHex = overlay.topRightTagBgColor || '#C90A24';
    const tagLight = isLightColor(tagBgHex);
    const tagFontSize = Math.max(12, Math.round(h * 0.023));
    ctx.font = `700 ${tagFontSize}px "Inter", sans-serif`;
    const padX = Math.round(w * 0.013);
    const dotR = Math.max(3, Math.round(tagFontSize * 0.2));
    const dotSpace = dotR * 2 + Math.round(tagFontSize * 0.45);
    const textW = ctx.measureText(cornerTag).width;
    const maxTagW = Math.round(w * 0.45);
    const boxW = Math.min(maxTagW, Math.round(textW + padX * 2 + dotSpace));
    const boxH = Math.round(tagFontSize * 1.72);
    const boxX = leftOffset;
    const boxY = topOffset;

    ctx.fillStyle = hexWithAlpha(tagBgHex, 0.94, 'rgba(201, 10, 36, 0.94)');
    ctx.fillRect(boxX, boxY, boxW, boxH);

    // Subtle live dot
    ctx.beginPath();
    ctx.arc(boxX + padX + dotR, boxY + boxH / 2, dotR, 0, Math.PI * 2);
    ctx.fillStyle = tagLight ? '#C90A24' : '#FFFFFF';
    ctx.fill();

    ctx.fillStyle = tagLight ? '#0B0C0E' : '#FFFFFF';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      cornerTag,
      boxX + padX + dotSpace,
      boxY + boxH / 2 + 1,
      boxW - padX * 2 - dotSpace,
    );
  }

  const hasTicker = overlay.runningText.trim().length > 0;
  const barH = hasTicker || overlay.showClock ? Math.max(28, Math.round(h * 0.064)) : 0;

  // 2. Lower-Third Graphic: Either Custom Uploaded PNG Design OR Built-in Editable Banner
  if (
    overlay.useCustomLowerThird &&
    overlay.customLowerThirdUrl &&
    cache.lowerThirdImg?.complete &&
    cache.lowerThirdImg.naturalWidth > 0
  ) {
    const maxBannerW = Math.round(w * 0.92);
    const maxBannerH = Math.round(h * 0.28);
    const ratio = Math.min(
      maxBannerW / cache.lowerThirdImg.naturalWidth,
      maxBannerH / cache.lowerThirdImg.naturalHeight,
    );
    const drawW = Math.round(cache.lowerThirdImg.naturalWidth * ratio);
    const drawH = Math.round(cache.lowerThirdImg.naturalHeight * ratio);
    const x = Math.round((w - drawW) / 2);
    const y = h - barH - drawH - Math.round(h * 0.025);
    ctx.drawImage(cache.lowerThirdImg, x, y, drawW, drawH);
  } else if (overlay.title.trim() || overlay.subtitle.trim()) {
    const titleText = overlay.title.trim();
    const subText = overlay.subtitle.trim();

    const titleSize = Math.max(18, Math.round(h * 0.038));
    const subSize = Math.max(13, Math.round(h * 0.025));

    ctx.font = `700 ${titleSize}px "Inter", sans-serif`;
    const titleW = titleText ? ctx.measureText(titleText).width : 0;
    ctx.font = `500 ${subSize}px "Inter", sans-serif`;
    const subW = subText ? ctx.measureText(subText).width : 0;

    const padX = Math.round(w * 0.02);
    const minCardW = Math.round(w * 0.34);
    const maxCardW = Math.round(w * 0.78);
    const cardW = Math.min(maxCardW, Math.max(minCardW, Math.max(titleW, subW) + padX * 2 + 16));
    const titleBoxH = titleText ? Math.round(titleSize * 1.65) : 0;
    const subBoxH = subText ? Math.round(subSize * 1.6) : 0;
    const totalH = titleBoxH + subBoxH;

    const startX = Math.round(w * 0.035);
    const startY = h - barH - totalH - Math.round(h * 0.032);
    const cardIsLight = isLightColor(cardHex);

    // Accent bar on left
    ctx.fillStyle = accentHex;
    ctx.fillRect(startX, startY, 8, totalH);

    // Title band
    if (titleText) {
      ctx.fillStyle = hexWithAlpha(cardHex, 0.94, 'rgba(15, 18, 24, 0.94)');
      ctx.fillRect(startX + 8, startY, cardW - 8, titleBoxH);
      ctx.fillStyle = cardIsLight ? '#0B0C0E' : '#FFFFFF';
      ctx.font = `700 ${titleSize}px "Inter", sans-serif`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(titleText, startX + 8 + padX * 0.75, startY + titleBoxH / 2 + 1, cardW - padX * 1.5);
    }

    // Subtitle band
    if (subText) {
      ctx.fillStyle = hexWithAlpha(cardHex, cardIsLight ? 0.84 : 0.86, 'rgba(30, 36, 48, 0.9)');
      ctx.fillRect(startX + 8, startY + titleBoxH, cardW - 8, subBoxH);
      ctx.fillStyle = cardIsLight ? '#1E293B' : '#E2E8F0';
      ctx.font = `500 ${subSize}px "Inter", sans-serif`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(subText, startX + 8 + padX * 0.75, startY + titleBoxH + subBoxH / 2 + 1, cardW - padX * 1.5);
    }
  }

  // 3. Running Text Ticker Line + Bottom-Left Start Corner Time Display
  if (barH > 0) {
    const tickerY = h - barH;
    const padX = Math.round(w * 0.014);
    const now = new Date();
    const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
    const tagSize = Math.max(12, Math.round(h * 0.023));

    ctx.font = `700 ${tagSize}px "JetBrains Mono", monospace`;
    const clockTextW = ctx.measureText(timeStr).width;
    const badgeW = overlay.showClock
      ? Math.max(Math.round(w * 0.1), Math.round(clockTextW + padX * 2))
      : hasTicker && isLiveBadgeActive
        ? Math.round(w * 0.09)
        : 0;

    if (hasTicker) {
      const tickerText = overlay.runningText.trim();
      const tickerIsLight = isLightColor(tickerHex);

      // Full-width running text background (supports blue, red, yellow, black, or any custom hex)
      ctx.fillStyle = hexWithAlpha(tickerHex, 0.95, 'rgba(10, 12, 16, 0.95)');
      ctx.fillRect(0, tickerY, w, barH);

      // Top 2px accent rule
      ctx.fillStyle = accentHex;
      ctx.fillRect(0, tickerY, w, 2);

      // Bottom-left start corner: Time Display (independent clockBgColor) or LIVE badge
      if (badgeW > 0) {
        const badgeBg = overlay.showClock ? clockHex : accentHex;
        ctx.fillStyle = hexWithAlpha(badgeBg, 0.97, 'rgba(201, 10, 36, 0.97)');
        ctx.fillRect(0, tickerY, badgeW, barH);
        if (badgeBg.toUpperCase() === tickerHex.toUpperCase()) {
          ctx.fillStyle = accentHex;
          ctx.fillRect(badgeW - 2, tickerY, 2, barH);
        }
        ctx.fillStyle = isLightColor(badgeBg) ? '#0B0C0E' : '#FFFFFF';
        ctx.font = `700 ${tagSize}px "JetBrains Mono", monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(
          overlay.showClock ? timeStr : 'LIVE',
          badgeW / 2,
          tickerY + barH / 2 + 1,
        );
      }

      // Scrolling running text clipped cleanly to right of bottom-left corner badge
      ctx.save();
      const scrollStartX = badgeW > 0 ? badgeW + 10 : 10;
      ctx.beginPath();
      ctx.rect(scrollStartX, tickerY, w - scrollStartX - 10, barH);
      ctx.clip();

      const textSize = Math.max(13, Math.round(h * 0.026));
      ctx.font = `600 ${textSize}px "Inter", sans-serif`;
      ctx.fillStyle = tickerIsLight ? '#0B0C0E' : '#F8FAFC';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';

      const scrollChunk = `${tickerText}   •   `;
      const chunkW = Math.max(100, ctx.measureText(scrollChunk).width);
      const speedPxPerSec = Math.max(70, Math.round(w * 0.09));
      const offset = ((nowMs / 1000) * speedPxPerSec) % chunkW;

      let cursorX = scrollStartX + 8 - offset;
      while (cursorX < w + chunkW) {
        ctx.fillText(scrollChunk, cursorX, tickerY + barH / 2 + 1);
        cursorX += chunkW;
      }
      ctx.restore();
    } else if (overlay.showClock) {
      // Clock anchored cleanly at bottom-left start corner with its own clockBgColor
      ctx.fillStyle = hexWithAlpha(clockHex, 0.95, 'rgba(201, 10, 36, 0.95)');
      ctx.fillRect(0, tickerY, badgeW + 6, barH);
      ctx.fillStyle = isLightColor(clockHex) ? '#0B0C0E' : '#FFFFFF';
      ctx.font = `700 ${tagSize}px "JetBrains Mono", monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(timeStr, (badgeW + 6) / 2, tickerY + barH / 2 + 1);
    }
  }

  ctx.restore();
}

export function drawContainToCtx(
  ctx: CanvasRenderingContext2D,
  source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
  srcW: number,
  srcH: number,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
) {
  if (!srcW || !srcH) return;
  ctx.fillStyle = '#090B0E';
  ctx.fillRect(dx, dy, dw, dh);
  const scale = Math.min(dw / srcW, dh / srcH);
  const drawW = Math.round(srcW * scale);
  const drawH = Math.round(srcH * scale);
  const offsetX = dx + Math.round((dw - drawW) / 2);
  const offsetY = dy + Math.round((dh - drawH) / 2);
  ctx.drawImage(source, offsetX, offsetY, drawW, drawH);
}

interface ImageDecoderFrameResult {
  image: {
    displayWidth: number;
    displayHeight: number;
    duration?: number | null;
    close: () => void;
  };
}

interface WebImageDecoder {
  tracks: {
    ready: Promise<void>;
    selectedTrack?: { frameCount: number } | null;
  };
  decode: (options: { frameIndex: number }) => Promise<ImageDecoderFrameResult>;
  close: () => void;
}

export class GifCanvasPlayer {
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D | null;
  private decoder: WebImageDecoder | null = null;
  private timerId: number | null = null;
  private disposed = false;
  ready = false;

  constructor(url: string) {
    this.canvas = document.createElement('canvas');
    this.ctx = this.canvas.getContext('2d');
    void this.start(url);
  }

  private async start(url: string) {
    const DecoderCtor = (
      window as unknown as {
        ImageDecoder?: new (init: { data: BufferSource; type: string }) => WebImageDecoder;
      }
    ).ImageDecoder;
    if (!DecoderCtor) return;

    try {
      const res = await fetch(url);
      const buf = await res.arrayBuffer();
      if (this.disposed) return;

      const decoder = new DecoderCtor({ data: buf, type: 'image/gif' });
      this.decoder = decoder;
      await decoder.tracks.ready;
      if (this.disposed) {
        decoder.close();
        return;
      }

      const frameCount = decoder.tracks.selectedTrack?.frameCount || 1;
      let frameIndex = 0;

      const renderNext = async () => {
        if (this.disposed || !this.decoder) return;
        try {
          const result = await this.decoder.decode({ frameIndex });
          if (this.disposed) {
            result.image.close();
            return;
          }
          const img = result.image;
          if (this.canvas.width !== img.displayWidth || this.canvas.height !== img.displayHeight) {
            this.canvas.width = img.displayWidth;
            this.canvas.height = img.displayHeight;
          }
          this.ctx?.clearRect(0, 0, this.canvas.width, this.canvas.height);
          this.ctx?.drawImage(img as unknown as CanvasImageSource, 0, 0);
          this.ready = true;

          const delayMs = Math.max(20, Math.round((img.duration || 100_000) / 1000));
          img.close();

          if (frameCount > 1) {
            frameIndex = (frameIndex + 1) % frameCount;
            this.timerId = window.setTimeout(() => {
              void renderNext();
            }, delayMs);
          }
        } catch {
          // Stop decoding if GIF frame fails
        }
      };

      void renderNext();
    } catch {
      // Fallback to static <img> rendering if ImageDecoder fails
    }
  }

  dispose() {
    this.disposed = true;
    if (this.timerId !== null) {
      window.clearTimeout(this.timerId);
      this.timerId = null;
    }
    try {
      this.decoder?.close();
    } catch {
      // Ignore
    }
    this.decoder = null;
  }
}
