const WS_CHUNK_SIZE = 256 * 1024; // 256 KB binary WebSocket frames

export interface Mp4ConversionResult {
  mp4Blob: Blob;
  downloadUrl: string;
  serverDownloadUrl?: string;
  fileName: string;
}

export async function convertVideoBlobToMp4(
  blob: Blob,
  desiredFileName: string,
  onProgress?: (pct: number, stage: 'uploading' | 'converting' | 'downloading') => void,
): Promise<Mp4ConversionResult> {
  const cleanBase =
    desiredFileName.replace(/\.(webm|mp4|mkv|mov|m4v|3gp|avi)$/i, '') || `finecast-${Date.now()}`;
  const targetName = `${cleanBase}.mp4`;

  return new Promise<Mp4ConversionResult>((resolve, reject) => {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${window.location.host}/ws/mp4`);
    ws.binaryType = 'arraybuffer';

    const receivedParts: ArrayBuffer[] = [];
    let expectedBytes = 0;
    let receivedBytes = 0;
    let finalFileName = targetName;
    let serverDownloadUrl: string | undefined;
    let settled = false;
    let convertSimPct = 62;

    const fail = (message: string) => {
      if (settled) return;
      settled = true;
      try {
        ws.close();
      } catch {
        // Ignore
      }
      reject(new Error(message));
    };

    ws.onerror = () => fail('Connection to MP4 converter failed. Check your internet and try again.');

    ws.onclose = () => {
      if (!settled) {
        fail('MP4 conversion connection closed unexpectedly.');
      }
    };

    ws.onopen = () => {
      onProgress?.(1, 'uploading');
      ws.send(
        JSON.stringify({
          type: 'start',
          fileName: targetName,
          mimeType: blob.type || '',
          size: blob.size,
        }),
      );
    };

    ws.onmessage = async (event) => {
      if (settled) return;

      if (event.data instanceof ArrayBuffer) {
        receivedParts.push(event.data);
        receivedBytes += event.data.byteLength;
        const dlPct =
          expectedBytes > 0 ? Math.min(99, 80 + Math.round((receivedBytes / expectedBytes) * 19)) : 90;
        onProgress?.(dlPct, 'downloading');
        return;
      }

      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(event.data)) as Record<string, unknown>;
      } catch {
        return;
      }

      if (msg['type'] === 'error') {
        fail(String(msg['error'] || 'MP4 conversion failed.'));
        return;
      }

      if (msg['type'] === 'ready') {
        if (typeof msg['fileName'] === 'string') finalFileName = msg['fileName'];
        try {
          let offset = 0;
          const total = blob.size;
          while (offset < total) {
            if (ws.readyState !== WebSocket.OPEN) {
              fail('Upload interrupted before finishing.');
              return;
            }
            const slice = blob.slice(offset, offset + WS_CHUNK_SIZE);
            const buf = await slice.arrayBuffer();
            ws.send(buf);
            offset += slice.size;

            const pct = total > 0 ? Math.min(60, Math.round((offset / total) * 60)) : 60;
            onProgress?.(pct, 'uploading');

            while (ws.bufferedAmount > 1024 * 1024 && ws.readyState === WebSocket.OPEN) {
              await new Promise((r) => window.setTimeout(r, 20));
            }
          }
          onProgress?.(62, 'converting');
          ws.send(JSON.stringify({ type: 'finish' }));
        } catch {
          fail('Could not read the selected video file from your device.');
        }
        return;
      }

      if (msg['type'] === 'progress') {
        convertSimPct = Math.min(78, convertSimPct + 2);
        onProgress?.(convertSimPct, 'converting');
        return;
      }

      if (msg['type'] === 'mp4:start') {
        expectedBytes = Number(msg['totalBytes'] || 0);
        if (typeof msg['fileName'] === 'string') finalFileName = msg['fileName'];
        if (typeof msg['serverDownloadUrl'] === 'string') {
          serverDownloadUrl = msg['serverDownloadUrl'];
        }
        onProgress?.(80, 'downloading');
        return;
      }

      if (msg['type'] === 'mp4:done') {
        settled = true;
        const mp4Blob = new Blob(receivedParts, { type: 'video/mp4' });
        const downloadUrl = URL.createObjectURL(mp4Blob);
        if (typeof msg['serverDownloadUrl'] === 'string') {
          serverDownloadUrl = msg['serverDownloadUrl'];
        }
        onProgress?.(100, 'downloading');
        try {
          ws.close();
        } catch {
          // Ignore
        }
        resolve({ mp4Blob, downloadUrl, serverDownloadUrl, fileName: finalFileName });
      }
    };
  });
}

export function triggerFileDownload(url: string, fileName: string): void {
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}
