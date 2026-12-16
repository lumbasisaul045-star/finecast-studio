/**
 * Injects or updates the EBML Segment -> Info -> Duration (and TimecodeScale)
 * in a MediaRecorder-generated WebM Blob so Android/iOS Galleries and desktop
 * media players show the exact total recording duration instead of 00:00.
 *
 * Operates strictly on the leading header slice (first 64 KB) for instant execution
 * with zero extra memory pressure even on long recordings.
 */

const WEBM_HEADER_SCAN_BYTES = 65536;

function readVint(bytes: Uint8Array, offset: number): { value: number; length: number; unknown: boolean } | null {
  if (offset >= bytes.length) return null;
  const first = bytes[offset];
  if (first === 0) return null;

  let length = 1;
  let mask = 0x80;
  while (length <= 8 && (first & mask) === 0) {
    mask >>= 1;
    length += 1;
  }
  if (length > 8 || offset + length > bytes.length) return null;

  let value = first & (mask - 1);
  let allOnes = value === mask - 1;
  for (let i = 1; i < length; i += 1) {
    const b = bytes[offset + i];
    if (b !== 0xff) allOnes = false;
    value = value * 256 + b;
  }
  return { value, length, unknown: allOnes };
}

function readElementId(bytes: Uint8Array, offset: number): { id: number; length: number } | null {
  if (offset >= bytes.length) return null;
  const first = bytes[offset];
  if (first === 0) return null;

  let length = 1;
  let mask = 0x80;
  while (length <= 4 && (first & mask) === 0) {
    mask >>= 1;
    length += 1;
  }
  if (length > 4 || offset + length > bytes.length) return null;

  let id = 0;
  for (let i = 0; i < length; i += 1) {
    id = id * 256 + bytes[offset + i];
  }
  return { id, length };
}

function writeUintBE(value: number, byteLen: number): Uint8Array {
  const out = new Uint8Array(byteLen);
  let v = Math.max(0, Math.floor(value));
  for (let i = byteLen - 1; i >= 0; i -= 1) {
    out[i] = v & 0xff;
    v = Math.floor(v / 256);
  }
  return out;
}

function writeVintWidth(value: number, width: number): Uint8Array {
  const out = writeUintBE(value, width);
  const marker = 1 << (8 - width);
  out[0] = (out[0] & (marker - 1)) | marker;
  return out;
}

function encode8ByteVint(value: number): Uint8Array {
  const out = writeUintBE(value, 8);
  out[0] = 0x01;
  return out;
}

function readUint(bytes: Uint8Array, offset: number, length: number): number {
  let v = 0;
  for (let i = 0; i < length; i += 1) {
    v = v * 256 + bytes[offset + i];
  }
  return v;
}

