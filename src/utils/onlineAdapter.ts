import type { Track } from '../types/media';

export interface OnlineSearchItem {
  id: string;
  provider: 'audius' | 'youtube' | 'itunes' | 'archive' | 'jamendo' | 'soundcloud' | 'google';
  title: string;
  artist: string;
  album: string;
  year: number;
  genre: string;
  mood?: string;
  kind: 'song' | 'podcast';
  durationSec: number;
  coverUrl?: string;
  audiusTrackId?: string;
  youtubeVideoId?: string;
  archiveId?: string;
  archiveFile?: string;
  jamendoTrackId?: string;
  soundcloudTrackId?: string;
  streamUrl?: string;
  isFullTrack?: boolean;
  downloadAllowed?: boolean;
  licenseLabel?: string;
  licenseUrl?: string;
  audioPreviewUrl?: string;
  externalUrl?: string;
  googleSourceUrl?: string;
  googleResolvedVia?: 'youtube' | 'audius' | 'archive' | 'itunes';
  views?: number;
  likes?: number;
  description?: string;
}

export interface GoogleCitation {
  title?: string;
  url: string;
}

export interface OnlineSearchResponse {
  query: string;
  audiusCount: number;
  youtubeCount?: number;
  archiveCount?: number;
  jamendoCount?: number;
  soundcloudCount?: number;
  googleCount?: number;
  downloadableCount?: number;
  itunesCount: number;
  youtubeConfigured?: boolean;
  youtubeError?: string | null;
  jamendoConfigured?: boolean;
  soundcloudConfigured?: boolean;
  googleConfigured?: boolean;
  googleError?: string | null;
  googleCitations?: GoogleCitation[];
  count: number;
  results: OnlineSearchItem[];
}

export interface RemoteSuggestionItem {
  id: string;
  type: 'song' | 'artist' | 'genre';
  label: string;
  subtitle?: string;
  coverUrl?: string;
  item?: OnlineSearchItem;
}

export interface OnlineSuggestResponse {
  query: string;
  suggestions: RemoteSuggestionItem[];
}

export interface OnlineRecommendationsResponse {
  seedTitle: string;
  seedGenre: string;
  count: number;
  results: OnlineSearchItem[];
}

export interface YouTubeStatusResponse {
  serverKeyConfigured: boolean;
  available: boolean;
  reason?: string;
}

export interface DspAlternativeItem {
  track: OnlineSearchItem;
  confidence: 'exact' | 'close';
  matchLabel: string;
}

export interface DspAlternativesResponse {
  queryTitle: string;
  queryArtist: string;
  exactMatch: OnlineSearchItem | null;
  alternatives: DspAlternativeItem[];
}

export const DEFAULT_ONLINE_SYNTH = {
  bpm: 96,
  rootMidi: 57,
  scale: [0, 2, 3, 5, 7, 10],
  chords: [[0, 3, 7]],
  waveform: 'sine' as OscillatorType,
  bassWaveform: 'triangle' as OscillatorType,
  padWarmth: 0.5,
  moodEnergy: 0.5,
};

const GENRE_ACCENTS: Record<string, { hex: string; rgb: string; secondary: string }> = {
  electronic: { hex: '#4f86f7', rgb: '79, 134, 247', secondary: '#0f172a' },
  ambient: { hex: '#64a3b5', rgb: '100, 163, 181', secondary: '#0c1f24' },
  'lo-fi': { hex: '#35a682', rgb: '53, 166, 130', secondary: '#0b241c' },
  lofi: { hex: '#35a682', rgb: '53, 166, 130', secondary: '#0b241c' },
  'hip-hop': { hex: '#d98a4a', rgb: '217, 138, 74', secondary: '#24170c' },
  rap: { hex: '#d98a4a', rgb: '217, 138, 74', secondary: '#24170c' },
  rock: { hex: '#c46a5c', rgb: '196, 106, 92', secondary: '#24100d' },
  pop: { hex: '#8b5cf6', rgb: '139, 92, 246', secondary: '#18102b' },
  jazz: { hex: '#d98a4a', rgb: '217, 138, 74', secondary: '#1f160d' },
  classical: { hex: '#64a3b5', rgb: '100, 163, 181', secondary: '#111827' },
};

function pickAccent(genre: string, provider: OnlineSearchItem['provider']) {
  if (provider === 'google') {
    return { hex: '#3b82f6', rgb: '59, 130, 246', secondary: '#0c1a33' };
  }
  if (provider === 'youtube') {
    return { hex: '#ef4444', rgb: '239, 68, 68', secondary: '#260d10' };
  }
  if (provider === 'archive') {
    return { hex: '#64a3b5', rgb: '100, 163, 181', secondary: '#0c1f24' };
  }
  if (provider === 'jamendo') {
    return { hex: '#ec4899', rgb: '236, 72, 153', secondary: '#28101c' };
  }
  if (provider === 'soundcloud') {
    return { hex: '#f97316', rgb: '249, 115, 22', secondary: '#261408' };
  }
  const key = genre.toLowerCase();
  for (const [needle, val] of Object.entries(GENRE_ACCENTS)) {
    if (key.includes(needle)) return val;
  }
  return provider === 'audius'
    ? { hex: '#10b981', rgb: '16, 185, 129', secondary: '#0b241c' }
    : { hex: '#4f86f7', rgb: '79, 134, 247', secondary: '#0f172a' };
}

/**
 * Pure mapper converting normalized results from /api/search, /api/trending, or /api/recommendations
 * into Cadence Track objects.
 */
