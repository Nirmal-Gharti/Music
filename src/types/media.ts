export type MediaKind = 'song' | 'podcast';

export type QualityTier = 'low' | 'normal' | 'high' | 'lossless';

export type ThemeMode = 'oled' | 'dark' | 'light' | 'system';

export type PlayerStyle = 'minimal' | 'dynamic' | 'lyric' | 'waveform';

export type RepeatMode = 'off' | 'all' | 'one';

export type PlaybackOrigin = 'offline' | 'cache' | 'stream' | 'local';

export type SegmentCategory =
  | 'intro'
  | 'sponsor'
  | 'outro'
  | 'silence'
  | 'talking';

export type SkipAction = 'skip' | 'notify' | 'ignore';

export type LyricProviderId = 'lrclib' | 'musixmatch' | 'netease' | 'local';

export type NavTab =
  | 'home'
  | 'explore'
  | 'search'
  | 'library'
  | 'downloads'
  | 'insights'
  | 'rooms'
  | 'blueprint'
  | 'settings';

export interface MediaSegment {
  id: string;
  category: SegmentCategory;
  startSec: number;
  endSec: number;
  label: string;
}

export interface LyricWord {
  text: string;
  startMs: number;
  endMs: number;
}

export interface LyricLine {
  timeMs: number;
  text: string;
  romanization?: string;
  translation?: string;
  words?: LyricWord[];
}

export interface LyricsDocument {
  trackId: string;
  provider: LyricProviderId;
  synced: boolean;
  language: string;
  lines: LyricLine[];
  isCustom?: boolean;
  matchedTitle?: string;
  matchedArtist?: string;
}

export interface SynthPreset {
  bpm: number;
  rootMidi: number;
  scale: number[];
  chords: number[][];
  waveform: OscillatorType;
  bassWaveform: OscillatorType;
  padWarmth: number;
  moodEnergy: number; // 0.2 - 1.0
}

export interface TrackComment {
  id: string;
  author: string;
  handle: string;
  timestamp: string;
  text: string;
  likes: number;
  dislikes: number;
  userVote?: 'like' | 'dislike' | null;
}

export interface Track {
  id: string;
  title: string;
  artist: string;
  album: string;
  year: number;
  genre: string;
  mood: string;
  kind: MediaKind;
  durationSec: number;
  plays: number;
  likes: number;
  dislikes: number;
  explicit?: boolean;
  hasVideo?: boolean;
  coverUrl?: string;
  accentHex: string;
  accentRgb: string;
  secondaryHex: string;
  artPattern: 'rings' | 'horizon' | 'prism' | 'waves' | 'grid' | 'monolith';
  videoSubtitle?: string;
  segments: MediaSegment[];
  synth: SynthPreset;
  lyricsSources?: Partial<Record<LyricProviderId, LyricsDocument>>;
  localFileUrl?: string;
  localFileSizeBytes?: number;
  sourceLabel?: string;
  isNewRelease?: boolean;
  isPodcastEpisode?: boolean;
  podcastShow?: string;
  description?: string;
  audiusTrackId?: string;
  youtubeVideoId?: string;
  archiveId?: string;
  archiveFile?: string;
  jamendoTrackId?: string;
  soundcloudTrackId?: string;
  cloudAudioUrl?: string;
  streamUrl?: string;
  isFullTrack?: boolean;
  downloadAllowed?: boolean;
  licenseLabel?: string;
  licenseUrl?: string;
  audioPreviewUrl?: string;
  externalUrl?: string;
  googleSourceUrl?: string;
  googleResolvedVia?: 'youtube' | 'audius' | 'archive' | 'itunes';
  onlineProvider?: 'audius' | 'youtube' | 'itunes' | 'archive' | 'jamendo' | 'soundcloud' | 'cloud' | 'google';
  previewFallback?: boolean;
}

export interface SearchSuggestion {
  id: string;
  type: 'song' | 'artist' | 'genre' | 'query';
  label: string;
  subtitle?: string;
  coverUrl?: string;
  track?: Track;
}