export async function fixWebmDuration(blob: Blob, durationMs: number): Promise<Blob> {
  if (!blob || blob.size < 32 || !Number.isFinite(durationMs) || durationMs <= 0) {
    return blob;
  }

  const scanSize = Math.min(blob.size, WEBM_HEADER_SCAN_BYTES);
  const headBuf = await blob.slice(0, scanSize).arrayBuffer();
  const bytes = new Uint8Array(headBuf);

  // Locate EBML header (0x1A45DFA3) and Segment (0x18538067)
  let pos = 0;
  const ebmlId = readElementId(bytes, pos);
  if (!ebmlId || ebmlId.id !== 0x1a45dfa3) {
    return blob;
  }
  pos += ebmlId.length;
  const ebmlSize = readVint(bytes, pos);
  if (!ebmlSize) return blob;
  pos += ebmlSize.length + ebmlSize.value;

  const segId = readElementId(bytes, pos);
  if (!segId || segId.id !== 0x18538067) {
    return blob;
  }
  const segSizeOffset = pos + segId.length;
  const segSize = readVint(bytes, segSizeOffset);
  if (!segSize) return blob;

  let cursor = segSizeOffset + segSize.length;

  // Walk Segment top-level children within header window to find Info (0x1549A966)
  let infoSizeOffset = -1;
  let infoSizeInfo: { value: number; length: number; unknown: boolean } | null = null;
  let infoBodyStart = -1;
  let infoBodyEnd = -1;

  while (cursor < bytes.length - 4) {
    const childId = readElementId(bytes, cursor);
    if (!childId) break;
    const childSizeOffset = cursor + childId.length;
    const childSize = readVint(bytes, childSizeOffset);
    if (!childSize) break;
    const childBodyStart = childSizeOffset + childSize.length;

    if (childId.id === 0x1549a966) {
      infoSizeOffset = childSizeOffset;
      infoSizeInfo = childSize;
      infoBodyStart = childBodyStart;
      infoBodyEnd = childSize.unknown ? bytes.length : Math.min(bytes.length, childBodyStart + childSize.value);
      break;
    }

    if (childSize.unknown) break;
    cursor = childBodyStart + childSize.value;
  }

  if (infoBodyStart < 0 || !infoSizeInfo) {
    return blob;
  }

  // Inspect Info sub-elements for TimecodeScale (0x2AD7B1) & Duration (0x4489)
  let timecodeScaleNs = 1_000_000;
  let durationDataOffset = -1;
  let durationDataLen = 0;
  let sub = infoBodyStart;

  while (sub < infoBodyEnd - 2) {
    const subId = readElementId(bytes, sub);
    if (!subId) break;
    const subSizeOffset = sub + subId.length;
    const subSize = readVint(bytes, subSizeOffset);
    if (!subSize || subSize.unknown) break;
    const subDataStart = subSizeOffset + subSize.length;
    const subDataEnd = subDataStart + subSize.value;
    if (subDataEnd > infoBodyEnd) break;

    if (subId.id === 0x2ad7b1 && subSize.value >= 1 && subSize.value <= 8) {
      const parsedScale = readUint(bytes, subDataStart, subSize.value);
      if (parsedScale > 0) timecodeScaleNs = parsedScale;
    } else if (subId.id === 0x4489 && (subSize.value === 4 || subSize.value === 8)) {
      durationDataOffset = subDataStart;
      durationDataLen = subSize.value;
    } else if (subId.id === 0x1f43b675 || subId.id === 0x1654ae6b) {
      // Cluster or Tracks reached (in case Info had unknown size)
      infoBodyEnd = sub;
      break;
    }

    sub = subDataEnd;
  }

  const durationInTimecodeUnits = (durationMs * 1_000_000) / timecodeScaleNs;

  // Case 1: Duration tag already exists -> patch in place cleanly
  if (durationDataOffset >= 0) {
    const patched = new Uint8Array(bytes);
    const dv = new DataView(patched.buffer, patched.byteOffset, patched.byteLength);
    if (durationDataLen === 8) {
      dv.setFloat64(durationDataOffset, durationInTimecodeUnits, false);
    } else {
      dv.setFloat32(durationDataOffset, durationInTimecodeUnits, false);
    }
    return new Blob([patched, blob.slice(scanSize)], { type: blob.type || 'video/webm' });
  }

  // Case 2: Chrome/Android MediaRecorder omitted Duration -> insert 11-byte Duration tag at end of Info
  if (infoSizeInfo.unknown) {
    return blob;
  }

  const durationEl = new Uint8Array(11);
  durationEl[0] = 0x44;
  durationEl[1] = 0x89;
  durationEl[2] = 0x88; // 8-byte float VINT size
  new DataView(durationEl.buffer).setFloat64(3, durationInTimecodeUnits, false);

  const insertPos = infoBodyEnd;
  const newInfoBodyLen = infoSizeInfo.value + durationEl.length;

  // Check if Info VINT width can still encode newInfoBodyLen (max value for width w is 2^(7*w) - 2)
  const maxForWidth = (w: number) => Math.pow(2, 7 * w) - 2;
  const newInfoVintWidth =
    newInfoBodyLen <= maxForWidth(infoSizeInfo.length) ? infoSizeInfo.length : 4;
  const infoSizeBytes = writeVintWidth(newInfoBodyLen, newInfoVintWidth);
  const deltaBytes = durationEl.length + (newInfoVintWidth - infoSizeInfo.length);

  // Assemble updated head up to insertPos + new Duration + rest of scanned header
  const beforeInfoSize = bytes.slice(0, infoSizeOffset);
  const betweenInfoSizeAndInsert = bytes.slice(infoSizeOffset + infoSizeInfo.length, insertPos);
  const afterInsertInScan = bytes.slice(insertPos);

  const newHead = new Uint8Array(
    beforeInfoSize.length +
      infoSizeBytes.length +
      betweenInfoSizeAndInsert.length +
      durationEl.length +
      afterInsertInScan.length,
  );

  let writePos = 0;
  newHead.set(beforeInfoSize, writePos);
  writePos += beforeInfoSize.length;
  newHead.set(infoSizeBytes, writePos);
  writePos += infoSizeBytes.length;
  newHead.set(betweenInfoSizeAndInsert, writePos);
  writePos += betweenInfoSizeAndInsert.length;
  newHead.set(durationEl, writePos);
  writePos += durationEl.length;
  newHead.set(afterInsertInScan, writePos);

  // If Segment size is explicit & finite, increment it by deltaBytes
  if (!segSize.unknown) {
    const newSegValue = segSize.value + deltaBytes;
    if (newSegValue <= maxForWidth(segSize.length)) {
      const updatedSegSizeBytes = writeVintWidth(newSegValue, segSize.length);
      newHead.set(updatedSegSizeBytes, segSizeOffset);
    } else if (segSize.length === 8) {
      newHead.set(encode8ByteVint(newSegValue), segSizeOffset);
    }
  }

  // If a SeekHead (0x114D9B74) exists before Info, shift any SeekPosition (0x53AC) past insertPos
  const segDataStart = segSizeOffset + segSize.length;
  let shCursor = segDataStart;
  const infoRelOffset = infoSizeOffset - segDataStart;
  while (shCursor < infoSizeOffset - 4) {
    const shId = readElementId(newHead, shCursor);
    if (!shId) break;
    const shSizeOff = shCursor + shId.length;
    const shSize = readVint(newHead, shSizeOff);
    if (!shSize || shSize.unknown) break;
    const shBodyStart = shSizeOff + shSize.length;
    const shBodyEnd = shBodyStart + shSize.value;

    if (shId.id === 0x114d9b74 && shBodyEnd <= infoSizeOffset) {
      let s = shBodyStart;
      while (s < shBodyEnd - 2) {
        const entryId = readElementId(newHead, s);
        if (!entryId) break;
        const entrySizeOff = s + entryId.length;
        const entrySize = readVint(newHead, entrySizeOff);
        if (!entrySize || entrySize.unknown) break;
        const entryStart = entrySizeOff + entrySize.length;
        const entryEnd = entryStart + entrySize.value;
        if (entryId.id === 0x4dbb) {
          let p = entryStart;
          while (p < entryEnd - 2) {
            const kId = readElementId(newHead, p);
            if (!kId) break;
            const kSizeOff = p + kId.length;
            const kSize = readVint(newHead, kSizeOff);
            if (!kSize || kSize.unknown) break;
            const kDataStart = kSizeOff + kSize.length;
            if (kId.id === 0x53ac && kSize.value >= 1 && kSize.value <= 8) {
              const oldRel = readUint(newHead, kDataStart, kSize.value);
              if (oldRel > infoRelOffset) {
                const nextRel = oldRel + deltaBytes;
                const maxUnsigned = Math.pow(256, kSize.value) - 1;
                if (nextRel <= maxUnsigned) {
                  newHead.set(writeUintBE(nextRel, kSize.value), kDataStart);
                }
              }
            }
            p = kDataStart + kSize.value;
          }
        }
        s = entryEnd;
      }
      break;
    }

    shCursor = shBodyEnd;
  }

  return new Blob([newHead, blob.slice(scanSize)], { type: blob.type || 'video/webm' });
}
