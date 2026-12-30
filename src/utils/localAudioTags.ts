export interface ParsedAudioTags {
  title: string;
  artist: string;
  album: string;
  year?: number;
  genre?: string;
  coverDataUrl?: string;
}

export function parseTrackFilename(filename: string): { title: string; artist: string } {
  const base = filename
    .replace(/\.[^/.]+$/, '')
    .replace(/^\d+[\s._-]+/, '')
    .replace(/[_]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();

  const dashIdx = base.indexOf(' - ');
  if (dashIdx > 0 && dashIdx < base.length - 3) {
    const artist = base.slice(0, dashIdx).trim();
    const title = base.slice(dashIdx + 3).trim();
    if (artist && title) {
      return { title, artist };
    }
  }
  return {
    title: base || 'Untitled Audio',
    artist: 'Local Device File',
  };
}

function readSynchsafeInt(b0: number, b1: number, b2: number, b3: number): number {
  return ((b0 & 0x7f) << 21) | ((b1 & 0x7f) << 14) | ((b2 & 0x7f) << 7) | (b3 & 0x7f);
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) >>> 0) +
    (bytes[offset + 1] << 16) +
    (bytes[offset + 2] << 8) +
    bytes[offset + 3]
  );
}

function decodeId3Text(bytes: Uint8Array): string {
  if (bytes.length === 0) return '';
  const encoding = bytes[0];
  const payload = bytes.subarray(1);
  let text = '';
  try {
    if (encoding === 0) {
      text = new TextDecoder('iso-8859-1').decode(payload);
    } else if (encoding === 1) {
      const hasUtf16LeBom = payload.length >= 2 && payload[0] === 0xff && payload[1] === 0xfe;
      const hasUtf16BeBom = payload.length >= 2 && payload[0] === 0xfe && payload[1] === 0xff;
      if (hasUtf16BeBom) {
        text = new TextDecoder('utf-16be').decode(payload.subarray(2));
      } else if (hasUtf16LeBom) {
        text = new TextDecoder('utf-16le').decode(payload.subarray(2));
      } else {
        text = new TextDecoder('utf-16le').decode(payload);
      }
    } else if (encoding === 2) {
      text = new TextDecoder('utf-16be').decode(payload);
    } else {
      text = new TextDecoder('utf-8').decode(payload);
    }
  } catch {
    text = new TextDecoder().decode(payload);
  }
  return text.replace(/\0+$/g, '').replace(/\0/g, ' / ').trim();
}

function parseApicFrame(frameBytes: Uint8Array): { mime: string; imageBytes: Uint8Array } | null {
  if (frameBytes.length < 16) return null;
  const encoding = frameBytes[0];
  let idx = 1;
  let mimeEnd = idx;
  while (mimeEnd < frameBytes.length && frameBytes[mimeEnd] !== 0) mimeEnd++;
  const mimeRaw = new TextDecoder('iso-8859-1').decode(frameBytes.subarray(idx, mimeEnd)).trim().toLowerCase();
  const mime =
    mimeRaw === 'image/png' || mimeRaw === 'image/jpeg' || mimeRaw === 'image/webp'
      ? mimeRaw
      : mimeRaw === 'jpg'
        ? 'image/jpeg'
        : mimeRaw.startsWith('image/')
          ? mimeRaw
          : 'image/jpeg';

  idx = mimeEnd + 1;
  if (idx >= frameBytes.length) return null;
  idx += 1; // skip picture type byte

  // skip null-terminated description based on encoding
  if (encoding === 1 || encoding === 2) {
    while (idx + 1 < frameBytes.length) {
      if (frameBytes[idx] === 0 && frameBytes[idx + 1] === 0) {
        idx += 2;
        break;
      }
      idx += 2;
    }
  } else {
    while (idx < frameBytes.length && frameBytes[idx] !== 0) idx++;
    idx += 1;
  }

  if (idx >= frameBytes.length) return null;
  const imageBytes = frameBytes.subarray(idx);
  if (imageBytes.length < 32) return null;
  return { mime, imageBytes };
}

