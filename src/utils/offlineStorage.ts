import type { SynthPreset } from '../types/media';

const DB_NAME = 'cadence_offline_audio_v1';
const STORE_NAME = 'blobs';
const DB_VERSION = 1;

export type OfflineSourceKind = 'studio' | 'full' | 'preview' | 'local';

export interface OfflineAudioRecord {
  trackId: string;
  blob: Blob;
  mimeType: string;
  sizeBytes: number;
  sourceKind: OfflineSourceKind;
  durationSec?: number;
  savedAt: number;
}

export interface OfflineAudioMeta {
  trackId: string;
  mimeType: string;
  sizeBytes: number;
  sourceKind: OfflineSourceKind;
  durationSec?: number;
  savedAt: number;
}

const urlCache = new Map<string, string>();
let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB is unavailable in this browser.'));
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'trackId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error ?? new Error('Failed to open offline audio database.'));
    };
  });
  return dbPromise;
}

function getOrCreateUrl(trackId: string, blob: Blob): string {
  const existing = urlCache.get(trackId);
  if (existing) return existing;
  const created = URL.createObjectURL(blob);
  urlCache.set(trackId, created);
  return created;
}

export function revokeOfflineBlobUrl(trackId: string): void {
  const existing = urlCache.get(trackId);
  if (existing) {
    try {
      URL.revokeObjectURL(existing);
    } catch {
      // Ignore revoke issues
    }
    urlCache.delete(trackId);
  }
}

export async function saveOfflineAudioBlob(
  trackId: string,
  blob: Blob,
  sourceKind: OfflineSourceKind,
  durationSec?: number
): Promise<{ url: string; meta: OfflineAudioMeta }> {
  const mimeType = blob.type || 'audio/wav';
  const record: OfflineAudioRecord = {
    trackId,
    blob,
    mimeType,
    sizeBytes: blob.size,
    sourceKind,
    durationSec: Number.isFinite(durationSec) && (durationSec ?? 0) > 0 ? Math.round(durationSec!) : undefined,
    savedAt: Date.now(),
  };

  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to store offline audio.'));
    tx.onabort = () => reject(tx.error ?? new Error('Offline audio write aborted.'));
  });

  revokeOfflineBlobUrl(trackId);
  const url = getOrCreateUrl(trackId, blob);
  return {
    url,
    meta: {
      trackId,
      mimeType,
      sizeBytes: blob.size,
      sourceKind,
      durationSec: record.durationSec,
      savedAt: record.savedAt,
    },
  };
}

