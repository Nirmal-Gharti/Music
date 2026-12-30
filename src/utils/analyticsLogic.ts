import type { BackupPayload, ListeningEvent, Track } from '../types/media';

export interface ListeningSummary {
  totalMinutes: number;
  totalPlays: number;
  uniqueTracks: number;
  uniqueArtists: number;
  topTracks: Array<{ track: Track; plays: number; minutes: number }>;
  topArtists: Array<{ artist: string; plays: number; minutes: number }>;
  genreBreakdown: Array<{ genre: string; minutes: number; percentage: number }>;
  hourlyActivity: Array<{ hour: number; minutes: number }>;
  peakHour: number;
}

/**
 * Aggregates private on-device listening history into a Wrapped-style summary.
 */
export function aggregateListeningInsights(
  events: ListeningEvent[],
  tracks: Track[],
  range: 'month' | 'year',
  nowMs = Date.now()
): ListeningSummary {
  const windowMs = (range === 'month' ? 30 : 365) * 24 * 60 * 60 * 1000;
  const filtered = events.filter((e) => nowMs - e.timestamp <= windowMs);

  const trackMap = new Map(tracks.map((t) => [t.id, t]));
  const trackCounts = new Map<string, { plays: number; sec: number }>();
  const artistCounts = new Map<string, { plays: number; sec: number }>();
  const genreCounts = new Map<string, number>();
  const hourlySec = new Array<number>(24).fill(0);

  let totalSec = 0;

  for (const ev of filtered) {
    totalSec += ev.durationListenedSec;
    const tPrev = trackCounts.get(ev.trackId) ?? { plays: 0, sec: 0 };
    trackCounts.set(ev.trackId, {
      plays: tPrev.plays + 1,
      sec: tPrev.sec + ev.durationListenedSec,
    });

    const aPrev = artistCounts.get(ev.artist) ?? { plays: 0, sec: 0 };
    artistCounts.set(ev.artist, {
      plays: aPrev.plays + 1,
      sec: aPrev.sec + ev.durationListenedSec,
    });

    genreCounts.set(ev.genre, (genreCounts.get(ev.genre) ?? 0) + ev.durationListenedSec);

    const hour = new Date(ev.timestamp).getHours();
    hourlySec[hour] += ev.durationListenedSec;
  }

  const topTracks = [...trackCounts.entries()]
    .map(([id, data]) => {
      const track = trackMap.get(id);
      if (!track) return null;
      return {
        track,
        plays: data.plays,
        minutes: Math.round(data.sec / 60),
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null)
    .sort((a, b) => b.minutes - a.minutes || b.plays - a.plays)
    .slice(0, 6);

  const topArtists = [...artistCounts.entries()]
    .map(([artist, data]) => ({
      artist,
      plays: data.plays,
      minutes: Math.round(data.sec / 60),
    }))
    .sort((a, b) => b.minutes - a.minutes || b.plays - a.plays)
    .slice(0, 6);

  const genreTotal = [...genreCounts.values()].reduce((s, v) => s + v, 0);
  const genreBreakdown = [...genreCounts.entries()]
    .map(([genre, sec]) => ({
      genre,
      minutes: Math.round(sec / 60),
      percentage: genreTotal > 0 ? Math.round((sec / genreTotal) * 100) : 0,
    }))
    .sort((a, b) => b.minutes - a.minutes)
    .slice(0, 6);

  let peakHour = 21;
  let peakVal = -1;
  const hourlyActivity = hourlySec.map((sec, hour) => {
    if (sec > peakVal) {
      peakVal = sec;
      peakHour = hour;
    }
    return { hour, minutes: Math.round(sec / 60) };
  });

  return {
    totalMinutes: Math.round(totalSec / 60),
    totalPlays: filtered.length,
    uniqueTracks: trackCounts.size,
    uniqueArtists: artistCounts.size,
    topTracks,
    topArtists,
    genreBreakdown,
    hourlyActivity,
    peakHour,
  };
}

/**
 * Formats seconds as m:ss or h:mm:ss cleanly for tabular displays.
 */
export function formatDuration(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

/**
 * Formats bytes into human readable KB / MB / GB.
 */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${Math.max(0, Math.round(bytes))} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

/**
 * Validates an imported JSON backup payload before applying it to local storage.
 */
export function validateBackupPayload(input: unknown): {
  valid: boolean;
  error?: string;
  payload?: BackupPayload;
} {
  if (!input || typeof input !== 'object') {
    return { valid: false, error: 'Backup file is not a valid JSON object.' };
  }
  const candidate = input as Partial<BackupPayload>;
  if (typeof candidate.version !== 'number' || candidate.app !== 'cadence') {
    return { valid: false, error: 'Unrecognized backup format. Expected a Cadence export.' };
  }
  if (!Array.isArray(candidate.playlists) || !Array.isArray(candidate.likedTrackIds)) {
    return { valid: false, error: 'Backup is missing playlists or liked songs arrays.' };
  }
  return { valid: true, payload: candidate as BackupPayload };
}
