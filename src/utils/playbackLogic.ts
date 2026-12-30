import type {
  DownloadEntry,
  MediaSegment,
  PlaybackOrigin,
  QualityTier,
  RepeatMode,
  SkipRules,
  Track,
} from '../types/media';

/**
 * Estimates file size in bytes for a track based on quality tier and optional video stream.
 */
export function estimateMediaSizeBytes(
  durationSec: number,
  quality: QualityTier,
  includeVideo = false
): number {
  const audioKbps: Record<QualityTier, number> = {
    low: 64,
    normal: 128,
    high: 256,
    lossless: 980,
  };
  const totalKbps = audioKbps[quality] + (includeVideo ? 1800 : 0);
  return Math.max(100_000, Math.round((durationSec * totalKbps * 1000) / 8));
}

/**
 * Resolves the highest-priority playback origin for a track:
 * Local File -> Permanent Offline Download -> Temporary Stream Cache -> Live Network Stream.
 */
export function resolvePlaybackSource(
  track: Track,
  downloads: DownloadEntry[],
  isOffline: boolean,
  hasOfflineBlob?: boolean
): {
  origin: PlaybackOrigin;
  available: boolean;
  reason: string;
} {
  if (track.localFileUrl || hasOfflineBlob) {
    return {
      origin: track.localFileUrl ? 'local' : 'offline',
      available: true,
      reason: track.localFileUrl
        ? 'Playing directly from device storage'
        : 'Playing saved audio from offline storage',
    };
  }

  // When caller explicitly reports IndexedDB status, do not pretend un-cached tracks work offline
  if (hasOfflineBlob === false && isOffline) {
    return {
      origin: 'stream',
      available: false,
      reason: 'Offline mode active and no audio file is saved on this device',
    };
  }

  const offlineEntry = downloads.find(
    (d) => d.trackId === track.id && d.storageType === 'offline' && d.status === 'completed'
  );
  if (offlineEntry) {
    return {
      origin: 'offline',
      available: true,
      reason: `Offline download (${offlineEntry.quality})`,
    };
  }

  const cacheEntry = downloads.find(
    (d) => d.trackId === track.id && d.storageType === 'cache' && d.status === 'completed'
  );
  if (cacheEntry) {
    return {
      origin: 'cache',
      available: true,
      reason: 'Instant playback from stream cache',
    };
  }

  if (isOffline) {
    return {
      origin: 'stream',
      available: false,
      reason: 'Offline mode active and track is not cached or downloaded',
    };
  }

  return {
    origin: 'stream',
    available: true,
    reason: 'Streaming live from primary audio source',
  };
}

/**
 * Detects whether the current playback timestamp falls inside a non-music/sponsor segment
 * that should trigger an auto-skip or notification based on user rules.
 */
export function findSkippableSegment(
  segments: MediaSegment[],
  currentTimeSec: number,
  rules: SkipRules,
  ignoredIds: Set<string> = new Set()
): { segment: MediaSegment; action: 'skip' | 'notify' } | null {
  for (const segment of segments) {
    if (ignoredIds.has(segment.id)) continue;
    const rule = rules[segment.category];
    if (rule === 'ignore') continue;
    if (currentTimeSec >= segment.startSec && currentTimeSec < segment.endSec - 0.35) {
      return { segment, action: rule };
    }
  }
  return null;
}

/**
 * Reorders an item in a queue array immutably.
 */
export function reorderQueue(
  queue: string[],
  fromIndex: number,
  toIndex: number
): string[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= queue.length ||
    toIndex >= queue.length ||
    fromIndex === toIndex
  ) {
    return queue;
  }
  const next = queue.slice();
  const [item] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, item);
  return next;
}

/**
 * Computes the next track ID given current index, queue, shuffle, and repeat mode.
 */
export function getNextTrackId(
  queue: string[],
  currentTrackId: string | null,
  repeat: RepeatMode,
  shuffle: boolean,
  rng: () => number = Math.random
): string | null {
  if (queue.length === 0) return null;
  if (repeat === 'one' && currentTrackId && queue.includes(currentTrackId)) {
    return currentTrackId;
  }

  const currentIdx = currentTrackId ? queue.indexOf(currentTrackId) : -1;

  if (shuffle && queue.length > 1) {
    const candidates = queue.filter((id) => id !== currentTrackId);
    const pickIdx = Math.floor(rng() * candidates.length);
    return candidates[Math.min(candidates.length - 1, Math.max(0, pickIdx))];
  }

  if (currentIdx === -1) return queue[0];
  if (currentIdx + 1 < queue.length) return queue[currentIdx + 1];
  return repeat === 'all' ? queue[0] : null;
}

/**
 * Computes the previous track ID. If playback is > 3s in, restart current track.
 */
export function getPreviousAction(
  queue: string[],
  currentTrackId: string | null,
  currentTimeSec: number,
  repeat: RepeatMode
): { type: 'restart' } | { type: 'track'; trackId: string } | { type: 'none' } {
  if (!currentTrackId) {
    return queue.length > 0 ? { type: 'track', trackId: queue[0] } : { type: 'none' };
  }
  if (currentTimeSec > 3.5) {
    return { type: 'restart' };
  }
  const idx = queue.indexOf(currentTrackId);
  if (idx > 0) return { type: 'track', trackId: queue[idx - 1] };
  if (repeat === 'all' && queue.length > 0) {
    return { type: 'track', trackId: queue[queue.length - 1] };
  }
  return { type: 'restart' };
}

/**
 * Computes equal-power crossfade gain pair (outgoing, incoming) for normalized progress 0..1.
 */
export function computeCrossfadeGains(progress: number): {
  outgoing: number;
  incoming: number;
} {
  const clamped = Math.max(0, Math.min(1, progress));
  return {
    outgoing: Math.cos(clamped * Math.PI * 0.5),
    incoming: Math.sin(clamped * Math.PI * 0.5),
  };
}

/**
 * Plans which oldest temporary stream cache entries should be evicted to respect cacheLimitMb.
 * Never evicts permanent offline downloads.
 */
export function planCacheEviction(
  entries: DownloadEntry[],
  cacheLimitMb: number
): { evictedTrackIds: string[]; retainedBytes: number } {
  const limitBytes = Math.max(0, cacheLimitMb) * 1024 * 1024;
  const cacheItems = entries
    .filter((e) => e.storageType === 'cache' && e.status === 'completed')
    .slice()
    .sort((a, b) => b.downloadedAt - a.downloadedAt); // newest first

  let usedBytes = 0;
  const evictedTrackIds: string[] = [];

  for (const item of cacheItems) {
    if (usedBytes + item.sizeBytes <= limitBytes) {
      usedBytes += item.sizeBytes;
    } else {
      evictedTrackIds.push(item.trackId);
    }
  }

  return { evictedTrackIds, retainedBytes: usedBytes };
}