export function mapOnlineItemToTrack(item: OnlineSearchItem): Track {
  const isGoogle = item.provider === 'google';
  const isAudius = item.provider === 'audius';
  const isYouTube = item.provider === 'youtube';
  const isArchive = item.provider === 'archive';
  const isJamendo = item.provider === 'jamendo';
  const isSoundCloud = item.provider === 'soundcloud';
  const resolvedViaYouTube = Boolean(item.youtubeVideoId && !item.streamUrl);
  const isFullTrack =
    isGoogle
      ? item.googleResolvedVia !== 'itunes' && item.isFullTrack !== false
      : isAudius || isYouTube || isArchive || isJamendo || isSoundCloud
        ? item.isFullTrack !== false
        : Boolean(item.isFullTrack);
  const safeDuration =
    Number.isFinite(item.durationSec) && item.durationSec > 0
      ? Math.round(item.durationSec)
      : isFullTrack
        ? 180
        : 30;
  const genre = item.genre || (isArchive ? 'Open Audio' : isJamendo ? 'Indie CC' : 'Music');
  const accent = pickAccent(genre, item.provider);

  const downloadAllowed =
    typeof item.downloadAllowed === 'boolean'
      ? item.downloadAllowed
      : isArchive
        ? true
        : false;

  const sourceLabel = isGoogle
    ? item.googleResolvedVia === 'youtube'
      ? 'Google Search · YouTube Play'
      : item.googleResolvedVia === 'audius'
        ? downloadAllowed
          ? 'Google Search · Audius MP3'
          : 'Google Search · Audius Stream'
        : item.googleResolvedVia === 'archive'
          ? 'Google Search · Archive MP3'
          : 'Google Search · 30s Preview'
    : isYouTube
      ? 'YouTube Music · Official Video'
      : isArchive
        ? 'Internet Archive · Free MP3'
        : isJamendo
          ? downloadAllowed
            ? 'Jamendo · Downloadable'
            : 'Jamendo · Stream only'
          : isSoundCloud
            ? downloadAllowed
              ? 'SoundCloud · Downloadable'
              : 'SoundCloud · Stream only'
            : isAudius
              ? downloadAllowed
                ? 'Audius · Downloadable'
                : 'Audius · Stream only'
              : '30s preview';

  return {
    id: item.id,
    title: item.title || 'Untitled',
    artist: item.artist || 'Artist',
    album:
      item.album ||
      (isGoogle
        ? 'Google Search'
        : isYouTube
          ? 'YouTube Music'
          : isArchive
            ? 'Internet Archive'
            : isJamendo
              ? 'Jamendo'
              : isSoundCloud
                ? 'SoundCloud'
                : isAudius
                  ? 'Audius'
                  : 'Single'),
    year:
      Number.isFinite(item.year) && item.year > 1900
        ? item.year
        : new Date().getFullYear(),
    genre,
    mood: item.mood || (isFullTrack ? 'Full Track' : 'Preview'),
    kind: item.kind === 'podcast' ? 'podcast' : 'song',
    durationSec: safeDuration,
    plays: Number.isFinite(item.views) ? Number(item.views) : 0,
    likes: Number.isFinite(item.likes) ? Number(item.likes) : 0,
    dislikes: 0,
    hasVideo: isYouTube || resolvedViaYouTube,
    coverUrl: item.coverUrl,
    accentHex: accent.hex,
    accentRgb: accent.rgb,
    secondaryHex: accent.secondary,
    artPattern: isYouTube || resolvedViaYouTube ? 'monolith' : isArchive ? 'prism' : isAudius || isJamendo || isGoogle ? 'waves' : 'rings',
    segments: [],
    synth: DEFAULT_ONLINE_SYNTH,
    description: item.description,
    sourceLabel,
    audiusTrackId: item.audiusTrackId,
    youtubeVideoId: item.youtubeVideoId,
    archiveId: item.archiveId,
    archiveFile: item.archiveFile,
    jamendoTrackId: item.jamendoTrackId,
    soundcloudTrackId: item.soundcloudTrackId,
    streamUrl:
      item.streamUrl ||
      (item.audiusTrackId
        ? `/api/audio-stream/${encodeURIComponent(item.audiusTrackId)}`
        : item.archiveId && item.archiveFile
          ? `/api/archive-stream/${encodeURIComponent(item.archiveId)}/${encodeURIComponent(item.archiveFile)}`
          : item.jamendoTrackId
            ? `/api/jamendo-stream/${encodeURIComponent(item.jamendoTrackId)}`
            : item.soundcloudTrackId
              ? `/api/soundcloud-stream/${encodeURIComponent(item.soundcloudTrackId)}`
              : undefined),
    isFullTrack,
    downloadAllowed,
    licenseLabel: item.licenseLabel || (downloadAllowed ? 'Open / Permitted' : 'Stream only'),
    licenseUrl: item.licenseUrl,
    audioPreviewUrl: item.audioPreviewUrl,
    externalUrl: item.externalUrl,
    googleSourceUrl: item.googleSourceUrl,
    googleResolvedVia: item.googleResolvedVia,
    onlineProvider: item.provider,
    previewFallback: !isFullTrack,
  };
}

export function formatCompactCount(num: number): string {
  if (!Number.isFinite(num) || num <= 0) return '0';
  if (num >= 1_000_000_000) return `${(num / 1_000_000_000).toFixed(1).replace(/\.0$/, '')}B`;
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(Math.round(num));
}
