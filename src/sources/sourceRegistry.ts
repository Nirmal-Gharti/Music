import type { Track } from '../types/media';

export type CatalogSourceId =
  | 'google'
  | 'youtube'
  | 'jamendo'
  | 'audius'
  | 'archive'
  | 'soundcloud'
  | 'itunes'
  | 'local'
  | 'cloud';

export interface ModularSourceDescriptor {
  id: CatalogSourceId;
  name: string;
  role: 'open-downloadable' | 'official-mainstream' | 'personal-library';
  tagline: string;
  supportsSearch: boolean;
  supportsFullPlayback: boolean;
  supportsWebAudioFx: boolean;
  respectsLicenseFlags: boolean;
  defaultStatusText: string;
}

export interface ServerSourcesStatus {
  google?: { configured: boolean };
  youtube: { configured: boolean; mode: 'api-key' | 'oauth' | 'unconfigured' };
  audius: { configured: boolean; mode: 'authenticated' | 'public' };
  jamendo: { configured: boolean; archiveMirrorActive: boolean };
  archive: { configured: boolean; collections: string[] };
  soundcloud: { configured: boolean };
  lrclib: { configured: boolean };
}

/**
 * Clean "Player Core + Modular Sources" registry.
 * Adding a new authorized catalog only requires registering its descriptor + adapter
 * without changing playback, DSP FX, queue, lyrics, or offline storage core code.
 */
export const MODULAR_SOURCES: ModularSourceDescriptor[] = [
  {
    id: 'google',
    name: 'Google Web Search + Direct Play',
    role: 'official-mainstream',
    tagline: 'Searches the live Google web index for any song and resolves direct in-app playback right inside Cadence.',
    supportsSearch: true,
    supportsFullPlayback: true,
    supportsWebAudioFx: true,
    respectsLicenseFlags: true,
    defaultStatusText: 'Live Google Search + direct player',
  },
  {
    id: 'youtube',
    name: 'YouTube Music (Official Embed)',
    role: 'official-mainstream',
    tagline: 'Visible embedded video playback for mainstream global hits (stream-only, zero audio stripping).',
    supportsSearch: true,
    supportsFullPlayback: true,
    supportsWebAudioFx: false,
    respectsLicenseFlags: true,
    defaultStatusText: 'Visible 16:9 embed · Speed active',
  },
  {
    id: 'audius',
    name: 'Audius Open Network',
    role: 'open-downloadable',
    tagline: 'Independent electronic, hip-hop & lo-fi catalog checking official is_downloadable & CC license flags.',
    supportsSearch: true,
    supportsFullPlayback: true,
    supportsWebAudioFx: true,
    respectsLicenseFlags: true,
    defaultStatusText: 'Active · Respects is_downloadable & CC',
  },
  {
    id: 'jamendo',
    name: 'Jamendo Creative Commons',
    role: 'open-downloadable',
    tagline: 'Over 500k indie tracks checking Jamendo’s audiodownload_allowed flag plus Archive CC mirror.',
    supportsSearch: true,
    supportsFullPlayback: true,
    supportsWebAudioFx: true,
    respectsLicenseFlags: true,
    defaultStatusText: 'Direct v3 API + Archive CC mirror',
  },
  {
    id: 'archive',
    name: 'Internet Archive Audio',
    role: 'open-downloadable',
    tagline: 'Public-domain, Creative Commons, netlabel, and live-concert recordings cleared for streaming & offline.',
    supportsSearch: true,
    supportsFullPlayback: true,
    supportsWebAudioFx: true,
    respectsLicenseFlags: true,
    defaultStatusText: 'Active · Free CC & public domain MP3s',
  },
  {
    id: 'soundcloud',
    name: 'SoundCloud Official API',
    role: 'open-downloadable',
    tagline: 'Optional registered SoundCloud adapter honoring streamable & downloadable track flags.',
    supportsSearch: true,
    supportsFullPlayback: true,
    supportsWebAudioFx: true,
    respectsLicenseFlags: true,
    defaultStatusText: 'Optional client credentials',
  },
  {
    id: 'itunes',
    name: 'Apple Music / Spotify Official Links',
    role: 'official-mainstream',
    tagline: 'Official 30s Apple previews plus legal deep links to open full hits in Spotify or Apple Music.',
    supportsSearch: true,
    supportsFullPlayback: false,
    supportsWebAudioFx: true,
    respectsLicenseFlags: true,
    defaultStatusText: 'Active · Official links & 30s clips',
  },
  {
    id: 'local',
    name: 'Local Device & SD Card',
    role: 'personal-library',
    tagline: 'Zero-upload MP3, FLAC, M4A, WAV & OGG playback with automatic ID3 tag & cover art extraction.',
    supportsSearch: false,
    supportsFullPlayback: true,
    supportsWebAudioFx: true,
    respectsLicenseFlags: true,
    defaultStatusText: 'Offline-first · ID3 art & tags',
  },
  {
    id: 'cloud',
    name: 'Personal Cloud Audio Links',
    role: 'personal-library',
    tagline: 'Direct HTTPS links from your own Nextcloud, WebDAV, or personal audio storage.',
    supportsSearch: false,
    supportsFullPlayback: true,
    supportsWebAudioFx: true,
    respectsLicenseFlags: true,
    defaultStatusText: 'Active · Plays in unified playlists',
  },
];