export interface Playlist {
  id: string;
  name: string;
  description: string;
  trackIds: string[];
  createdAt: number;
  updatedAt: number;
  pinned?: boolean;
  coverAccent: string;
}

export interface DownloadEntry {
  trackId: string;
  status: 'queued' | 'downloading' | 'paused' | 'completed' | 'failed';
  progress: number; // 0 to 100
  quality: QualityTier;
  includeVideo: boolean;
  sizeBytes: number;
  downloadedAt: number;
  storageType: 'offline' | 'cache';
  offlineKind?: 'studio' | 'full' | 'preview' | 'local';
  errorMessage?: string;
}

export type ReverbRoomId = 'studio' | 'club' | 'hall' | 'cathedral';

export interface EqualizerPreset {
  id: string;
  name: string;
  bands: number[]; // 10 bands in dB (-12 to +12)
  category: 'genre' | 'headphone' | 'vibe' | 'custom';
  fxPatch?: Partial<Omit<AudioEffectsState, 'enabled' | 'presetId' | 'bands'>>;
}

export interface AudioEffectsState {
  enabled: boolean;
  presetId: string;
  bands: number[]; // 32, 64, 125, 250, 500, 1k, 2k, 4k, 8k, 16k
  bassBoost: number; // 0 to 100
  reverb: number; // 0 to 100
  reverbRoom?: ReverbRoomId;
  delay: number; // 0 to 100
  delayTimeMs?: number; // 80 to 650
  delayFeedback?: number; // 0 to 65
  stereoWidth?: number; // 0 to 200 (100 = normal)
  tubeWarmth?: number; // 0 to 100
  compressor?: number; // 0 to 100
  makeupGainDb?: number; // -6 to +6
  spatial8d: boolean;
  spatialSpeed?: number; // 0.05 to 0.8 Hz
  spatialDepth?: number; // 0 to 100
  loudnessNormalize: boolean;
  crossfadeSec: number; // 0 to 12
  playbackRate: number; // 0.5 to 2.0
  preservePitch: boolean;
}

export interface SkipRules {
  intro: SkipAction;
  sponsor: SkipAction;
  outro: SkipAction;
  silence: SkipAction;
  talking: SkipAction;
}

export interface ListeningEvent {
  id: string;
  trackId: string;
  artist: string;
  genre: string;
  durationListenedSec: number;
  timestamp: number;
}

export interface AccountProfile {
  id: string;
  name: string;
  handle: string;
  mode: 'guest' | 'personal' | 'studio';
  accent: string;
}

export interface RoomParticipant {
  id: string;
  name: string;
  accent: string;
  isHost: boolean;
  joinedAt: number;
}

export interface RoomChatMessage {
  id: string;
  sender: string;
  text: string;
  timestamp: number;
}

export interface ListenRoomState {
  code: string;
  hostName: string;
  isHost: boolean;
  active: boolean;
  participants: RoomParticipant[];
  messages: RoomChatMessage[];
  lastSyncAt: number;
}

export interface AppPreferences {
  theme: ThemeMode;
  playerStyle: PlayerStyle;
  audioQuality: QualityTier;
  audioLanguage: string;
  wifiOnlyDownloads: boolean;
  cacheLimitMb: number;
  autoContinueRadio: boolean;
  canvasBackground: boolean;
  lyricProviderOrder: LyricProviderId[];
  lyricOffsetMs: number;
  showRomanization: boolean;
  showTranslation: boolean;
  skipRules: SkipRules;
  proxyMode: 'direct' | 'system' | 'custom';
  proxyAddress: string;
  fallbackEnabled: boolean;
  offlineSimulated: boolean;
  sourceFailureSimulated: boolean;
  activeProfileId: string;
}

export interface BackupPayload {
  version: number;
  exportedAt: string;
  app: string;
  likedTrackIds: string[];
  followedArtists: string[];
  pinnedIds: string[];
  playlists: Playlist[];
  preferences: AppPreferences;
  audioEffects: AudioEffectsState;
  customPresets: EqualizerPreset[];
  customLyrics: Record<string, LyricsDocument>;
  listeningHistory: ListeningEvent[];
}