/**
 * Pure, dependency-free ID3v2 (v2.3 & v2.4) metadata + APIC album art extractor.
 */
export function parseId3v2Buffer(buf: Uint8Array): Partial<ParsedAudioTags> & {
  coverMime?: string;
  coverBytes?: Uint8Array;
} {
  if (buf.length < 10) return {};
  if (buf[0] !== 0x49 || buf[1] !== 0x44 || buf[2] !== 0x33) return {}; // "ID3"

  const versionMajor = buf[3];
  if (versionMajor < 3 || versionMajor > 4) return {};

  const tagSize = readSynchsafeInt(buf[6], buf[7], buf[8], buf[9]);
  const limit = Math.min(buf.length, 10 + tagSize);

  let offset = 10;
  // Skip extended header if flag bit 6 is set
  if ((buf[5] & 0x40) !== 0 && offset + 4 <= limit) {
    const extSize =
      versionMajor === 4
        ? readSynchsafeInt(buf[offset], buf[offset + 1], buf[offset + 2], buf[offset + 3])
        : readUint32BE(buf, offset) + 4;
    offset += Math.max(4, extSize);
  }

  const out: Partial<ParsedAudioTags> & { coverMime?: string; coverBytes?: Uint8Array } = {};

  while (offset + 10 <= limit) {
    if (buf[offset] === 0) break;
    const frameId = String.fromCharCode(
      buf[offset],
      buf[offset + 1],
      buf[offset + 2],
      buf[offset + 3]
    );
    const frameSize =
      versionMajor === 4
        ? readSynchsafeInt(buf[offset + 4], buf[offset + 5], buf[offset + 6], buf[offset + 7])
        : readUint32BE(buf, offset + 4);

    if (!/^[A-Z0-9]{4}$/.test(frameId) || frameSize <= 0 || offset + 10 + frameSize > limit) {
      break;
    }

    const frameData = buf.subarray(offset + 10, offset + 10 + frameSize);
    if (frameId === 'TIT2') {
      const val = decodeId3Text(frameData);
      if (val) out.title = val;
    } else if (frameId === 'TPE1') {
      const val = decodeId3Text(frameData);
      if (val) out.artist = val;
    } else if (frameId === 'TALB') {
      const val = decodeId3Text(frameData);
      if (val) out.album = val;
    } else if (frameId === 'TYER' || frameId === 'TDRC') {
      const val = decodeId3Text(frameData);
      const yr = Number(val.slice(0, 4));
      if (Number.isFinite(yr) && yr > 1900 && yr < 2100) out.year = yr;
    } else if (frameId === 'TCON') {
      const val = decodeId3Text(frameData).replace(/^\(\d+\)/, '').trim();
      if (val) out.genre = val;
    } else if (frameId === 'APIC' && !out.coverBytes) {
      const parsedApic = parseApicFrame(frameData);
      if (parsedApic) {
        out.coverMime = parsedApic.mime;
        out.coverBytes = parsedApic.imageBytes;
      }
    }

    offset += 10 + frameSize;
  }

  return out;
}

export async function extractAudioTagsFromFile(file: File): Promise<ParsedAudioTags> {
  const fallback = parseTrackFilename(file.name);
  try {
    // Read up to 768 KB header chunk (sufficient for ID3v2 tags + embedded album cover)
    const sliceLen = Math.min(file.size, 768 * 1024);
    const ab = await file.slice(0, sliceLen).arrayBuffer();
    const parsed = parseId3v2Buffer(new Uint8Array(ab));

    let coverDataUrl: string | undefined;
    if (parsed.coverBytes && parsed.coverMime) {
      const blob = new Blob([parsed.coverBytes as BlobPart], { type: parsed.coverMime });
      coverDataUrl = URL.createObjectURL(blob);
    }

    return {
      title: parsed.title || fallback.title,
      artist: parsed.artist || fallback.artist,
      album: parsed.album || 'Local Device Library',
      year: parsed.year,
      genre: parsed.genre,
      coverDataUrl,
    };
  } catch {
    return {
      title: fallback.title,
      artist: fallback.artist,
      album: 'Local Device Library',
    };
  }
}