export function isYouTubeEngineTrack(
  track: Pick<Track, 'onlineProvider' | 'youtubeVideoId' | 'streamUrl' | 'localFileUrl'> | null | undefined
): boolean {
  if (!track || track.localFileUrl || track.streamUrl) return false;
  return track.onlineProvider === 'youtube' || Boolean(track.youtubeVideoId);
}

/**
 * Single authoritative rule determining whether a track displays a Download button
 * or a clean "Stream only" badge based strictly on artist/license permissions.
 */
export function isTrackDownloadPermitted(track: Pick<
  Track,
  'onlineProvider' | 'localFileUrl' | 'downloadAllowed' | 'audiusTrackId' | 'archiveId' | 'jamendoTrackId' | 'soundcloudTrackId' | 'audioPreviewUrl' | 'cloudAudioUrl' | 'youtubeVideoId' | 'streamUrl'
>): boolean {
  if (track.localFileUrl) return true;
  if (track.onlineProvider === 'youtube') return false;
  if (track.onlineProvider === 'itunes') return false;
  if (track.youtubeVideoId && !track.streamUrl && !track.audiusTrackId && !track.archiveId) return false;
  if (typeof track.downloadAllowed === 'boolean') return track.downloadAllowed;
  if (track.onlineProvider === 'archive' || track.archiveId) return true;
  if (track.onlineProvider === 'cloud' || track.cloudAudioUrl) return true;
  if (track.onlineProvider === 'jamendo' && track.jamendoTrackId) return false;
  if (track.onlineProvider === 'soundcloud' && track.soundcloudTrackId) return false;
  return false;
}

export function buildOfficialPlatformLinks(track: Pick<Track, 'title' | 'artist' | 'onlineProvider' | 'externalUrl'>): {
  youtubeUrl: string;
  spotifyUrl: string;
  appleMusicUrl: string;
} {
  const q = encodeURIComponent(`${track.title} ${track.artist}`.trim());
  return {
    youtubeUrl:
      track.onlineProvider === 'youtube' && track.externalUrl
        ? track.externalUrl
        : `https://music.youtube.com/search?q=${q}`,
    spotifyUrl: `https://open.spotify.com/search/${q}`,
    appleMusicUrl:
      track.onlineProvider === 'itunes' && track.externalUrl
        ? track.externalUrl
        : `https://music.apple.com/search?term=${q}`,
  };
}
