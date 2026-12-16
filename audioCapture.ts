export const RAW_AUDIO_STORAGE_KEY = 'finecast_raw_audio_mode';

export function loadRawAudioPreference(): boolean {
  try {
    const saved = window.localStorage.getItem(RAW_AUDIO_STORAGE_KEY);
    if (saved === 'false') return false;
    return true; // Default ON: preserve original phone / mixer / soundcard audio
  } catch {
    return true;
  }
}

export function saveRawAudioPreference(rawAudioMode: boolean): void {
  try {
    window.localStorage.setItem(RAW_AUDIO_STORAGE_KEY, rawAudioMode ? 'true' : 'false');
  } catch {
    // Ignore storage quota errors
  }
}

export function buildAudioCaptureConstraints(
  deviceId: string | undefined,
  rawAudioMode: boolean,
  exactDevice = true,
): MediaTrackConstraints {
  const base: MediaTrackConstraints = rawAudioMode
    ? {
        // Disable speakerphone DSP (AEC/NS/AGC) so mixers, soundcards, and phone mics stay original
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        channelCount: { ideal: 2 },
        sampleRate: { ideal: 48000 },
      }
    : {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      };

  if (deviceId) {
    base.deviceId = exactDevice ? { exact: deviceId } : { ideal: deviceId };
  }
  return base;
}

/**
 * Tunes WebRTC SDP so Opus carries stereo 128kbps music/mixer clarity when Original Audio is enabled,
 * instead of downgrading to narrowband voice.
 */
export function enhanceOpusSdp(sdp: string | undefined, rawAudioMode: boolean): string | undefined {
  if (!sdp || !rawAudioMode) return sdp;
  const lines = sdp.split('\r\n');
  let opusPt: string | null = null;

  for (const line of lines) {
    const m = /^a=rtpmap:(\d+)\s+opus\/48000/i.exec(line);
    if (m) {
      opusPt = m[1];
      break;
    }
  }
  if (!opusPt) return sdp;

  let foundFmtp = false;
  const out = lines.map((line) => {
    if (line.startsWith(`a=fmtp:${opusPt} `)) {
      foundFmtp = true;
      let updated = line;
      if (!updated.includes('stereo=')) updated += ';stereo=1';
      if (!updated.includes('sprop-stereo=')) updated += ';sprop-stereo=1';
      if (!updated.includes('maxaveragebitrate=')) updated += ';maxaveragebitrate=128000';
      if (!updated.includes('cbr=')) updated += ';cbr=0';
      return updated;
    }
    return line;
  });

  if (!foundFmtp) {
    const rtpmapIdx = out.findIndex((l) => l.startsWith(`a=rtpmap:${opusPt} `));
    if (rtpmapIdx >= 0) {
      out.splice(
        rtpmapIdx + 1,
        0,
        `a=fmtp:${opusPt} minptime=10;useinbandfec=1;stereo=1;sprop-stereo=1;maxaveragebitrate=128000`,
      );
    }
  }

  return out.join('\r\n');
}