export async function getOfflineAudioRecord(trackId: string): Promise<OfflineAudioRecord | null> {
  try {
    const db = await openDb();
    return await new Promise<OfflineAudioRecord | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(trackId);
      req.onsuccess = () => resolve((req.result as OfflineAudioRecord | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function getOfflineAudioBlobUrl(trackId: string): Promise<string | null> {
  const cached = urlCache.get(trackId);
  if (cached) return cached;
  const rec = await getOfflineAudioRecord(trackId);
  if (!rec) return null;
  return getOrCreateUrl(trackId, rec.blob);
}

export async function listOfflineAudioEntries(): Promise<Array<{ meta: OfflineAudioMeta; url: string }>> {
  try {
    const db = await openDb();
    const records = await new Promise<OfflineAudioRecord[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result as OfflineAudioRecord[] | undefined) ?? []);
      req.onerror = () => reject(req.error);
    });
    return records.map((rec) => ({
      meta: {
        trackId: rec.trackId,
        mimeType: rec.mimeType,
        sizeBytes: rec.sizeBytes,
        sourceKind: rec.sourceKind,
        durationSec: rec.durationSec,
        savedAt: rec.savedAt,
      },
      url: getOrCreateUrl(rec.trackId, rec.blob),
    }));
  } catch {
    return [];
  }
}

export async function deleteOfflineAudioBlob(trackId: string): Promise<void> {
  revokeOfflineBlobUrl(trackId);
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(trackId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore storage cleanup errors
  }
}

export async function clearAllOfflineAudioBlobs(): Promise<void> {
  for (const id of Array.from(urlCache.keys())) {
    revokeOfflineBlobUrl(id);
  }
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore
  }
}

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function encodeAudioBufferToWav(buffer: AudioBuffer): Blob {
  const numChannels = Math.min(2, buffer.numberOfChannels);
  const sampleRate = buffer.sampleRate;
  const numFrames = buffer.length;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = numFrames * blockAlign;
  const arrayBuffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(arrayBuffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  const channels: Float32Array[] = [];
  for (let c = 0; c < numChannels; c++) {
    channels.push(buffer.getChannelData(c));
  }

  let offset = 44;
  for (let i = 0; i < numFrames; i++) {
    for (let c = 0; c < numChannels; c++) {
      const sample = Math.max(-1, Math.min(1, channels[c][i]));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }

  return new Blob([arrayBuffer], { type: 'audio/wav' });
}

/**
 * Renders the FULL studio catalog song offline via OfflineAudioContext into a real
 * playable 16-bit PCM WAV Blob (16 kHz mono = only 32 KB/s, so a full 3:44 track is ~7.1 MB
 * and renders rapidly in-browser with complete end-to-end seeking).
 */
export async function renderSynthTrackToWavBlob(
  synth: SynthPreset,
  durationSec: number
): Promise<Blob> {
  const sampleRate = 16000;
  const safeDuration = Math.max(10, Math.min(420, Math.round(durationSec || 180)));
  const totalFrames = Math.floor(sampleRate * safeDuration);

  const OfflineCtx =
    window.OfflineAudioContext ||
    (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext })
      .webkitOfflineAudioContext;

  if (!OfflineCtx) {
    throw new Error('OfflineAudioContext is not supported in this browser.');
  }

  const ctx = new OfflineCtx(1, totalFrames, sampleRate);
  const master = ctx.createGain();
  master.gain.value = 0.68;

  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 950 + synth.padWarmth * 1850;
  filter.Q.value = 0.85;

  filter.connect(master);
  master.connect(ctx.destination);

  const beatSec = 60 / Math.max(55, synth.bpm || 96);
  const barSec = beatSec * 4;
  let t = 0.05;
  let barIdx = 0;

  while (t < safeDuration - 0.5) {
    const chord = synth.chords[barIdx % synth.chords.length] ?? [0, 3, 7];
    const chordEnd = Math.min(safeDuration, t + barSec);

    // Subtle song structure dynamics (intro -> verse -> chorus lift -> outro)
    const progress = t / safeDuration;
    const sectionGain =
      progress < 0.08
        ? 0.72
        : progress < 0.25
          ? 0.88
          : progress < 0.72
            ? 1.0
            : progress < 0.88
              ? 0.9
              : 0.7;

    // Warm chord pad voices
    chord.forEach((semi, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = synth.waveform;
      osc.frequency.setValueAtTime(midiToFreq(synth.rootMidi + semi), t);
      osc.detune.setValueAtTime((idx - 1) * 4, t);

      const peak = (0.095 * sectionGain) / Math.max(1, chord.length * 0.55);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(peak, Math.min(chordEnd, t + 0.35));
      gain.gain.exponentialRampToValueAtTime(0.0001, Math.max(t + 0.45, chordEnd - 0.05));

      osc.connect(gain);
      gain.connect(filter);
      osc.start(t);
      osc.stop(chordEnd + 0.05);
    });

    // Sub bass root note
    const bassOsc = ctx.createOscillator();
    const bassGain = ctx.createGain();
    bassOsc.type = synth.bassWaveform;
    bassOsc.frequency.setValueAtTime(midiToFreq(synth.rootMidi - 12 + (chord[0] ?? 0)), t);
    bassGain.gain.setValueAtTime(0.0001, t);
    bassGain.gain.linearRampToValueAtTime(0.22 * sectionGain, Math.min(chordEnd, t + 0.08));
    bassGain.gain.exponentialRampToValueAtTime(0.0001, Math.max(t + 0.2, chordEnd - 0.08));
    bassOsc.connect(bassGain);
    bassGain.connect(master);
    bassOsc.start(t);
    bassOsc.stop(chordEnd + 0.05);

    // Melodic arpeggio plucks on beats
    const scale = synth.scale.length > 0 ? synth.scale : [0, 2, 4, 7, 9];
    for (let step = 0; step < 4; step++) {
      const noteStart = t + step * beatSec;
      if (noteStart >= safeDuration - 0.2) break;
      const deg = scale[(barIdx * 2 + step * 3) % scale.length] ?? 0;
      const octaveShift = progress > 0.35 && progress < 0.72 && step % 2 === 1 ? 24 : 12;
      const pluckOsc = ctx.createOscillator();
      const pluckGain = ctx.createGain();
      pluckOsc.type = 'triangle';
      pluckOsc.frequency.setValueAtTime(midiToFreq(synth.rootMidi + octaveShift + deg), noteStart);
      pluckGain.gain.setValueAtTime(0.0001, noteStart);
      pluckGain.gain.linearRampToValueAtTime(
        0.068 * synth.moodEnergy * sectionGain,
        noteStart + 0.015
      );
      pluckGain.gain.exponentialRampToValueAtTime(
        0.0001,
        Math.min(safeDuration, noteStart + beatSec * 0.85)
      );
      pluckOsc.connect(pluckGain);
      pluckGain.connect(filter);
      pluckOsc.start(noteStart);
      pluckOsc.stop(Math.min(safeDuration, noteStart + beatSec));
    }

    t += barSec;
    barIdx++;
  }

  // Smooth fade-out at end
  master.gain.setValueAtTime(0.68, Math.max(0, safeDuration - 2.0));
  master.gain.linearRampToValueAtTime(0.0001, safeDuration);

  const rendered = await ctx.startRendering();
  return encodeAudioBufferToWav(rendered);
}
