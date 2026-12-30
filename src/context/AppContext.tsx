import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AccountProfile,
  AppPreferences,
  AudioEffectsState,
  BackupPayload,
  DownloadEntry,
  EqualizerPreset,
  ListeningEvent,
  ListenRoomState,
  LyricProviderId,
  LyricsDocument,
  NavTab,
  PlaybackOrigin,
  Playlist,
  QualityTier,
  RepeatMode,
  Track,
  TrackComment,
} from '../types/media';
import {
  ACCOUNT_PROFILES,
  DEFAULT_EQ_PRESETS,
  DEFAULT_SYNTH_PRESET,
} from '../data/catalog';
import { audioEngine } from '../engine/audioEngine';
import {
  estimateMediaSizeBytes,
  findSkippableSegment,
  getNextTrackId,
  getPreviousAction,
  planCacheEviction,
  reorderQueue,
  resolvePlaybackSource,
} from '../utils/playbackLogic';
import { validateBackupPayload } from '../utils/analyticsLogic';
import { parseLrc } from '../utils/lyricsEngine';
import {
  mapOnlineItemToTrack,
  type OnlineRecommendationsResponse,
  type OnlineSearchItem,
  type YouTubeStatusResponse,
} from '../utils/onlineAdapter';
import { pickNextSimilarTrack, rankSimilarTracks } from '../utils/recommendations';
import {
  deleteOfflineAudioBlob,
  listOfflineAudioEntries,
  saveOfflineAudioBlob,
  type OfflineAudioMeta,
} from '../utils/offlineStorage';
import {
  getCurrentIdToken,
  signInWithGoogle,
  signOutUser,
  subscribeToAuth,
  type AuthUserInfo,
} from '../auth/firebaseAuth';
import { isTrackDownloadPermitted, isYouTubeEngineTrack } from '../sources/sourceRegistry';
import { extractAudioTagsFromFile, parseTrackFilename } from '../utils/localAudioTags';

const STORAGE_KEY = 'cadence_studio_state_v3';
const YT_TOKEN_SESSION_KEY = 'cadence_yt_access_token';

export type SignInModalReason = 'download' | 'youtube' | 'account';

export interface ToastMessage {
  id: string;
  text: string;
  actionLabel?: string;
  onAction?: () => void;
  tone?: 'info' | 'success' | 'warning';
}

interface PersistedState {
  likedTrackIds: string[];
  followedArtists: string[];
  pinnedIds: string[];
  playlists: Playlist[];
  downloads: DownloadEntry[];
  preferences: AppPreferences;
  audioEffects: AudioEffectsState;
  customPresets: EqualizerPreset[];
  customLyrics: Record<string, LyricsDocument>;
  listeningHistory: ListeningEvent[];
  searchHistory: string[];
  completedMilestones: string[];
  comments: Record<string, TrackComment[]>;
  queueIds: string[];
  currentTrackId: string;
  currentTimeSec: number;
  shuffle: boolean;
  repeatMode: RepeatMode;
  volume: number;
  onlineTracks?: Track[];
  cloudTracks?: Track[];
}

const DEFAULT_PREFERENCES: AppPreferences = {
  theme: 'oled',
  playerStyle: 'dynamic',
  audioQuality: 'high',
  audioLanguage: 'English',
  wifiOnlyDownloads: true,
  cacheLimitMb: 256,
  autoContinueRadio: true,
  canvasBackground: true,
  lyricProviderOrder: ['lrclib', 'musixmatch', 'netease', 'local'],
  lyricOffsetMs: 0,
  showRomanization: true,
  showTranslation: true,
  skipRules: {
    intro: 'notify',
    sponsor: 'skip',
    outro: 'notify',
    silence: 'skip',
    talking: 'notify',
  },
  proxyMode: 'direct',
  proxyAddress: '',
  fallbackEnabled: true,
  offlineSimulated: false,
  sourceFailureSimulated: false,
  activeProfileId: 'guest',
};

const DEFAULT_EFFECTS: AudioEffectsState = {
  enabled: true,
  presetId: 'flat',
  bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  bassBoost: 18,
  reverb: 10,
  reverbRoom: 'studio',
  delay: 0,
  delayTimeMs: 300,
  delayFeedback: 26,
  stereoWidth: 100,
  tubeWarmth: 0,
  compressor: 24,
  makeupGainDb: 0,
  spatial8d: false,
  spatialSpeed: 0.16,
  spatialDepth: 82,
  loudnessNormalize: true,
  crossfadeSec: 2,
  playbackRate: 1,
  preservePitch: true,
};

function isDemoId(id: string): boolean {
  return id.startsWith('tr-') || id.startsWith('pl-midnight') || id.startsWith('pl-');
}

function isDemoTrackId(id: string): boolean {
  return id.startsWith('tr-');
}

function sanitizeStoredTracks(raw: unknown): Track[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((t): t is Track => {
    if (!t || typeof t !== 'object') return false;
    const tr = t as Track;
    const id = String(tr.id ?? '');
    if (!id || isDemoTrackId(id)) return false;
    return Boolean(tr.onlineProvider || tr.localFileUrl);
  });
}

function createEmptyState(): PersistedState {
  return {
    likedTrackIds: [],
    followedArtists: [],
    pinnedIds: [],
    playlists: [],
    downloads: [],
    preferences: DEFAULT_PREFERENCES,
    audioEffects: DEFAULT_EFFECTS,
    customPresets: [],
    customLyrics: {},
    listeningHistory: [],
    searchHistory: [],
    completedMilestones: [],
    comments: {},
    queueIds: [],
    currentTrackId: '',
    currentTimeSec: 0,
    shuffle: false,
    repeatMode: 'all',
    volume: 0.78,
    onlineTracks: [],
    cloudTracks: [],
  };
}

function loadInitialState(): PersistedState {
  const fallback = createEmptyState();
  if (typeof window === 'undefined') return fallback;
  try {
    // Drop legacy demo-seeded keys so Glass Harbor / fake timeout flags can never leak back
    window.localStorage.removeItem('cadence_studio_state_v1');
    window.localStorage.removeItem('cadence_studio_state_v2');

    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<PersistedState>;
    const cleanOnline = sanitizeStoredTracks(parsed.onlineTracks);
    const cleanCloud = sanitizeStoredTracks(parsed.cloudTracks);
    const cleanLiked = Array.isArray(parsed.likedTrackIds)
      ? parsed.likedTrackIds.filter((id) => typeof id === 'string' && !isDemoTrackId(id))
      : [];
    const cleanQueue = Array.isArray(parsed.queueIds)
      ? parsed.queueIds.filter((id) => typeof id === 'string' && !isDemoTrackId(id))
      : [];
    const cleanTrackId =
      typeof parsed.currentTrackId === 'string' && !isDemoTrackId(parsed.currentTrackId)
        ? parsed.currentTrackId
        : '';
    const cleanDownloads = Array.isArray(parsed.downloads)
      ? parsed.downloads.filter(
          (d) => d && typeof d.trackId === 'string' && !isDemoTrackId(d.trackId)
        )
      : [];
    const cleanPlaylists = Array.isArray(parsed.playlists)
      ? parsed.playlists
          .filter((p) => p && typeof p.id === 'string' && !isDemoId(p.id))
          .map((p) => ({
            ...p,
            trackIds: Array.isArray(p.trackIds)
              ? p.trackIds.filter((tid) => typeof tid === 'string' && !isDemoTrackId(tid))
              : [],
          }))
      : [];

    return {
      ...fallback,
      ...parsed,
      likedTrackIds: cleanLiked,
      playlists: cleanPlaylists,
      onlineTracks: cleanOnline,
      cloudTracks: cleanCloud,
      currentTrackId: cleanTrackId,
      queueIds: cleanQueue,
      downloads: cleanDownloads,
      preferences: {
        ...DEFAULT_PREFERENCES,
        ...(parsed.preferences ?? {}),
        sourceFailureSimulated: false, // Never simulate fake timeout banners
        skipRules: {
          ...DEFAULT_PREFERENCES.skipRules,
          ...(parsed.preferences?.skipRules ?? {}),
        },
      },
      audioEffects: {
        ...DEFAULT_EFFECTS,
        ...(parsed.audioEffects ?? {}),
      },
    };
  } catch {
    return fallback;
  }
}

interface AppContextValue {
  // Navigation & Overlays
  activeTab: NavTab;
  setActiveTab: (tab: NavTab) => void;
  nowPlayingOpen: boolean;
  setNowPlayingOpen: (open: boolean) => void;
  playerDrawerTab: 'lyrics' | 'queue' | 'effects' | 'comments';
  setPlayerDrawerTab: (tab: 'lyrics' | 'queue' | 'effects' | 'comments') => void;
  playlistPickerTrackId: string | null;
  setPlaylistPickerTrackId: (id: string | null) => void;
  ambientMicOpen: boolean;
  setAmbientMicOpen: (open: boolean) => void;
  quoteModalData: { lines: string[]; track: Track } | null;
  setQuoteModalData: (data: { lines: string[]; track: Track } | null) => void;

  // Optional Google Auth & YouTube Music Status
  authUser: AuthUserInfo | null;
  authReady: boolean;
  signInModalOpen: boolean;
  signInModalReason: SignInModalReason;
  openSignInModal: (reason?: SignInModalReason) => void;
  closeSignInModal: () => void;
  signInGoogle: (options?: { includeYouTubeScope?: boolean; selectAccount?: boolean }) => Promise<boolean>;
  signOutAccount: () => Promise<void>;
  youtubeAccessToken: string | null;
  youtubeConnected: boolean;
  youtubeConfigured: boolean;
  youtubeStatusReason?: string;

  // Quick Online Search Handoff
  pendingSearchQuery: string | null;
  clearPendingSearchQuery: () => void;
  openOnlineSearch: (query: string) => void;

  // Catalog, Live Trending, Online & Local Tracks
  tracks: Track[];
  onlineTracks: Track[];
  trendingTracks: Track[];
  isLoadingTrending: boolean;
  refreshTrending: (genre?: string) => Promise<void>;
  registerOnlineTracks: (items: Track[]) => void;
  playOnlineTrack: (track: Track, options?: { openPlayer?: boolean; queue?: string[] }) => void;
  switchTrackForStudioFx: (track: Track, options?: { preserveTimestamp?: boolean }) => void;
  localTracks: Track[];
  cloudTracks: Track[];
  importLocalFiles: (files: FileList | File[]) => void;
  removeLocalTrack: (id: string) => void;
  addPersonalCloudTrack: (url: string, meta?: { title?: string; artist?: string; album?: string }) => { ok: boolean; error?: string };
  removePersonalCloudTrack: (id: string) => void;

  // Similar Music Recommendations
  recommendedTracks: Track[];
  upNextSimilarTrack: Track | null;
  isLoadingRecommendations: boolean;
  recommendationSeedTrack: Track | null;
  refreshRecommendations: (seed?: Track) => void;

  // Playback State
  currentTrack: Track | null;
  isPlaying: boolean;
  isBuffering: boolean;
  playbackOrigin: PlaybackOrigin;
  volume: number;
  isMuted: boolean;
  setVolume: (v: number) => void;
  toggleMute: () => void;
  shuffle: boolean;
  repeatMode: RepeatMode;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
  queueIds: string[];
  playTrack: (trackId: string, options?: { openPlayer?: boolean; queue?: string[]; trackObj?: Track }) => void;
  togglePlayPause: () => void;
  seekTo: (sec: number) => void;
  playNext: (options?: { autoEnded?: boolean }) => void;
  playPrevious: () => void;
  addToQueue: (trackId: string) => void;
  playNextInQueue: (trackId: string) => void;
  removeFromQueue: (trackId: string) => void;
  reorderQueueItem: (fromIdx: number, toIdx: number) => void;
  clearQueue: () => void;
  startRadioFromTrack: (trackId: string) => void;
  sleepTimerSec: number | null;
  sleepAtTrackEnd: boolean;
  setSleepTimer: (minutes: number | null, endOfTrack?: boolean) => void;
  registerMediaElement: (el: HTMLAudioElement | null) => void;
  registerOnlineAudioElement: (el: HTMLAudioElement | null) => void;
  pendingSeekRef: React.MutableRefObject<number | null>;
  syncExternalPlaybackTime: (sec: number) => void;
  setPlayingFromExternal: (playing: boolean) => void;
  updateTrackDuration: (trackId: string, durationSec: number) => void;
  sourceErrorBanner: string | null;
  dismissSourceError: () => void;
  activeLyricProvider: LyricProviderId;
  setActiveLyricProvider: (p: LyricProviderId) => void;
  saveCustomLyrics: (trackId: string, doc: LyricsDocument) => void;
  customLyrics: Record<string, LyricsDocument>;
  liveLyrics: Record<string, LyricsDocument | null>;
  isLoadingLyrics: boolean;
  searchLyricsForTrack: (trackId: string, customQuery?: string) => Promise<void>;

  // Library
  likedTrackIds: string[];
  likedTrackIdSet: Set<string>;
  toggleLikeTrack: (trackId: string) => void;
  followedArtists: string[];
  toggleFollowArtist: (artist: string) => void;
  pinnedIds: string[];
  togglePin: (id: string) => void;
  playlists: Playlist[];
  createPlaylist: (name: string, description?: string, initialTrackId?: string) => Playlist;
  renamePlaylist: (id: string, name: string, description?: string) => void;
  deletePlaylist: (id: string) => void;
  addTrackToPlaylist: (playlistId: string, trackId: string) => void;
  removeTrackFromPlaylist: (playlistId: string, trackId: string) => void;
  reorderPlaylistTrack: (playlistId: string, fromIdx: number, toIdx: number) => void;
  searchHistory: string[];
  addSearchHistory: (query: string) => void;
  clearSearchHistory: () => void;

  // Downloads & Real IndexedDB Offline Audio (Sign-in required!)
  downloads: DownloadEntry[];
  offlineDownloadMap: Map<string, DownloadEntry>;
  cachedTrackIdSet: Set<string>;
  offlineBlobUrls: Record<string, string>;
  offlineMetaMap: Record<string, OfflineAudioMeta>;
  activeOfflineBlobUrl: string | null;
  activePrimaryAudioUrl: string | null;
  queueDownload: (trackId: string, quality?: QualityTier) => void;
  pauseDownload: (trackId: string) => void;
  resumeDownload: (trackId: string) => void;
  retryDownload: (trackId: string) => void;
  removeDownload: (trackId: string) => void;
  clearStreamCache: () => void;
  downloadPlaylist: (playlistId: string) => void;
  downloadAllAvailable: (trackIds: string[]) => void;

  // Audio Effects & EQ
  audioEffects: AudioEffectsState;
  updateAudioEffects: (patch: Partial<AudioEffectsState>) => void;
  applyEqPreset: (presetId: string) => void;
  customPresets: EqualizerPreset[];
  allPresets: EqualizerPreset[];
  saveCustomPreset: (name: string) => void;
  deleteCustomPreset: (id: string) => void;

  // Comments
  comments: Record<string, TrackComment[]>;
  addComment: (trackId: string, text: string) => void;
  voteComment: (trackId: string, commentId: string, vote: 'like' | 'dislike') => void;

  // Insights & Preferences & Profiles
  listeningHistory: ListeningEvent[];
  preferences: AppPreferences;
  updatePreferences: (patch: Partial<AppPreferences>) => void;
  activeProfile: AccountProfile;
  profiles: AccountProfile[];
  completedMilestones: string[];
  toggleMilestone: (id: string) => void;
  exportBackupJson: () => string;
  importBackupJson: (raw: string) => { ok: boolean; error?: string };
  resetAllData: () => void;

  // Listen Together Rooms (BroadcastChannel cross-tab real-time sync)
  room: ListenRoomState | null;
  createRoom: () => void;
  joinRoom: (code: string) => void;
  leaveRoom: () => void;
  sendRoomChat: (text: string) => void;

  // Notifications
  toasts: ToastMessage[];
  pushToast: (msg: Omit<ToastMessage, 'id'>) => void;
  dismissToast: (id: string) => void;
}

const AppContext = createContext<AppContextValue | null>(null);
const PlaybackTimeContext = createContext<number>(0);

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

function loadSessionYouTubeToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.sessionStorage.getItem(YT_TOKEN_SESSION_KEY);
  } catch {
    return null;
  }
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [persisted, setPersisted] = useState<PersistedState>(() => loadInitialState());
  const [localTracks, setLocalTracks] = useState<Track[]>([]);
  const [trendingTracks, setTrendingTracks] = useState<Track[]>([]);
  const [isLoadingTrending, setIsLoadingTrending] = useState(false);

  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [nowPlayingOpen, setNowPlayingOpen] = useState(false);
  const [playerDrawerTab, setPlayerDrawerTab] = useState<'lyrics' | 'queue' | 'effects' | 'comments'>('lyrics');
  const [playlistPickerTrackId, setPlaylistPickerTrackId] = useState<string | null>(null);
  const [ambientMicOpen, setAmbientMicOpen] = useState(false);
  const [quoteModalData, setQuoteModalData] = useState<{ lines: string[]; track: Track } | null>(null);

  // Optional Google Auth + YouTube Music API status
  const [authUser, setAuthUser] = useState<AuthUserInfo | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [signInModalOpen, setSignInModalOpen] = useState(false);
  const [signInModalReason, setSignInModalReason] = useState<SignInModalReason>('account');
  const [youtubeAccessToken, setYoutubeAccessToken] = useState<string | null>(() => loadSessionYouTubeToken());
  const [youtubeStatus, setYoutubeStatus] = useState<YouTubeStatusResponse>({
    serverKeyConfigured: false,
    available: false,
  });

  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [currentTimeSec, setCurrentTimeSec] = useState<number>(persisted.currentTimeSec || 0);
  const [isMuted, setIsMuted] = useState(false);
  const [sleepTimerSec, setSleepTimerSec] = useState<number | null>(null);
  const [sleepAtTrackEnd, setSleepAtTrackEnd] = useState(false);
  const [sourceErrorBanner, setSourceErrorBanner] = useState<string | null>(null);
  const [activeLyricProvider, setActiveLyricProvider] = useState<LyricProviderId>('lrclib');
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [room, setRoom] = useState<ListenRoomState | null>(null);

  const [pendingSearchQuery, setPendingSearchQuery] = useState<string | null>(null);
  const [liveLyrics, setLiveLyrics] = useState<Record<string, LyricsDocument | null>>({});
  const [isLoadingLyrics, setIsLoadingLyrics] = useState(false);
  const [offlineBlobUrls, setOfflineBlobUrls] = useState<Record<string, string>>({});
  const [offlineMetaMap, setOfflineMetaMap] = useState<Record<string, OfflineAudioMeta>>({});
  const [remoteRecs, setRemoteRecs] = useState<Track[]>([]);
  const [isLoadingRecommendations, setIsLoadingRecommendations] = useState(false);

  const mediaElRef = useRef<HTMLAudioElement | null>(null);
  const onlineAudioRef = useRef<HTMLAudioElement | null>(null);
  const pendingSeekRef = useRef<number | null>(null);
  const pendingPrimarySeekRef = useRef<number | null>(null);
  const skippedSegmentIdsRef = useRef<Set<string>>(new Set());
  const lastLogRef = useRef<{ trackId: string; accumulatedSec: number }>({ trackId: '', accumulatedSec: 0 });
  const channelRef = useRef<BroadcastChannel | null>(null);
  const ignoreRemoteRef = useRef(false);
  const lyricsFetchedRef = useRef<Set<string>>(new Set());
  const recSeedFetchedRef = useRef<string>('');
  const trendingBootedRef = useRef(false);
  const persistedRef = useRef<PersistedState>(persisted);
  const currentTimeRef = useRef<number>(currentTimeSec);
  const downloadAbortMapRef = useRef<Map<string, AbortController>>(new Map());
  const recentlyPlayedIdsRef = useRef<string[]>([]);
  const recentlyPlayedTitlesRef = useRef<string[]>([]);
  const explicitQueueIdsRef = useRef<string[]>([]);
  const prewarmedTrackIdRef = useRef<string>('');
  const playNextRef = useRef<(options?: { autoEnded?: boolean }) => void>(() => {});
  const sleepAtTrackEndRef = useRef(sleepAtTrackEnd);
  const currentTrackRef = useRef<Track | null>(null);
  const [recentHistoryTick, setRecentHistoryTick] = useState(0);

  persistedRef.current = persisted;
  currentTimeRef.current = currentTimeSec;
  sleepAtTrackEndRef.current = sleepAtTrackEnd;

  const pushToast = useCallback((msg: Omit<ToastMessage, 'id'>) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-2), { ...msg, id }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, msg.actionLabel ? 5500 : 3200);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const openSignInModal = useCallback((reason: SignInModalReason = 'account') => {
    setSignInModalReason(reason);
    setSignInModalOpen(true);
  }, []);

  const closeSignInModal = useCallback(() => {
    setSignInModalOpen(false);
  }, []);

  // Subscribe to Firebase Google Auth
  useEffect(() => {
    const unsubscribe = subscribeToAuth((user) => {
      setAuthUser(user);
      setAuthReady(true);
      if (!user) {
        setYoutubeAccessToken(null);
        try {
          window.sessionStorage.removeItem(YT_TOKEN_SESSION_KEY);
        } catch {
          // ignore
        }
      }
    });
    return () => unsubscribe();
  }, []);

  // Check official YouTube Data API v3 availability from server
  useEffect(() => {
    let cancelled = false;
    const headers: HeadersInit = {};
    if (youtubeAccessToken) {
      headers['X-YouTube-Token'] = youtubeAccessToken;
    }
    fetch('/api/youtube-status', { headers })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: YouTubeStatusResponse | null) => {
        if (!cancelled && data) {
          setYoutubeStatus(data);
        }
      })
      .catch(() => {
        // Offline — keep previous status
      });
    return () => {
      cancelled = true;
    };
  }, [youtubeAccessToken]);

  const signInGoogle = useCallback(
    async (options?: { includeYouTubeScope?: boolean; selectAccount?: boolean }) => {
      const result = await signInWithGoogle(options);
      setAuthUser(result.user);
      if (result.youtubeAccessToken) {
        setYoutubeAccessToken(result.youtubeAccessToken);
        try {
          window.sessionStorage.setItem(YT_TOKEN_SESSION_KEY, result.youtubeAccessToken);
        } catch {
          // ignore
        }
        pushToast({
          text: `Signed in as ${result.user.displayName} (YouTube Music connected)`,
          tone: 'success',
        });
      } else {
        pushToast({
          text: `Signed in as ${result.user.displayName}. Offline downloads unlocked!`,
          tone: 'success',
        });
      }
      return true;
    },
    [pushToast]
  );

  const signOutAccount = useCallback(async () => {
    await signOutUser();
    setAuthUser(null);
    setYoutubeAccessToken(null);
    try {
      window.sessionStorage.removeItem(YT_TOKEN_SESSION_KEY);
    } catch {
      // ignore
    }
    pushToast({ text: 'Signed out. Offline downloads are now locked until you sign in again.' });
  }, [pushToast]);

  const youtubeConnected = Boolean(youtubeAccessToken) || youtubeStatus.serverKeyConfigured;
  const youtubeConfigured = youtubeStatus.available || Boolean(youtubeAccessToken);

  // Hydrate real offline audio blobs from IndexedDB on boot
  useEffect(() => {
    let cancelled = false;
    listOfflineAudioEntries().then((entries) => {
      if (cancelled || entries.length === 0) return;
      const urls: Record<string, string> = {};
      const meta: Record<string, OfflineAudioMeta> = {};
      for (const e of entries) {
        if (isDemoTrackId(e.meta.trackId)) {
          void deleteOfflineAudioBlob(e.meta.trackId);
          continue;
        }
        urls[e.meta.trackId] = e.url;
        meta[e.meta.trackId] = e.meta;
      }
      setOfflineBlobUrls(urls);
      setOfflineMetaMap(meta);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const onlineTracks = useMemo(() => persisted.onlineTracks ?? [], [persisted.onlineTracks]);
  const cloudTracks = useMemo(() => persisted.cloudTracks ?? [], [persisted.cloudTracks]);

  const tracks = useMemo(() => {
    const map = new Map<string, Track>();
    for (const t of localTracks) map.set(t.id, t);
    for (const t of cloudTracks) if (!map.has(t.id)) map.set(t.id, t);
    for (const t of trendingTracks) if (!map.has(t.id)) map.set(t.id, t);
    for (const t of onlineTracks) if (!map.has(t.id)) map.set(t.id, t);
    return Array.from(map.values());
  }, [localTracks, cloudTracks, trendingTracks, onlineTracks]);

  const currentTrack = useMemo<Track | null>(() => {
    if (tracks.length === 0) return null;
    if (persisted.currentTrackId) {
      const match = tracks.find((t) => t.id === persisted.currentTrackId);
      if (match) return match;
    }
    return tracks[0] ?? null;
  }, [tracks, persisted.currentTrackId]);
  currentTrackRef.current = currentTrack;

  const activeProfile = useMemo<AccountProfile>(() => {
    if (authUser) {
      return {
        id: authUser.uid,
        name: authUser.displayName,
        handle: authUser.email || '@google-account',
        mode: 'personal',
        accent: '#3b82f6',
      };
    }
    return ACCOUNT_PROFILES[0];
  }, [authUser]);

  const allPresets = useMemo(
    () => [...DEFAULT_EQ_PRESETS, ...persisted.customPresets],
    [persisted.customPresets]
  );

  const likedTrackIdSet = useMemo(() => new Set(persisted.likedTrackIds), [persisted.likedTrackIds]);
  const { offlineDownloadMap, cachedTrackIdSet } = useMemo(() => {
    const offMap = new Map<string, DownloadEntry>();
    const cacheSet = new Set<string>();
    for (const d of persisted.downloads) {
      if (d.storageType === 'offline') offMap.set(d.trackId, d);
      else if (d.storageType === 'cache' && d.status === 'completed') cacheSet.add(d.trackId);
    }
    return { offlineDownloadMap: offMap, cachedTrackIdSet: cacheSet };
  }, [persisted.downloads]);

  const currentHasOfflineBlob = currentTrack ? Boolean(offlineBlobUrls[currentTrack.id]) : false;
  const isNetworkOffline =
    persisted.preferences.offlineSimulated ||
    (typeof navigator !== 'undefined' && navigator.onLine === false);

  const activeOfflineBlobUrl = currentTrack ? offlineBlobUrls[currentTrack.id] ?? null : null;

  // Same-origin playable audio URL routed cleanly through the Web Audio 10-band EQ:
  // 1. Saved IndexedDB offline blob (full song, zero internet!)
  // 2. Imported local file blob
  // 3. Same-origin Audius full-length MP3 stream proxy (/api/audio-stream/:id)
  const activePrimaryAudioUrl = useMemo(() => {
    if (!currentTrack) return null;
    if (isYouTubeEngineTrack(currentTrack)) return null; // Driven by official YouTube IFrame Player
    if (activeOfflineBlobUrl) return activeOfflineBlobUrl;
    if (currentTrack.localFileUrl) return currentTrack.localFileUrl;
    if (currentTrack.streamUrl && !isNetworkOffline) return currentTrack.streamUrl;
    return null;
  }, [currentTrack, activeOfflineBlobUrl, isNetworkOffline]);

  const sourceResolution = useMemo(() => {
    if (!currentTrack) {
      return { origin: 'stream' as PlaybackOrigin, available: false, reason: 'No track selected' };
    }
    if (isYouTubeEngineTrack(currentTrack)) {
      return isNetworkOffline
        ? { origin: 'stream' as PlaybackOrigin, available: false, reason: 'YouTube Music requires internet' }
        : { origin: 'stream' as PlaybackOrigin, available: true };
    }
    return resolvePlaybackSource(
      currentTrack,
      persisted.downloads,
      isNetworkOffline,
      currentHasOfflineBlob
    );
  }, [currentTrack, persisted.downloads, isNetworkOffline, currentHasOfflineBlob]);

  const registerOnlineTracks = useCallback((items: Track[]) => {
    if (items.length === 0) return;
    setPersisted((prev) => {
      const existing = prev.onlineTracks ?? [];
      const map = new Map<string, Track>();
      for (const item of items) {
        if (!isDemoTrackId(item.id)) map.set(item.id, item);
      }
      for (const item of existing) {
        if (!map.has(item.id) && !isDemoTrackId(item.id)) map.set(item.id, item);
      }
      return { ...prev, onlineTracks: Array.from(map.values()).slice(0, 140) };
    });
  }, []);

  // Load real live full-length trending music (Audius + YouTube Music when configured)
  const refreshTrending = useCallback(
    async (genre?: string) => {
      if (isNetworkOffline) return;
      setIsLoadingTrending(true);
      try {
        const params = new URLSearchParams({ limit: '18' });
        if (genre && genre !== 'All') params.set('genre', genre);
        const headers: HeadersInit = {};
        if (youtubeAccessToken) headers['X-YouTube-Token'] = youtubeAccessToken;
        const res = await fetch(`/api/trending?${params.toString()}`, { headers });
        if (!res.ok) return;
        const data = (await res.json()) as { results?: OnlineSearchItem[] };
        const mapped = (data.results ?? []).map(mapOnlineItemToTrack);
        if (mapped.length > 0) {
          setTrendingTracks(mapped);
          registerOnlineTracks(mapped);
          setPersisted((prev) => {
            const hasValidCurrent =
              prev.currentTrackId &&
              !isDemoTrackId(prev.currentTrackId) &&
              ((prev.onlineTracks ?? []).some((t) => t.id === prev.currentTrackId) ||
                mapped.some((t) => t.id === prev.currentTrackId));
            return {
              ...prev,
              currentTrackId: hasValidCurrent ? prev.currentTrackId : mapped[0].id,
              queueIds:
                prev.queueIds.length > 0
                  ? prev.queueIds
                  : mapped.slice(0, 12).map((t) => t.id),
            };
          });
        }
      } catch {
        // Silently keep cached/offline songs when offline
      } finally {
        setIsLoadingTrending(false);
      }
    },
    [isNetworkOffline, youtubeAccessToken, registerOnlineTracks]
  );

  // Boot live trending music once when online
  useEffect(() => {
    if (isNetworkOffline) return;
    if (!trendingBootedRef.current || youtubeAccessToken) {
      trendingBootedRef.current = true;
      void refreshTrending();
    }
  }, [isNetworkOffline, youtubeAccessToken, refreshTrending]);

  // Combined similar-music recommendations (local similarity ranker + live recs)
  const recommendationSeedTrack = useMemo(() => {
    if (currentTrack && currentTrack.kind !== 'podcast') return currentTrack;
    const liked = persisted.likedTrackIds
      .map((id) => tracks.find((t) => t.id === id))
      .find((t) => Boolean(t));
    return liked ?? trendingTracks[0] ?? tracks[0] ?? null;
  }, [currentTrack, persisted.likedTrackIds, trendingTracks, tracks]);

  const recommendedTracks = useMemo(() => {
    if (!recommendationSeedTrack) return [];
    const poolMap = new Map<string, Track>();
    for (const t of remoteRecs) poolMap.set(t.id, t);
    for (const t of trendingTracks) if (!poolMap.has(t.id)) poolMap.set(t.id, t);
    for (const t of onlineTracks) if (!poolMap.has(t.id)) poolMap.set(t.id, t);
    for (const t of localTracks) if (!poolMap.has(t.id)) poolMap.set(t.id, t);
    return rankSimilarTracks(recommendationSeedTrack, Array.from(poolMap.values()), 12);
  }, [recommendationSeedTrack, remoteRecs, trendingTracks, onlineTracks, localTracks]);

  const upNextSimilarTrack = useMemo<Track | null>(() => {
    if (!currentTrack) return null;
    const poolMap = new Map<string, Track>();
    for (const t of remoteRecs) poolMap.set(t.id, t);
    for (const t of trendingTracks) if (!poolMap.has(t.id)) poolMap.set(t.id, t);
    for (const t of onlineTracks) if (!poolMap.has(t.id)) poolMap.set(t.id, t);
    for (const t of localTracks) if (!poolMap.has(t.id)) poolMap.set(t.id, t);
    const availableIds = isNetworkOffline
      ? new Set([
          ...Object.keys(offlineBlobUrls),
          ...localTracks.map((t) => t.id),
        ])
      : undefined;
    return pickNextSimilarTrack(
      currentTrack,
      Array.from(poolMap.values()),
      recentlyPlayedIdsRef.current,
      recentlyPlayedTitlesRef.current,
      {
        preferDifferentArtist: true,
        offlineOnly: isNetworkOffline,
        availableIds,
      }
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentTrack, remoteRecs, trendingTracks, onlineTracks, localTracks, isNetworkOffline, offlineBlobUrls, recentHistoryTick]);

  const flushPersist = useCallback(() => {
    try {
      const toSave: PersistedState = {
        ...persistedRef.current,
        currentTimeSec: Math.floor(currentTimeRef.current),
      };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(toSave));
    } catch {
      // Storage quota full — silently ignore
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(flushPersist, 350);
    return () => window.clearTimeout(timer);
  }, [persisted, flushPersist]);

  useEffect(() => {
    const onUnload = () => flushPersist();
    window.addEventListener('beforeunload', onUnload);
    return () => window.removeEventListener('beforeunload', onUnload);
  }, [flushPersist]);

  useEffect(() => {
    if (!isPlaying) {
      flushPersist();
      return;
    }
    const timer = window.setInterval(flushPersist, 10000);
    return () => window.clearInterval(timer);
  }, [isPlaying, flushPersist]);

  // Apply theme + dynamic accent color
  useEffect(() => {
    const root = document.documentElement;
    const applyTheme = () => {
      const pref = persisted.preferences.theme;
      const prefersDark =
        typeof window !== 'undefined' &&
        window.matchMedia('(prefers-color-scheme: dark)').matches;

      root.classList.remove('dark', 'oled');
      if (pref === 'oled') {
        root.classList.add('dark', 'oled');
      } else if (pref === 'dark') {
        root.classList.add('dark');
      } else if (pref === 'system' && prefersDark) {
        root.classList.add('dark', 'oled');
      }
    };

    applyTheme();
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = () => {
      if (persisted.preferences.theme === 'system') applyTheme();
    };
    mq.addEventListener?.('change', handler);
    return () => mq.removeEventListener?.('change', handler);
  }, [persisted.preferences.theme]);

  useEffect(() => {
    const root = document.documentElement;
    const hex = currentTrack?.accentHex || '#3b82f6';
    const rgb = currentTrack?.accentRgb || '59, 130, 246';
    root.style.setProperty('--accent', hex);
    root.style.setProperty('--accent-rgb', rgb);
    root.style.setProperty('--accent-soft', `rgba(${rgb}, 0.14)`);
  }, [currentTrack?.accentHex, currentTrack?.accentRgb]);

  // Sync audio DSP effects, playback rate & preservePitch (for authentic Slowed+Reverb / Nightcore!)
  useEffect(() => {
    audioEngine.applyEffects(persisted.audioEffects);
    const rate = persisted.audioEffects.playbackRate;
    const keepPitch = persisted.audioEffects.preservePitch !== false;
    const applyToEl = (el: HTMLAudioElement | null) => {
      if (!el) return;
      el.playbackRate = rate;
      const pitched = el as HTMLAudioElement & {
        preservesPitch?: boolean;
        webkitPreservesPitch?: boolean;
        mozPreservesPitch?: boolean;
      };
      if ('preservesPitch' in pitched) pitched.preservesPitch = keepPitch;
      if ('webkitPreservesPitch' in pitched) pitched.webkitPreservesPitch = keepPitch;
      if ('mozPreservesPitch' in pitched) pitched.mozPreservesPitch = keepPitch;
    };
    applyToEl(onlineAudioRef.current);
    applyToEl(mediaElRef.current);
  }, [persisted.audioEffects]);

  useEffect(() => {
    audioEngine.setVolume(persisted.volume, isMuted);
    if (onlineAudioRef.current) {
      onlineAudioRef.current.volume = isMuted ? 0 : Math.max(0, Math.min(1, persisted.volume));
      onlineAudioRef.current.muted = isMuted;
    }
  }, [persisted.volume, isMuted, currentTrack?.id]);

  // Fetch live similar-music recommendations based on seed track
  const refreshRecommendations = useCallback(
    async (explicitSeed?: Track) => {
      const seed = explicitSeed ?? recommendationSeedTrack;
      if (!seed || isNetworkOffline) return;
      const seedKey = `${seed.id}::${seed.genre}::${seed.artist}`;
      if (!explicitSeed && recSeedFetchedRef.current === seedKey) return;
      recSeedFetchedRef.current = seedKey;

      setIsLoadingRecommendations(true);
      try {
        const params = new URLSearchParams({
          title: seed.title,
          artist: seed.artist,
          genre: seed.genre,
          mood: seed.mood,
          excludeId: seed.id,
          limit: '10',
        });
        const headers: HeadersInit = {};
        if (youtubeAccessToken) headers['X-YouTube-Token'] = youtubeAccessToken;
        const res = await fetch(`/api/recommendations?${params.toString()}`, { headers });
        if (!res.ok) return;
        const data = (await res.json()) as OnlineRecommendationsResponse;
        const mapped = (data.results ?? []).map(mapOnlineItemToTrack);
        if (mapped.length > 0) {
          setRemoteRecs(mapped);
          registerOnlineTracks(mapped);
        }
      } catch {
        // Offline or network hiccup — local rankSimilarTracks still works cleanly
      } finally {
        setIsLoadingRecommendations(false);
      }
    },
    [recommendationSeedTrack, isNetworkOffline, youtubeAccessToken, registerOnlineTracks]
  );

  useEffect(() => {
    void refreshRecommendations();
  }, [recommendationSeedTrack?.id, isNetworkOffline, refreshRecommendations]);

  // Pre-warm the next similar track's audio stream URL on the server while playing so transitions are instant
  useEffect(() => {
    if (!isPlaying || isNetworkOffline || !upNextSimilarTrack) return;
    if (prewarmedTrackIdRef.current === upNextSimilarTrack.id) return;
    if (offlineBlobUrls[upNextSimilarTrack.id] || upNextSimilarTrack.localFileUrl) return;
    const streamUrl = upNextSimilarTrack.streamUrl;
    if (!streamUrl || isYouTubeEngineTrack(upNextSimilarTrack)) return;

    prewarmedTrackIdRef.current = upNextSimilarTrack.id;
    const timer = window.setTimeout(() => {
      const ctrl = new AbortController();
      fetch(streamUrl, {
        headers: { Range: 'bytes=0-32767' },
        signal: ctrl.signal,
      })
        .then((res) => res.body?.cancel().catch(() => {}))
        .catch(() => {});
      window.setTimeout(() => ctrl.abort(), 6000);
    }, 1800);
    return () => window.clearTimeout(timer);
  }, [isPlaying, isNetworkOffline, upNextSimilarTrack, offlineBlobUrls]);

  const clearPendingSearchQuery = useCallback(() => setPendingSearchQuery(null), []);

  const openOnlineSearch = useCallback((query: string) => {
    const clean = query.trim();
    if (clean) setPendingSearchQuery(clean);
    setActiveTab('search');
  }, []);

  const registerMediaElement = useCallback((el: HTMLAudioElement | null) => {
    mediaElRef.current = el;
  }, []);

  const registerOnlineAudioElement = useCallback((el: HTMLAudioElement | null) => {
    onlineAudioRef.current = el;
  }, []);

  const syncExternalPlaybackTime = useCallback((sec: number) => {
    if (!Number.isFinite(sec) || sec < 0) return;
    setCurrentTimeSec((prev) => (Math.abs(sec - prev) >= 0.25 ? sec : prev));
  }, []);

  const setPlayingFromExternal = useCallback((playing: boolean) => {
    setIsPlaying(playing);
  }, []);

  const updateTrackDuration = useCallback((trackId: string, durationSec: number) => {
    if (!Number.isFinite(durationSec) || durationSec <= 0) return;
    const rounded = Math.round(durationSec);
    setPersisted((prev) => {
      const list = prev.onlineTracks ?? [];
      const idx = list.findIndex((t) => t.id === trackId);
      if (idx === -1 || Math.abs(list[idx].durationSec - rounded) <= 1) return prev;
      const next = list.slice();
      next[idx] = { ...next[idx], durationSec: rounded };
      return { ...prev, onlineTracks: next };
    });
  }, []);

  const fetchLyricsForTrackInternal = useCallback(
    async (track: Track, customQuery?: string) => {
      setIsLoadingLyrics(true);
      try {
        const params = new URLSearchParams({
          title: track.title,
          artist: track.artist,
          duration: String(Math.round(track.durationSec || 0)),
        });
        if (customQuery && customQuery.trim()) {
          params.set('q', customQuery.trim());
        }
        const res = await fetch(`/api/lyrics?${params.toString()}`);
        const data = (res.ok ? await res.json() : null) as {
          found?: boolean;
          syncedLyrics?: string | null;
          plainLyrics?: string | null;
          matchedTitle?: string | null;
          matchedArtist?: string | null;
        } | null;

        if (data?.found && data.syncedLyrics) {
          const lines = parseLrc(data.syncedLyrics);
          setLiveLyrics((prev) => ({
            ...prev,
            [track.id]: {
              trackId: track.id,
              provider: 'lrclib',
              synced: true,
              language: 'auto',
              lines,
              matchedTitle: data.matchedTitle ?? undefined,
              matchedArtist: data.matchedArtist ?? undefined,
            },
          }));
        } else if (data?.found && data.plainLyrics) {
          const lines = data.plainLyrics
            .split(/\r?\n/)
            .map((text) => text.trim())
            .filter(Boolean)
            .map((text, idx) => ({ timeMs: idx * 4500, text }));
          setLiveLyrics((prev) => ({
            ...prev,
            [track.id]: {
              trackId: track.id,
              provider: 'lrclib',
              synced: false,
              language: 'auto',
              lines,
              matchedTitle: data.matchedTitle ?? undefined,
              matchedArtist: data.matchedArtist ?? undefined,
            },
          }));
        } else {
          setLiveLyrics((prev) => ({ ...prev, [track.id]: null }));
          if (customQuery) {
            pushToast({ text: `No lyrics matched "${customQuery.trim()}"`, tone: 'warning' });
          }
        }
      } catch {
        setLiveLyrics((prev) => ({ ...prev, [track.id]: null }));
      } finally {
        setIsLoadingLyrics(false);
      }
    },
    [pushToast]
  );

  const searchLyricsForTrack = useCallback(
    async (trackId: string, customQuery?: string) => {
      const target = tracks.find((t) => t.id === trackId);
      if (!target) return;
      lyricsFetchedRef.current.add(trackId);
      setActiveLyricProvider('lrclib');
      await fetchLyricsForTrackInternal(target, customQuery);
    },
    [tracks, fetchLyricsForTrackInternal]
  );

  // Auto-fetch live synchronized lyrics from LRCLIB across streamed, local ID3, and personal cloud tracks
  useEffect(() => {
    if (!currentTrack || currentTrack.kind === 'podcast' || isNetworkOffline) return;
    if (!currentTrack.title.trim()) return;
    if (lyricsFetchedRef.current.has(currentTrack.id)) return;
    lyricsFetchedRef.current.add(currentTrack.id);
    void fetchLyricsForTrackInternal(currentTrack);
  }, [currentTrack, isNetworkOffline, fetchLyricsForTrackInternal]);

  const broadcastRoomEvent = useCallback(
    (payload: Record<string, unknown>) => {
      if (!room?.active || !channelRef.current || ignoreRemoteRef.current) return;
      channelRef.current.postMessage({
        code: room.code,
        sender: activeProfile.name,
        ...payload,
      });
    },
    [room, activeProfile.name]
  );

  // Sync playback engine cleanly across:
  // 1. Official YouTube IFrame Player (full-length online streaming)
  // 2. Primary Web Audio EQ <audio> element (Offline IndexedDB Blob, Local file, or same-origin Audius full-length stream)
  // 3. Explicit 30s iTunes preview <audio> element (only when user plays from 30s Previews / Podcasts)
  useEffect(() => {
    if (!currentTrack) {
      audioEngine.stopSynth();
      if (mediaElRef.current) mediaElRef.current.pause();
      if (onlineAudioRef.current) onlineAudioRef.current.pause();
      return;
    }

    if (isYouTubeEngineTrack(currentTrack)) {
      audioEngine.stopSynth();
      if (mediaElRef.current) mediaElRef.current.pause();
      if (onlineAudioRef.current) onlineAudioRef.current.pause();
      setIsBuffering(false);
      return;
    }

    if (activePrimaryAudioUrl) {
      audioEngine.stopSynth();
      if (onlineAudioRef.current) onlineAudioRef.current.pause();
      const el = mediaElRef.current;
      if (el) {
        el.playbackRate = persisted.audioEffects.playbackRate;
        if (isPlaying && sourceResolution.available) {
          audioEngine.connectMediaElement(el);
          setIsBuffering(el.readyState < 2 && !activeOfflineBlobUrl && !currentTrack.localFileUrl);
          el.play()
            .then(() => setIsBuffering(false))
            .catch(() => setIsBuffering(false));
        } else {
          el.pause();
          setIsBuffering(false);
        }
      }
      return;
    }

    if (currentTrack.audioPreviewUrl && !isNetworkOffline) {
      audioEngine.stopSynth();
      if (mediaElRef.current) mediaElRef.current.pause();
      const el = onlineAudioRef.current;
      if (el) {
        el.playbackRate = persisted.audioEffects.playbackRate;
        if (isPlaying && sourceResolution.available) {
          el.play().catch(() => {});
        } else {
          el.pause();
        }
      }
      return;
    }

    if (onlineAudioRef.current) onlineAudioRef.current.pause();
    if (mediaElRef.current) mediaElRef.current.pause();
    audioEngine.stopSynth();
  }, [
    isPlaying,
    currentTrack,
    activePrimaryAudioUrl,
    activeOfflineBlobUrl,
    isNetworkOffline,
    persisted.audioEffects.playbackRate,
    sourceResolution.available,
  ]);

  useEffect(() => {
    return () => audioEngine.destroy();
  }, []);

  const cacheCurrentTrack = useCallback((track: Track) => {
    if (track.localFileUrl || isYouTubeEngineTrack(track)) return;
    setPersisted((prev) => {
      const existing = prev.downloads.find((d) => d.trackId === track.id && d.status === 'completed');
      if (existing) return prev;
      const entry: DownloadEntry = {
        trackId: track.id,
        status: 'completed',
        progress: 100,
        quality: prev.preferences.audioQuality,
        includeVideo: false,
        sizeBytes: estimateMediaSizeBytes(track.durationSec, prev.preferences.audioQuality, false),
        downloadedAt: Date.now(),
        storageType: 'cache',
      };
      const merged = [...prev.downloads, entry];
      const { evictedTrackIds } = planCacheEviction(merged, prev.preferences.cacheLimitMb);
      const evictedSet = new Set(evictedTrackIds);
      return {
        ...prev,
        downloads: merged.filter((d) => !(d.storageType === 'cache' && evictedSet.has(d.trackId))),
      };
    });
  }, []);

  const recordListening = useCallback((track: Track, sec: number) => {
    if (sec < 8) return;
    const ev: ListeningEvent = {
      id: `ev-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      trackId: track.id,
      artist: track.artist,
      genre: track.genre,
      durationListenedSec: Math.round(sec),
      timestamp: Date.now(),
    };
    setPersisted((prev) => ({
      ...prev,
      listeningHistory: [ev, ...prev.listeningHistory].slice(0, 400),
    }));
  }, []);

  const playTrack = useCallback(
    (trackId: string, options?: { openPlayer?: boolean; queue?: string[]; trackObj?: Track }) => {
      const target = options?.trackObj ?? tracks.find((t) => t.id === trackId);
      if (!target) return;

      if (lastLogRef.current.trackId && lastLogRef.current.accumulatedSec >= 8) {
        const prevTrack = tracks.find((t) => t.id === lastLogRef.current.trackId);
        if (prevTrack) recordListening(prevTrack, lastLogRef.current.accumulatedSec);
      }
      lastLogRef.current = { trackId, accumulatedSec: 0 };
      skippedSegmentIdsRef.current.clear();

      if (isYouTubeEngineTrack(target)) {
        if (isNetworkOffline) {
          setSourceErrorBanner(
            `"${target.title}" streams from YouTube Music and requires an internet connection.`
          );
          pushToast({
            text: `Offline: YouTube Music requires internet.`,
            tone: 'warning',
          });
          setIsPlaying(false);
          return;
        }
      } else {
        const hasBlob = Boolean(offlineBlobUrls[target.id]);
        const res = resolvePlaybackSource(target, persisted.downloads, isNetworkOffline, hasBlob);
        if (!res.available) {
          setSourceErrorBanner(
            `"${target.title}" is not saved on this device yet. Sign in to download it while online, or import an audio file in Library.`
          );
          pushToast({
            text: `Offline: "${target.title}" is not downloaded yet.`,
            tone: 'warning',
          });
          setPersisted((prev) => ({ ...prev, currentTrackId: target.id }));
          setCurrentTimeSec(0);
          setIsPlaying(false);
          return;
        }
      }

      setSourceErrorBanner(null);

      // Record in rolling history so Auto-Radio never repeats the same track or title
      recentlyPlayedIdsRef.current = [
        trackId,
        ...recentlyPlayedIdsRef.current.filter((id) => id !== trackId),
      ].slice(0, 24);
      recentlyPlayedTitlesRef.current = [
        target.title,
        ...recentlyPlayedTitlesRef.current.filter((t) => t !== target.title),
      ].slice(0, 24);
      setRecentHistoryTick((n) => n + 1);

      // Connect persistent <audio> to Web Audio DSP rack right on user playback gesture
      if (!isYouTubeEngineTrack(target) && mediaElRef.current) {
        audioEngine.connectMediaElement(mediaElRef.current);
      }

      if (persisted.audioEffects.crossfadeSec > 0 && !target.audioPreviewUrl && !isYouTubeEngineTrack(target)) {
        audioEngine.triggerCrossfadeEnvelope(persisted.audioEffects.crossfadeSec);
      }

      setPersisted((prev) => {
        const existingOnline = prev.onlineTracks ?? [];
        const nextOnline = options?.trackObj
          ? [options.trackObj, ...existingOnline.filter((x) => x.id !== options.trackObj!.id)].slice(0, 140)
          : existingOnline;
        const nextQueue = options?.queue
          ? options.queue
          : prev.queueIds.includes(trackId)
            ? prev.queueIds
            : [trackId, ...prev.queueIds];
        return {
          ...prev,
          currentTrackId: trackId,
          queueIds: nextQueue,
          onlineTracks: nextOnline,
        };
      });
      setCurrentTimeSec(0);
      pendingSeekRef.current = 0;
      setIsPlaying(true);
      if (options?.openPlayer) setNowPlayingOpen(true);

      const availableProviders = persisted.preferences.lyricProviderOrder.filter((pid) =>
        pid === 'local' ? Boolean(persisted.customLyrics[trackId]) : Boolean(target.lyricsSources?.[pid])
      );
      setActiveLyricProvider(availableProviders[0] ?? 'lrclib');

      broadcastRoomEvent({ type: 'track', trackId, timeSec: 0, isPlaying: true });
    },
    [
      tracks,
      persisted.downloads,
      persisted.preferences,
      persisted.audioEffects.crossfadeSec,
      persisted.customLyrics,
      offlineBlobUrls,
      isNetworkOffline,
      recordListening,
      pushToast,
      broadcastRoomEvent,
    ]
  );

  const playOnlineTrack = useCallback(
    (track: Track, options?: { openPlayer?: boolean; queue?: string[] }) => {
      registerOnlineTracks([track]);
      playTrack(track.id, { ...options, trackObj: track });
    },
    [registerOnlineTracks, playTrack]
  );

  const switchTrackForStudioFx = useCallback(
    (mp3Track: Track, options?: { preserveTimestamp?: boolean }) => {
      const preserve = options?.preserveTimestamp !== false;
      const resumeAt = preserve
        ? Math.max(0, Math.min(Math.max(10, (mp3Track.durationSec || 600) - 4), currentTimeRef.current))
        : 0;
      pendingPrimarySeekRef.current = resumeAt > 1.5 ? resumeAt : null;
      registerOnlineTracks([mp3Track]);
      setPersisted((prev) => ({
        ...prev,
        audioEffects: prev.audioEffects.enabled ? prev.audioEffects : { ...prev.audioEffects, enabled: true },
      }));
      playTrack(mp3Track.id, { openPlayer: false, trackObj: mp3Track });
      pushToast({
        text: `Studio DSP active on "${mp3Track.title}" — live EQ, 8D & Reverb enabled.`,
        tone: 'success',
      });
    },
    [registerOnlineTracks, playTrack, pushToast]
  );

  const playNext = useCallback(
    (options?: { autoEnded?: boolean }) => {
      if (!currentTrack) return;

      // Respect Repeat One when a song ends naturally
      if (options?.autoEnded && persisted.repeatMode === 'one') {
        setCurrentTimeSec(0);
        pendingSeekRef.current = 0;
        if (mediaElRef.current) {
          mediaElRef.current.currentTime = 0;
          mediaElRef.current.play().catch(() => {});
        } else if (onlineAudioRef.current) {
          onlineAudioRef.current.currentTime = 0;
          onlineAudioRef.current.play().catch(() => {});
        }
        return;
      }

      // 1. Honor songs the user explicitly added with "Add to queue" / "Play next"
      while (explicitQueueIdsRef.current.length > 0) {
        const explicitId = explicitQueueIdsRef.current.shift()!;
        if (explicitId !== currentTrack.id && tracks.some((t) => t.id === explicitId)) {
          playTrack(explicitId);
          return;
        }
      }

      // 2. Smart Auto-Similar Radio (DEFAULT ON): always play a DIFFERENT, genuinely similar song!
      if (persisted.preferences.autoContinueRadio) {
        const availableIds = isNetworkOffline
          ? new Set([...Object.keys(offlineBlobUrls), ...localTracks.map((t) => t.id)])
          : undefined;
        const similarPick =
          upNextSimilarTrack && upNextSimilarTrack.id !== currentTrack.id
            ? upNextSimilarTrack
            : pickNextSimilarTrack(
                currentTrack,
                [...remoteRecs, ...tracks],
                recentlyPlayedIdsRef.current,
                recentlyPlayedTitlesRef.current,
                {
                  preferDifferentArtist: true,
                  offlineOnly: isNetworkOffline,
                  availableIds,
                }
              );
        if (similarPick) {
          playTrack(similarPick.id, { trackObj: similarPick });
          pushToast({
            text: `Up next · Similar to "${currentTrack.title}": ${similarPick.title}`,
          });
          return;
        }
      }

      // 3. Fallback to queue order when Auto-radio is turned off
      const nextId = getNextTrackId(
        persisted.queueIds,
        currentTrack.id,
        persisted.repeatMode,
        persisted.shuffle
      );
      if (nextId) {
        playTrack(nextId);
      } else {
        setIsPlaying(false);
      }
    },
    [
      persisted.queueIds,
      persisted.repeatMode,
      persisted.shuffle,
      persisted.preferences.autoContinueRadio,
      tracks,
      remoteRecs,
      localTracks,
      offlineBlobUrls,
      isNetworkOffline,
      upNextSimilarTrack,
      currentTrack,
      playTrack,
      pushToast,
    ]
  );
  playNextRef.current = playNext;

  const playPrevious = useCallback(() => {
    if (!currentTrack) return;
    const action = getPreviousAction(
      persisted.queueIds,
      currentTrack.id,
      currentTimeRef.current,
      persisted.repeatMode
    );
    if (action.type === 'restart') {
      setCurrentTimeSec(0);
      pendingSeekRef.current = 0;
      if (mediaElRef.current) mediaElRef.current.currentTime = 0;
      if (onlineAudioRef.current) onlineAudioRef.current.currentTime = 0;
    } else if (action.type === 'track') {
      playTrack(action.trackId);
    }
  }, [persisted.queueIds, persisted.repeatMode, currentTrack, playTrack]);

  const seekTo = useCallback(
    (sec: number) => {
      if (!currentTrack) return;
      const clamped = Math.max(0, Math.min(currentTrack.durationSec, sec));
      setCurrentTimeSec(clamped);
      if (isYouTubeEngineTrack(currentTrack)) {
        pendingSeekRef.current = clamped;
      } else if (activePrimaryAudioUrl && mediaElRef.current) {
        try {
          mediaElRef.current.currentTime = clamped;
        } catch {
          // Audio metadata not ready yet
        }
      } else if (currentTrack.audioPreviewUrl && onlineAudioRef.current) {
        try {
          onlineAudioRef.current.currentTime = clamped;
        } catch {
          // Ignore
        }
      }
      broadcastRoomEvent({ type: 'seek', timeSec: clamped });
    },
    [currentTrack, activePrimaryAudioUrl, broadcastRoomEvent]
  );

  const togglePlayPause = useCallback(() => {
    if (!currentTrack) {
      pushToast({ text: 'Search or pick a song to start listening.' });
      return;
    }
    if (!sourceResolution.available && !isPlaying) {
      pushToast({
        text: 'Cannot play while offline — download this track (sign in required) or turn off Offline Mode.',
        tone: 'warning',
      });
      return;
    }
    setIsPlaying((prev) => {
      const next = !prev;
      broadcastRoomEvent({ type: 'toggle', isPlaying: next, timeSec: currentTimeRef.current });
      return next;
    });
  }, [currentTrack, sourceResolution.available, isPlaying, broadcastRoomEvent, pushToast]);

  // Native event listeners on persistent <audio> elements for instant gap-free transitions & buffering state
  useEffect(() => {
    const els = [mediaElRef.current, onlineAudioRef.current].filter(
      (el): el is HTMLAudioElement => Boolean(el)
    );
    if (els.length === 0) return;

    const onEnded = () => {
      if (sleepAtTrackEndRef.current) {
        setSleepAtTrackEnd(false);
        setIsPlaying(false);
        setCurrentTimeSec(0);
        return;
      }
      playNextRef.current({ autoEnded: true });
    };
    const onWaiting = () => setIsBuffering(true);
    const onCanPlay = () => setIsBuffering(false);
    const onPlaying = () => setIsBuffering(false);
    const onLoadedMeta = (e: Event) => {
      const el = e.currentTarget as HTMLAudioElement;
      if (el === mediaElRef.current && pendingPrimarySeekRef.current !== null) {
        const targetSec = Math.max(0, Math.min(el.duration || pendingPrimarySeekRef.current, pendingPrimarySeekRef.current));
        pendingPrimarySeekRef.current = null;
        if (targetSec > 0.5) {
          try {
            el.currentTime = targetSec;
            setCurrentTimeSec(targetSec);
          } catch {
            // ignore seek error on unseekable stream
          }
        }
      }
      const track = currentTrackRef.current;
      if (track && Number.isFinite(el.duration) && el.duration > 1 && Math.abs(el.duration - track.durationSec) > 2) {
        updateTrackDuration(track.id, el.duration);
      }
    };

    for (const el of els) {
      el.addEventListener('ended', onEnded);
      el.addEventListener('waiting', onWaiting);
      el.addEventListener('canplay', onCanPlay);
      el.addEventListener('playing', onPlaying);
      el.addEventListener('loadedmetadata', onLoadedMeta);
    }
    return () => {
      for (const el of els) {
        el.removeEventListener('ended', onEnded);
        el.removeEventListener('waiting', onWaiting);
        el.removeEventListener('canplay', onCanPlay);
        el.removeEventListener('playing', onPlaying);
        el.removeEventListener('loadedmetadata', onLoadedMeta);
      }
    };
  }, [activePrimaryAudioUrl, currentTrack?.id, updateTrackDuration]);

  // Lightweight playback time reader (NO nested setState inside state updaters!)
  useEffect(() => {
    if (!isPlaying || !currentTrack || isYouTubeEngineTrack(currentTrack)) return;
    const tickMs = 250;
    const timer = window.setInterval(() => {
      const rate = persisted.audioEffects.playbackRate;
      const el = activePrimaryAudioUrl
        ? mediaElRef.current
        : currentTrack.audioPreviewUrl && !isNetworkOffline
          ? onlineAudioRef.current
          : null;
      if (!el) return;

      const cur = el.currentTime;
      if (Number.isFinite(cur) && Math.abs(cur - currentTimeRef.current) >= 0.18) {
        setCurrentTimeSec(cur);
      }

      if (activePrimaryAudioUrl) {
        lastLogRef.current.accumulatedSec += (tickMs / 1000) * rate;
        if (lastLogRef.current.accumulatedSec >= 10 && lastLogRef.current.accumulatedSec < 10.6) {
          cacheCurrentTrack(currentTrack);
        }
        const hit = findSkippableSegment(
          currentTrack.segments,
          cur,
          persisted.preferences.skipRules,
          skippedSegmentIdsRef.current
        );
        if (hit) {
          skippedSegmentIdsRef.current.add(hit.segment.id);
          if (hit.action === 'skip') {
            const returnTo = cur;
            el.currentTime = hit.segment.endSec;
            setCurrentTimeSec(hit.segment.endSec);
            pushToast({
              text: `Skipped ${hit.segment.label}`,
              actionLabel: 'Undo',
              onAction: () => {
                if (mediaElRef.current) mediaElRef.current.currentTime = returnTo;
                setCurrentTimeSec(returnTo);
              },
            });
          }
        }
      }
    }, tickMs);

    return () => window.clearInterval(timer);
  }, [
    isPlaying,
    currentTrack,
    activePrimaryAudioUrl,
    isNetworkOffline,
    persisted.audioEffects.playbackRate,
    persisted.preferences.skipRules,
    pushToast,
    cacheCurrentTrack,
  ]);

  // Countdown sleep timer
  useEffect(() => {
    if (sleepTimerSec === null) return;
    const id = window.setInterval(() => {
      setSleepTimerSec((prev) => {
        if (prev === null) return null;
        if (prev <= 1) {
          setIsPlaying(false);
          pushToast({ text: 'Sleep timer reached zero — playback paused.' });
          return null;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [sleepTimerSec, pushToast]);

  // BroadcastChannel setup for Listen Together rooms
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const ch = new BroadcastChannel('cadence_listen_together');
    channelRef.current = ch;

    ch.onmessage = (event) => {
      const data = event.data as Record<string, unknown>;
      if (!data || !room?.active || data.code !== room.code) return;

      ignoreRemoteRef.current = true;
      try {
        if (data.type === 'join' && typeof data.sender === 'string') {
          const sender = data.sender;
          setRoom((prev) => {
            if (!prev || prev.participants.some((p) => p.name === sender)) return prev;
            return {
              ...prev,
              participants: [
                ...prev.participants,
                {
                  id: `p-${Date.now()}`,
                  name: sender,
                  accent: '#35a682',
                  isHost: false,
                  joinedAt: Date.now(),
                },
              ],
            };
          });
        } else if (data.type === 'chat' && typeof data.text === 'string' && typeof data.sender === 'string') {
          setRoom((prev) =>
            prev
              ? {
                  ...prev,
                  messages: [
                    ...prev.messages,
                    {
                      id: `rm-${Date.now()}`,
                      sender: String(data.sender),
                      text: String(data.text),
                      timestamp: Date.now(),
                    },
                  ],
                }
              : prev
          );
        } else if (data.type === 'track' && typeof data.trackId === 'string') {
          setPersisted((prev) => ({ ...prev, currentTrackId: String(data.trackId) }));
          setCurrentTimeSec(Number(data.timeSec ?? 0));
          setIsPlaying(Boolean(data.isPlaying));
        } else if (data.type === 'toggle') {
          setIsPlaying(Boolean(data.isPlaying));
          if (typeof data.timeSec === 'number') setCurrentTimeSec(data.timeSec);
        } else if (data.type === 'seek' && typeof data.timeSec === 'number') {
          setCurrentTimeSec(data.timeSec);
        }
      } finally {
        window.setTimeout(() => {
          ignoreRemoteRef.current = false;
        }, 60);
      }
    };

    return () => {
      ch.close();
      channelRef.current = null;
    };
  }, [room?.active, room?.code]);

  const toggleShuffle = useCallback(() => {
    setPersisted((prev) => ({ ...prev, shuffle: !prev.shuffle }));
  }, []);

  const cycleRepeat = useCallback(() => {
    setPersisted((prev) => ({
      ...prev,
      repeatMode: prev.repeatMode === 'off' ? 'all' : prev.repeatMode === 'all' ? 'one' : 'off',
    }));
  }, []);

  const setVolume = useCallback((v: number) => {
    const clamped = Math.max(0, Math.min(1, v));
    setPersisted((prev) => ({ ...prev, volume: clamped }));
    if (clamped > 0) setIsMuted(false);
  }, []);

  const toggleMute = useCallback(() => setIsMuted((m) => !m), []);

  const addToQueue = useCallback(
    (trackId: string) => {
      if (!explicitQueueIdsRef.current.includes(trackId)) {
        explicitQueueIdsRef.current = [...explicitQueueIdsRef.current, trackId];
      }
      setPersisted((prev) => ({
        ...prev,
        queueIds: prev.queueIds.includes(trackId) ? prev.queueIds : [...prev.queueIds, trackId],
      }));
      const t = tracks.find((tr) => tr.id === trackId);
      if (t) pushToast({ text: `Added "${t.title}" to queue` });
    },
    [tracks, pushToast]
  );

  const playNextInQueue = useCallback(
    (trackId: string) => {
      explicitQueueIdsRef.current = [
        trackId,
        ...explicitQueueIdsRef.current.filter((id) => id !== trackId),
      ];
      setPersisted((prev) => {
        const filtered = prev.queueIds.filter((id) => id !== trackId);
        const curIdx = filtered.indexOf(prev.currentTrackId);
        const insertAt = curIdx >= 0 ? curIdx + 1 : 0;
        filtered.splice(insertAt, 0, trackId);
        return { ...prev, queueIds: filtered };
      });
      const t = tracks.find((tr) => tr.id === trackId);
      if (t) pushToast({ text: `"${t.title}" will play next` });
    },
    [tracks, pushToast]
  );

  const removeFromQueue = useCallback((trackId: string) => {
    explicitQueueIdsRef.current = explicitQueueIdsRef.current.filter((id) => id !== trackId);
    setPersisted((prev) => ({
      ...prev,
      queueIds: prev.queueIds.filter((id) => id !== trackId),
    }));
  }, []);

  const reorderQueueItem = useCallback((fromIdx: number, toIdx: number) => {
    setPersisted((prev) => ({
      ...prev,
      queueIds: reorderQueue(prev.queueIds, fromIdx, toIdx),
    }));
  }, []);

  const clearQueue = useCallback(() => {
    setPersisted((prev) => ({
      ...prev,
      queueIds: prev.currentTrackId ? [prev.currentTrackId] : [],
    }));
  }, []);

  const startRadioFromTrack = useCallback(
    (trackId: string) => {
      const seed = tracks.find((t) => t.id === trackId);
      if (!seed) return;
      const related = rankSimilarTracks(seed, [...remoteRecs, ...tracks], 14).map((t) => t.id);
      playTrack(trackId, { queue: [trackId, ...related] });
      void refreshRecommendations(seed);
      pushToast({ text: `Started similar radio from "${seed.title}"` });
    },
    [tracks, remoteRecs, playTrack, refreshRecommendations, pushToast]
  );

  const setSleepTimer = useCallback(
    (minutes: number | null, endOfTrack = false) => {
      setSleepAtTrackEnd(endOfTrack);
      setSleepTimerSec(minutes !== null ? minutes * 60 : null);
      if (endOfTrack) {
        pushToast({ text: 'Sleep timer set for end of current track' });
      } else if (minutes !== null) {
        pushToast({ text: `Sleep timer set for ${minutes} min` });
      } else {
        pushToast({ text: 'Sleep timer cleared' });
      }
    },
    [pushToast]
  );

  const toggleLikeTrack = useCallback((trackId: string) => {
    setPersisted((prev) => {
      const exists = prev.likedTrackIds.includes(trackId);
      return {
        ...prev,
        likedTrackIds: exists
          ? prev.likedTrackIds.filter((id) => id !== trackId)
          : [trackId, ...prev.likedTrackIds],
      };
    });
  }, []);

  const toggleFollowArtist = useCallback(
    (artist: string) => {
      setPersisted((prev) => {
        const exists = prev.followedArtists.includes(artist);
        pushToast({ text: exists ? `Unfollowed ${artist}` : `Following ${artist}` });
        return {
          ...prev,
          followedArtists: exists
            ? prev.followedArtists.filter((a) => a !== artist)
            : [artist, ...prev.followedArtists],
        };
      });
    },
    [pushToast]
  );

  const togglePin = useCallback((id: string) => {
    setPersisted((prev) => ({
      ...prev,
      pinnedIds: prev.pinnedIds.includes(id)
        ? prev.pinnedIds.filter((x) => x !== id)
        : [id, ...prev.pinnedIds],
    }));
  }, []);

  const createPlaylist = useCallback(
    (name: string, description = '', initialTrackId?: string): Playlist => {
      const palette = ['#4f86f7', '#d98a4a', '#35a682', '#c46a5c', '#8b5cf6', '#64a3b5'];
      const pl: Playlist = {
        id: `userpl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: name.trim() || 'Untitled Playlist',
        description: description.trim(),
        trackIds: initialTrackId ? [initialTrackId] : [],
        createdAt: Date.now(),
        updatedAt: Date.now(),
        coverAccent: palette[Math.floor(Math.random() * palette.length)],
      };
      setPersisted((prev) => ({ ...prev, playlists: [pl, ...prev.playlists] }));
      pushToast({ text: `Created playlist "${pl.name}"`, tone: 'success' });
      return pl;
    },
    [pushToast]
  );

  const renamePlaylist = useCallback((id: string, name: string, description?: string) => {
    setPersisted((prev) => ({
      ...prev,
      playlists: prev.playlists.map((pl) =>
        pl.id === id
          ? {
              ...pl,
              name: name.trim() || pl.name,
              description: description !== undefined ? description : pl.description,
              updatedAt: Date.now(),
            }
          : pl
      ),
    }));
  }, []);

  const deletePlaylist = useCallback(
    (id: string) => {
      setPersisted((prev) => ({
        ...prev,
        playlists: prev.playlists.filter((pl) => pl.id !== id),
        pinnedIds: prev.pinnedIds.filter((x) => x !== id),
      }));
      pushToast({ text: 'Playlist deleted' });
    },
    [pushToast]
  );

  const addTrackToPlaylist = useCallback(
    (playlistId: string, trackId: string) => {
      setPersisted((prev) => ({
        ...prev,
        playlists: prev.playlists.map((pl) =>
          pl.id === playlistId && !pl.trackIds.includes(trackId)
            ? { ...pl, trackIds: [...pl.trackIds, trackId], updatedAt: Date.now() }
            : pl
        ),
      }));
      const pl = persisted.playlists.find((p) => p.id === playlistId);
      if (pl) pushToast({ text: `Saved to "${pl.name}"`, tone: 'success' });
    },
    [persisted.playlists, pushToast]
  );

  const removeTrackFromPlaylist = useCallback((playlistId: string, trackId: string) => {
    setPersisted((prev) => ({
      ...prev,
      playlists: prev.playlists.map((pl) =>
        pl.id === playlistId
          ? { ...pl, trackIds: pl.trackIds.filter((id) => id !== trackId), updatedAt: Date.now() }
          : pl
      ),
    }));
  }, []);

  const reorderPlaylistTrack = useCallback((playlistId: string, fromIdx: number, toIdx: number) => {
    setPersisted((prev) => ({
      ...prev,
      playlists: prev.playlists.map((pl) =>
        pl.id === playlistId
          ? { ...pl, trackIds: reorderQueue(pl.trackIds, fromIdx, toIdx), updatedAt: Date.now() }
          : pl
      ),
    }));
  }, []);

  const addSearchHistory = useCallback((query: string) => {
    const clean = query.trim();
    if (!clean) return;
    setPersisted((prev) => ({
      ...prev,
      searchHistory: [
        clean,
        ...prev.searchHistory.filter((q) => q.toLowerCase() !== clean.toLowerCase()),
      ].slice(0, 8),
    }));
  }, []);

  const clearSearchHistory = useCallback(() => {
    setPersisted((prev) => ({ ...prev, searchHistory: [] }));
  }, []);

  // Helper to stream response body chunk-by-chunk with real live progress updates
  const readStreamingBlobWithProgress = useCallback(
    async (
      res: Response,
      onProgress: (pct: number) => void,
      fallbackTotalBytes: number
    ): Promise<Blob> => {
      const declaredTotal = Number(res.headers.get('content-length') ?? 0) || fallbackTotalBytes || 0;
      const mime = (res.headers.get('content-type') || 'audio/mpeg').split(';')[0].trim() || 'audio/mpeg';
      if (!res.body || !res.body.getReader) {
        onProgress(85);
        return await res.blob();
      }
      const reader = res.body.getReader();
      const chunks: Uint8Array[] = [];
      let received = 0;
      let lastReportMs = 0;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          received += value.byteLength;
          const now = Date.now();
          if (now - lastReportMs >= 160) {
            lastReportMs = now;
            if (declaredTotal > 0) {
              const pct = Math.min(96, Math.max(8, Math.round((received / declaredTotal) * 96)));
              onProgress(pct);
            } else {
              onProgress(Math.min(92, 15 + Math.round(received / (256 * 1024)) * 5));
            }
          }
        }
      }
      onProgress(98);
      return new Blob(chunks as BlobPart[], { type: mime });
    },
    []
  );

  // REAL FULL-SONG OFFLINE DOWNLOADS — STRICTLY REQUIRES GOOGLE SIGN-IN (server verifies Firebase ID token!)
  const executeRealDownload = useCallback(
    async (target: Track, tier: QualityTier) => {
      const trackId = target.id;
      const updateEntry = (patch: Partial<DownloadEntry>) => {
        setPersisted((prev) => ({
          ...prev,
          downloads: prev.downloads.map((d) =>
            d.trackId === trackId && d.storageType === 'offline' ? { ...d, ...patch } : d
          ),
        }));
      };

      const token = await getCurrentIdToken();
      if (!token) {
        updateEntry({ status: 'failed', progress: 0, errorMessage: 'Sign in required to download offline.' });
        openSignInModal('download');
        return;
      }

      downloadAbortMapRef.current.get(trackId)?.abort();
      const controller = new AbortController();
      downloadAbortMapRef.current.set(trackId, controller);

      const authHeaders: HeadersInit = { Authorization: `Bearer ${token}` };
      const estSize = estimateMediaSizeBytes(target.durationSec, tier, false);

      // Helper for streaming Audius, Open Audio (Archive.org), or iTunes preview downloads
      const runStreamDownload = async (
        endpoint: string,
        offlineKind: 'full' | 'preview',
        durationSec: number,
        successLabel: string,
        errorLabel: string
      ) => {
        try {
          updateEntry({ progress: 6, status: 'downloading', offlineKind });
          const res = await fetch(endpoint, { headers: authHeaders, signal: controller.signal });
          if (res.status === 401) {
            updateEntry({ status: 'failed', progress: 0, errorMessage: 'Please sign in again to download.' });
            openSignInModal('download');
            return;
          }
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const blob = await readStreamingBlobWithProgress(
            res,
            (pct) => updateEntry({ progress: pct }),
            estSize
          );
          if (blob.size === 0) throw new Error('Empty audio payload');
          const saved = await saveOfflineAudioBlob(trackId, blob, offlineKind, durationSec);
          setOfflineBlobUrls((prev) => ({ ...prev, [trackId]: saved.url }));
          setOfflineMetaMap((prev) => ({ ...prev, [trackId]: saved.meta }));
          updateEntry({
            status: 'completed',
            progress: 100,
            sizeBytes: saved.meta.sizeBytes,
            offlineKind,
            downloadedAt: Date.now(),
            errorMessage: undefined,
          });
          pushToast({ text: `${successLabel}: "${target.title}"`, tone: 'success' });
        } catch (err) {
          if ((err as Error)?.name === 'AbortError') {
            updateEntry({ status: 'paused' });
            return;
          }
          updateEntry({ status: 'failed', progress: 0, errorMessage: errorLabel });
          pushToast({ text: `Download failed for "${target.title}"`, tone: 'warning' });
        } finally {
          if (downloadAbortMapRef.current.get(trackId) === controller) {
            downloadAbortMapRef.current.delete(trackId);
          }
        }
      };

      // Case 1: Full-length online Audius MP3 track (only when downloadable)
      if (target.audiusTrackId && !target.localFileUrl) {
        await runStreamDownload(
          `/api/download-audio?audiusId=${encodeURIComponent(target.audiusTrackId)}`,
          'full',
          target.durationSec,
          'Saved full MP3 offline',
          'Track is stream-only or could not be downloaded right now.'
        );
        return;
      }

      // Case 2: Jamendo track with official audiodownload_allowed === true
      if (target.jamendoTrackId && !target.localFileUrl) {
        await runStreamDownload(
          `/api/download-audio?jamendoId=${encodeURIComponent(target.jamendoTrackId)}`,
          'full',
          target.durationSec,
          'Saved Jamendo CC MP3 offline',
          'Jamendo download unavailable or artist restricted download.'
        );
        return;
      }

      // Case 3: Registered SoundCloud track with downloadable === true
      if (target.soundcloudTrackId && !target.localFileUrl) {
        await runStreamDownload(
          `/api/download-audio?soundcloudId=${encodeURIComponent(target.soundcloudTrackId)}`,
          'full',
          target.durationSec,
          'Saved SoundCloud track offline',
          'SoundCloud track is stream-only or unavailable.'
        );
        return;
      }

      // Case 4: Full-length Open Audio (Internet Archive Jamendo / Netlabels / etree / Public Domain) MP3 track
      if (target.archiveId && target.archiveFile && !target.localFileUrl) {
        await runStreamDownload(
          `/api/download-audio?archiveId=${encodeURIComponent(target.archiveId)}&file=${encodeURIComponent(target.archiveFile)}`,
          'full',
          target.durationSec,
          'Saved full MP3 offline',
          'Could not download Open Audio MP3 right now. Check connection and retry.'
        );
        return;
      }

      // Case 5: Local imported audio file already stored in IndexedDB
      if (target.localFileUrl) {
        downloadAbortMapRef.current.delete(trackId);
        updateEntry({
          status: 'completed',
          progress: 100,
          quality: tier,
          includeVideo: false,
          offlineKind: 'local',
          downloadedAt: Date.now(),
        });
      }
    },
    [openSignInModal, pushToast, readStreamingBlobWithProgress]
  );

  const queueDownload = useCallback(
    (trackId: string, quality?: QualityTier) => {
      const target = tracks.find((t) => t.id === trackId);
      if (!target) return;

      if (!isTrackDownloadPermitted(target)) {
        pushToast({
          text:
            isYouTubeEngineTrack(target)
              ? 'YouTube Official Embeds stream online only (no MP3 downloads).'
              : 'This track is stream-only under its artist license.',
          tone: 'warning',
        });
        return;
      }

      if (!authUser) {
        openSignInModal('download');
        pushToast({
          text: 'Sign in with Google to download songs offline.',
          tone: 'warning',
        });
        return;
      }

      const tier = quality ?? persisted.preferences.audioQuality;
      const estSize = estimateMediaSizeBytes(target.durationSec, tier, false);

      setPersisted((prev) => {
        const withoutOld = prev.downloads.filter(
          (d) => !(d.trackId === trackId && d.storageType === 'offline')
        );
        return {
          ...prev,
          downloads: [
            {
              trackId,
              status: isNetworkOffline && target.onlineProvider ? 'paused' : 'downloading',
              progress: 10,
              quality: tier,
              includeVideo: false,
              sizeBytes: estSize,
              downloadedAt: Date.now(),
              storageType: 'offline',
            },
            ...withoutOld,
          ],
        };
      });

      if (isNetworkOffline && target.onlineProvider) {
        pushToast({
          text: `Queued "${target.title}" (waiting for connection)`,
          tone: 'warning',
        });
        return;
      }

      void executeRealDownload(target, tier);
    },
    [
      tracks,
      authUser,
      openSignInModal,
      persisted.preferences.audioQuality,
      isNetworkOffline,
      executeRealDownload,
      pushToast,
    ]
  );

  const pauseDownload = useCallback((trackId: string) => {
    downloadAbortMapRef.current.get(trackId)?.abort();
    downloadAbortMapRef.current.delete(trackId);
    setPersisted((prev) => ({
      ...prev,
      downloads: prev.downloads.map((d) =>
        d.trackId === trackId && d.storageType === 'offline' ? { ...d, status: 'paused' } : d
      ),
    }));
  }, []);

  const resumeDownload = useCallback(
    (trackId: string) => {
      if (!authUser) {
        openSignInModal('download');
        return;
      }
      const target = tracks.find((t) => t.id === trackId);
      setPersisted((prev) => ({
        ...prev,
        downloads: prev.downloads.map((d) =>
          d.trackId === trackId && d.storageType === 'offline'
            ? { ...d, status: 'downloading', errorMessage: undefined }
            : d
        ),
      }));
      if (target) void executeRealDownload(target, persisted.preferences.audioQuality);
    },
    [authUser, openSignInModal, tracks, persisted.preferences.audioQuality, executeRealDownload]
  );

  const retryDownload = useCallback(
    (trackId: string) => {
      if (!authUser) {
        openSignInModal('download');
        return;
      }
      const target = tracks.find((t) => t.id === trackId);
      setPersisted((prev) => ({
        ...prev,
        downloads: prev.downloads.map((d) =>
          d.trackId === trackId && d.storageType === 'offline'
            ? { ...d, status: 'downloading', progress: 15, errorMessage: undefined }
            : d
        ),
      }));
      if (target) void executeRealDownload(target, persisted.preferences.audioQuality);
    },
    [authUser, openSignInModal, tracks, persisted.preferences.audioQuality, executeRealDownload]
  );

  const removeDownload = useCallback(
    (trackId: string) => {
      void deleteOfflineAudioBlob(trackId);
      setOfflineBlobUrls((prev) => {
        if (!prev[trackId]) return prev;
        const next = { ...prev };
        delete next[trackId];
        return next;
      });
      setOfflineMetaMap((prev) => {
        if (!prev[trackId]) return prev;
        const next = { ...prev };
        delete next[trackId];
        return next;
      });
      setPersisted((prev) => ({
        ...prev,
        downloads: prev.downloads.filter((d) => d.trackId !== trackId),
      }));
      pushToast({ text: 'Removed from device offline storage' });
    },
    [pushToast]
  );

  const clearStreamCache = useCallback(() => {
    setPersisted((prev) => ({
      ...prev,
      downloads: prev.downloads.filter((d) => d.storageType === 'offline'),
    }));
    pushToast({ text: 'Temporary stream cache cleared', tone: 'success' });
  }, [pushToast]);

  const downloadPlaylist = useCallback(
    (playlistId: string) => {
      if (!authUser) {
        openSignInModal('download');
        pushToast({ text: 'Sign in with Google to download playlists offline.', tone: 'warning' });
        return;
      }
      const pl = persisted.playlists.find((p) => p.id === playlistId);
      if (!pl) return;
      let queued = 0;
      pl.trackIds.forEach((id) => {
        const t = tracks.find((tr) => tr.id === id);
        if (t && isTrackDownloadPermitted(t) && !offlineBlobUrls[id]) {
          queueDownload(id);
          queued += 1;
        }
      });
      pushToast({
        text:
          queued > 0
            ? `Saving ${queued} downloadable ${queued === 1 ? 'song' : 'songs'} from "${pl.name}"`
            : `No additional download-permitted songs in "${pl.name}"`,
      });
    },
    [authUser, openSignInModal, persisted.playlists, tracks, offlineBlobUrls, queueDownload, pushToast]
  );

  const downloadAllAvailable = useCallback(
    (trackIds: string[]) => {
      if (!authUser) {
        openSignInModal('download');
        pushToast({ text: 'Sign in with Google to download songs offline.', tone: 'warning' });
        return;
      }
      const batch = trackIds
        .filter((id) => {
          const t = tracks.find((tr) => tr.id === id);
          return t && isTrackDownloadPermitted(t) && !offlineBlobUrls[id];
        })
        .slice(0, 12);
      if (batch.length === 0) {
        pushToast({ text: 'All visible download-permitted songs are already saved offline.' });
        return;
      }
      batch.forEach((id) => queueDownload(id));
      pushToast({ text: `Downloading ${batch.length} songs for offline playback…`, tone: 'success' });
    },
    [authUser, openSignInModal, tracks, offlineBlobUrls, queueDownload, pushToast]
  );

  const importLocalFiles = useCallback(
    (files: FileList | File[]) => {
      const list = Array.from(files);
      const audioFiles = list.filter(
        (f) => f.type.startsWith('audio/') || /\.(mp3|wav|flac|m4a|ogg|aac|opus)$/i.test(f.name)
      );
      if (audioFiles.length === 0) {
        pushToast({ text: 'Select supported audio files (MP3, M4A, FLAC, WAV, OGG).', tone: 'warning' });
        return;
      }

      const added: Track[] = audioFiles.map((file, idx) => {
        const parsedName = parseTrackFilename(file.name);
        const trackId = `local-${Date.now()}-${idx}`;
        const url = URL.createObjectURL(file);

        void saveOfflineAudioBlob(trackId, file, 'local')
          .then((saved) => {
            setOfflineBlobUrls((prev) => ({ ...prev, [trackId]: saved.url }));
            setOfflineMetaMap((prev) => ({ ...prev, [trackId]: saved.meta }));
          })
          .catch(() => {});

        // Extract ID3v2 tags + embedded album cover asynchronously without blocking playback
        void extractAudioTagsFromFile(file).then((tags) => {
          setLocalTracks((prev) =>
            prev.map((tr) =>
              tr.id === trackId
                ? {
                    ...tr,
                    title: tags.title || tr.title,
                    artist: tags.artist || tr.artist,
                    album: tags.album || tr.album,
                    year: tags.year ?? tr.year,
                    genre: tags.genre || tr.genre,
                    coverUrl: tags.coverDataUrl || tr.coverUrl,
                  }
                : tr
            )
          );
        });

        return {
          id: trackId,
          title: parsedName.title,
          artist: parsedName.artist,
          album: 'Local Device Library',
          year: new Date().getFullYear(),
          genre: 'Local',
          mood: 'Local',
          kind: 'song',
          durationSec: 210,
          plays: 1,
          likes: 0,
          dislikes: 0,
          hasVideo: false,
          accentHex: '#10b981',
          accentRgb: '16, 185, 129',
          secondaryHex: '#0b241c',
          artPattern: 'waves',
          segments: [],
          localFileUrl: url,
          localFileSizeBytes: file.size,
          sourceLabel: 'Local Device · ID3',
          isFullTrack: true,
          downloadAllowed: true,
          licenseLabel: 'Personal Device File',
          synth: DEFAULT_SYNTH_PRESET,
        };
      });

      setLocalTracks((prev) => [...added, ...prev]);
      pushToast({
        text: `Imported ${added.length} local audio ${added.length === 1 ? 'file' : 'files'} with ID3 art & tag scan`,
        tone: 'success',
      });
    },
    [pushToast]
  );

  const removeLocalTrack = useCallback((id: string) => {
    setLocalTracks((prev) => {
      const target = prev.find((t) => t.id === id);
      if (target?.localFileUrl) URL.revokeObjectURL(target.localFileUrl);
      if (target?.coverUrl?.startsWith('blob:')) URL.revokeObjectURL(target.coverUrl);
      return prev.filter((t) => t.id !== id);
    });
  }, []);

  const addPersonalCloudTrack = useCallback(
    (
      rawUrl: string,
      meta?: { title?: string; artist?: string; album?: string }
    ): { ok: boolean; error?: string } => {
      const trimmed = rawUrl.trim();
      if (!trimmed) return { ok: false, error: 'Enter a direct HTTPS audio URL from your cloud storage.' };
      let parsed: URL;
      try {
        parsed = new URL(trimmed);
      } catch {
        return { ok: false, error: 'Please enter a valid URL starting with https://.' };
      }
      if (parsed.protocol !== 'https:') {
        return { ok: false, error: 'Only secure https:// audio links are allowed.' };
      }

      const pathLast = decodeURIComponent(parsed.pathname.split('/').pop() || 'Cloud Track');
      const fallbackName = parseTrackFilename(pathLast);
      const trackId = `cloud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

      const cloudTrack: Track = {
        id: trackId,
        title: meta?.title?.trim() || fallbackName.title,
        artist: meta?.artist?.trim() || fallbackName.artist || parsed.hostname,
        album: meta?.album?.trim() || 'Personal Cloud Storage',
        year: new Date().getFullYear(),
        genre: 'Personal Cloud',
        mood: 'Cloud Stream',
        kind: 'song',
        durationSec: 210,
        plays: 0,
        likes: 0,
        dislikes: 0,
        hasVideo: false,
        accentHex: '#38bdf8',
        accentRgb: '56, 189, 248',
        secondaryHex: '#0c2330',
        artPattern: 'prism',
        segments: [],
        cloudAudioUrl: parsed.toString(),
        streamUrl: parsed.toString(),
        onlineProvider: 'cloud',
        sourceLabel: `Personal Cloud · ${parsed.hostname}`,
        isFullTrack: true,
        downloadAllowed: false,
        licenseLabel: 'Personal Cloud Link',
        synth: DEFAULT_SYNTH_PRESET,
      };

      setPersisted((prev) => ({
        ...prev,
        cloudTracks: [cloudTrack, ...(prev.cloudTracks ?? [])],
      }));
      pushToast({
        text: `Added "${cloudTrack.title}" from personal cloud storage`,
        tone: 'success',
      });
      return { ok: true };
    },
    [pushToast]
  );

  const removePersonalCloudTrack = useCallback((id: string) => {
    setPersisted((prev) => ({
      ...prev,
      cloudTracks: (prev.cloudTracks ?? []).filter((t) => t.id !== id),
    }));
  }, []);

  const updateAudioEffects = useCallback((patch: Partial<AudioEffectsState>) => {
    setPersisted((prev) => ({
      ...prev,
      audioEffects: { ...prev.audioEffects, ...patch },
    }));
  }, []);

  const applyEqPreset = useCallback(
    (presetId: string) => {
      const found = allPresets.find((p) => p.id === presetId);
      if (!found) return;
      setPersisted((prev) => ({
        ...prev,
        audioEffects: {
          ...prev.audioEffects,
          ...(found.fxPatch ?? {}),
          enabled: true,
          presetId: found.id,
          bands: found.bands.slice(),
        },
      }));
      pushToast({ text: `Studio preset: ${found.name}` });
    },
    [allPresets, pushToast]
  );

  const saveCustomPreset = useCallback(
    (name: string) => {
      const clean = name.trim();
      if (!clean) return;
      const fx = persisted.audioEffects;
      const preset: EqualizerPreset = {
        id: `eq-custom-${Date.now()}`,
        name: clean,
        category: 'custom',
        bands: fx.bands.slice(),
        fxPatch: {
          bassBoost: fx.bassBoost,
          reverb: fx.reverb,
          reverbRoom: fx.reverbRoom,
          delay: fx.delay,
          delayTimeMs: fx.delayTimeMs,
          delayFeedback: fx.delayFeedback,
          stereoWidth: fx.stereoWidth,
          tubeWarmth: fx.tubeWarmth,
          compressor: fx.compressor,
          makeupGainDb: fx.makeupGainDb,
          spatial8d: fx.spatial8d,
          spatialSpeed: fx.spatialSpeed,
          spatialDepth: fx.spatialDepth,
          playbackRate: fx.playbackRate,
          preservePitch: fx.preservePitch,
        },
      };
      setPersisted((prev) => ({
        ...prev,
        customPresets: [...prev.customPresets, preset],
        audioEffects: { ...prev.audioEffects, presetId: preset.id },
      }));
      pushToast({ text: `Saved full FX preset "${clean}"`, tone: 'success' });
    },
    [persisted.audioEffects, pushToast]
  );

  const deleteCustomPreset = useCallback((id: string) => {
    setPersisted((prev) => ({
      ...prev,
      customPresets: prev.customPresets.filter((p) => p.id !== id),
      audioEffects:
        prev.audioEffects.presetId === id
          ? { ...prev.audioEffects, presetId: 'flat' }
          : prev.audioEffects,
    }));
  }, []);

  const saveCustomLyrics = useCallback(
    (trackId: string, doc: LyricsDocument) => {
      setPersisted((prev) => ({
        ...prev,
        customLyrics: { ...prev.customLyrics, [trackId]: doc },
      }));
      setActiveLyricProvider('local');
      pushToast({ text: 'Custom synced lyrics saved locally', tone: 'success' });
    },
    [pushToast]
  );

  const addComment = useCallback(
    (trackId: string, text: string) => {
      const clean = text.trim();
      if (!clean) return;
      const entry: TrackComment = {
        id: `cm-${Date.now()}`,
        author: activeProfile.name,
        handle: activeProfile.handle,
        timestamp: 'Just now',
        text: clean,
        likes: 1,
        dislikes: 0,
        userVote: 'like',
      };
      setPersisted((prev) => ({
        ...prev,
        comments: {
          ...prev.comments,
          [trackId]: [entry, ...(prev.comments[trackId] ?? [])],
        },
      }));
    },
    [activeProfile]
  );

  const voteComment = useCallback((trackId: string, commentId: string, vote: 'like' | 'dislike') => {
    setPersisted((prev) => {
      const list = prev.comments[trackId] ?? [];
      const updated = list.map((cm) => {
        if (cm.id !== commentId) return cm;
        const prevVote = cm.userVote ?? null;
        let likes = cm.likes;
        let dislikes = cm.dislikes;
        if (prevVote === 'like') likes = Math.max(0, likes - 1);
        if (prevVote === 'dislike') dislikes = Math.max(0, dislikes - 1);
        const nextVote = prevVote === vote ? null : vote;
        if (nextVote === 'like') likes += 1;
        if (nextVote === 'dislike') dislikes += 1;
        return { ...cm, likes, dislikes, userVote: nextVote };
      });
      return {
        ...prev,
        comments: { ...prev.comments, [trackId]: updated },
      };
    });
  }, []);

  const updatePreferences = useCallback((patch: Partial<AppPreferences>) => {
    setPersisted((prev) => ({
      ...prev,
      preferences: {
        ...prev.preferences,
        ...patch,
        sourceFailureSimulated: false,
        skipRules: patch.skipRules
          ? { ...prev.preferences.skipRules, ...patch.skipRules }
          : prev.preferences.skipRules,
      },
    }));
  }, []);

  const toggleMilestone = useCallback((id: string) => {
    setPersisted((prev) => ({
      ...prev,
      completedMilestones: prev.completedMilestones.includes(id)
        ? prev.completedMilestones.filter((x) => x !== id)
        : [...prev.completedMilestones, id],
    }));
  }, []);

  const exportBackupJson = useCallback((): string => {
    const payload: BackupPayload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      app: 'cadence',
      likedTrackIds: persisted.likedTrackIds,
      followedArtists: persisted.followedArtists,
      pinnedIds: persisted.pinnedIds,
      playlists: persisted.playlists,
      preferences: persisted.preferences,
      audioEffects: persisted.audioEffects,
      customPresets: persisted.customPresets,
      customLyrics: persisted.customLyrics,
      listeningHistory: persisted.listeningHistory,
    };
    return JSON.stringify(payload, null, 2);
  }, [persisted]);

  const importBackupJson = useCallback(
    (raw: string): { ok: boolean; error?: string } => {
      try {
        const parsed = JSON.parse(raw);
        const result = validateBackupPayload(parsed);
        if (!result.valid || !result.payload) {
          return { ok: false, error: result.error ?? 'Invalid backup payload.' };
        }
        const p = result.payload;
        setPersisted((prev) => ({
          ...prev,
          likedTrackIds: p.likedTrackIds ?? prev.likedTrackIds,
          followedArtists: p.followedArtists ?? prev.followedArtists,
          pinnedIds: p.pinnedIds ?? prev.pinnedIds,
          playlists: p.playlists ?? prev.playlists,
          preferences: p.preferences
            ? { ...DEFAULT_PREFERENCES, ...p.preferences, sourceFailureSimulated: false }
            : prev.preferences,
          audioEffects: p.audioEffects ? { ...DEFAULT_EFFECTS, ...p.audioEffects } : prev.audioEffects,
          customPresets: p.customPresets ?? prev.customPresets,
          customLyrics: p.customLyrics ?? prev.customLyrics,
          listeningHistory: p.listeningHistory ?? prev.listeningHistory,
        }));
        pushToast({ text: 'Library and settings restored from backup', tone: 'success' });
        return { ok: true };
      } catch {
        return { ok: false, error: 'Could not parse JSON file.' };
      }
    },
    [pushToast]
  );

  const resetAllData = useCallback(() => {
    window.localStorage.removeItem(STORAGE_KEY);
    window.localStorage.removeItem('cadence_studio_state_v2');
    window.localStorage.removeItem('cadence_studio_state_v1');
    const fresh = createEmptyState();
    setPersisted(fresh);
    setCurrentTimeSec(0);
    setIsPlaying(false);
    trendingBootedRef.current = false;
    void refreshTrending();
    pushToast({ text: 'Local library reset' });
  }, [refreshTrending, pushToast]);

  const createRoom = useCallback(() => {
    const code = generateRoomCode();
    setRoom({
      code,
      hostName: activeProfile.name,
      isHost: true,
      active: true,
      lastSyncAt: Date.now(),
      participants: [
        { id: 'host', name: activeProfile.name, accent: activeProfile.accent, isHost: true, joinedAt: Date.now() },
      ],
      messages: [
        {
          id: `rm-${Date.now()}`,
          sender: 'Room Sync',
          text: `Room ${code} is live. Open a second tab with this code to sync playback live.`,
          timestamp: Date.now(),
        },
      ],
    });
    pushToast({ text: `Listen Together room ${code} created`, tone: 'success' });
  }, [activeProfile, pushToast]);

  const joinRoom = useCallback(
    (code: string) => {
      const clean = code.trim().toUpperCase();
      if (clean.length < 4) {
        pushToast({ text: 'Enter a valid room code (4–6 characters).', tone: 'warning' });
        return;
      }
      setRoom({
        code: clean,
        hostName: 'Room Host',
        isHost: false,
        active: true,
        lastSyncAt: Date.now(),
        participants: [
          { id: 'self', name: activeProfile.name, accent: activeProfile.accent, isHost: false, joinedAt: Date.now() },
        ],
        messages: [
          {
            id: `rm-${Date.now()}`,
            sender: 'Room Sync',
            text: `Joined room ${clean}. Playback controls are now synchronized.`,
            timestamp: Date.now(),
          },
        ],
      });
      channelRef.current?.postMessage({ type: 'join', code: clean, sender: activeProfile.name });
      pushToast({ text: `Joined room ${clean}`, tone: 'success' });
    },
    [activeProfile, pushToast]
  );

  const leaveRoom = useCallback(() => {
    setRoom(null);
    pushToast({ text: 'Left Listen Together room' });
  }, [pushToast]);

  const sendRoomChat = useCallback(
    (text: string) => {
      const clean = text.trim();
      if (!clean || !room?.active) return;
      const msg = {
        id: `rm-${Date.now()}`,
        sender: activeProfile.name,
        text: clean,
        timestamp: Date.now(),
      };
      setRoom((prev) => (prev ? { ...prev, messages: [...prev.messages, msg] } : prev));
      channelRef.current?.postMessage({ type: 'chat', code: room.code, sender: activeProfile.name, text: clean });
    },
    [room, activeProfile.name]
  );

  const dismissSourceError = useCallback(() => setSourceErrorBanner(null), []);

  const value = useMemo<AppContextValue>(
    () => ({
      activeTab,
      setActiveTab,
      nowPlayingOpen,
      setNowPlayingOpen,
      playerDrawerTab,
      setPlayerDrawerTab,
      playlistPickerTrackId,
      setPlaylistPickerTrackId,
      ambientMicOpen,
      setAmbientMicOpen,
      quoteModalData,
      setQuoteModalData,
      authUser,
      authReady,
      signInModalOpen,
      signInModalReason,
      openSignInModal,
      closeSignInModal,
      signInGoogle,
      signOutAccount,
      youtubeAccessToken,
      youtubeConnected,
      youtubeConfigured,
      youtubeStatusReason: youtubeStatus.reason,
      pendingSearchQuery,
      clearPendingSearchQuery,
      openOnlineSearch,
      tracks,
      onlineTracks,
      trendingTracks,
      isLoadingTrending,
      refreshTrending,
      registerOnlineTracks,
      playOnlineTrack,
      switchTrackForStudioFx,
      localTracks,
      cloudTracks,
      importLocalFiles,
      removeLocalTrack,
      addPersonalCloudTrack,
      removePersonalCloudTrack,
      recommendedTracks,
      upNextSimilarTrack,
      isLoadingRecommendations,
      recommendationSeedTrack,
      refreshRecommendations,
      currentTrack,
      isPlaying,
      isBuffering,
      playbackOrigin: sourceResolution.origin,
      volume: persisted.volume,
      isMuted,
      setVolume,
      toggleMute,
      shuffle: persisted.shuffle,
      repeatMode: persisted.repeatMode,
      toggleShuffle,
      cycleRepeat,
      queueIds: persisted.queueIds,
      playTrack,
      togglePlayPause,
      seekTo,
      playNext,
      playPrevious,
      addToQueue,
      playNextInQueue,
      removeFromQueue,
      reorderQueueItem,
      clearQueue,
      startRadioFromTrack,
      sleepTimerSec,
      sleepAtTrackEnd,
      setSleepTimer,
      registerMediaElement,
      registerOnlineAudioElement,
      pendingSeekRef,
      syncExternalPlaybackTime,
      setPlayingFromExternal,
      updateTrackDuration,
      sourceErrorBanner,
      dismissSourceError,
      activeLyricProvider,
      setActiveLyricProvider,
      saveCustomLyrics,
      customLyrics: persisted.customLyrics,
      liveLyrics,
      isLoadingLyrics,
      searchLyricsForTrack,
      likedTrackIds: persisted.likedTrackIds,
      likedTrackIdSet,
      toggleLikeTrack,
      followedArtists: persisted.followedArtists,
      toggleFollowArtist,
      pinnedIds: persisted.pinnedIds,
      togglePin,
      playlists: persisted.playlists,
      createPlaylist,
      renamePlaylist,
      deletePlaylist,
      addTrackToPlaylist,
      removeTrackFromPlaylist,
      reorderPlaylistTrack,
      searchHistory: persisted.searchHistory,
      addSearchHistory,
      clearSearchHistory,
      downloads: persisted.downloads,
      offlineDownloadMap,
      cachedTrackIdSet,
      offlineBlobUrls,
      offlineMetaMap,
      activeOfflineBlobUrl,
      activePrimaryAudioUrl,
      queueDownload,
      pauseDownload,
      resumeDownload,
      retryDownload,
      removeDownload,
      clearStreamCache,
      downloadPlaylist,
      downloadAllAvailable,
      audioEffects: persisted.audioEffects,
      updateAudioEffects,
      applyEqPreset,
      customPresets: persisted.customPresets,
      allPresets,
      saveCustomPreset,
      deleteCustomPreset,
      comments: persisted.comments,
      addComment,
      voteComment,
      listeningHistory: persisted.listeningHistory,
      preferences: persisted.preferences,
      updatePreferences,
      activeProfile,
      profiles: ACCOUNT_PROFILES,
      completedMilestones: persisted.completedMilestones,
      toggleMilestone,
      exportBackupJson,
      importBackupJson,
      resetAllData,
      room,
      createRoom,
      joinRoom,
      leaveRoom,
      sendRoomChat,
      toasts,
      pushToast,
      dismissToast,
    }),
    [
      activeTab,
      nowPlayingOpen,
      playerDrawerTab,
      playlistPickerTrackId,
      ambientMicOpen,
      quoteModalData,
      authUser,
      authReady,
      signInModalOpen,
      signInModalReason,
      openSignInModal,
      closeSignInModal,
      signInGoogle,
      signOutAccount,
      youtubeAccessToken,
      youtubeConnected,
      youtubeConfigured,
      youtubeStatus.reason,
      pendingSearchQuery,
      clearPendingSearchQuery,
      openOnlineSearch,
      tracks,
      onlineTracks,
      trendingTracks,
      isLoadingTrending,
      refreshTrending,
      registerOnlineTracks,
      playOnlineTrack,
      switchTrackForStudioFx,
      localTracks,
      cloudTracks,
      importLocalFiles,
      removeLocalTrack,
      addPersonalCloudTrack,
      removePersonalCloudTrack,
      recommendedTracks,
      upNextSimilarTrack,
      isLoadingRecommendations,
      recommendationSeedTrack,
      refreshRecommendations,
      currentTrack,
      isPlaying,
      isBuffering,
      sourceResolution.origin,
      persisted.volume,
      isMuted,
      setVolume,
      toggleMute,
      persisted.shuffle,
      persisted.repeatMode,
      toggleShuffle,
      cycleRepeat,
      persisted.queueIds,
      playTrack,
      togglePlayPause,
      seekTo,
      playNext,
      playPrevious,
      addToQueue,
      playNextInQueue,
      removeFromQueue,
      reorderQueueItem,
      clearQueue,
      startRadioFromTrack,
      sleepTimerSec,
      sleepAtTrackEnd,
      setSleepTimer,
      registerMediaElement,
      registerOnlineAudioElement,
      syncExternalPlaybackTime,
      setPlayingFromExternal,
      updateTrackDuration,
      sourceErrorBanner,
      dismissSourceError,
      activeLyricProvider,
      saveCustomLyrics,
      persisted.customLyrics,
      liveLyrics,
      isLoadingLyrics,
      searchLyricsForTrack,
      persisted.likedTrackIds,
      likedTrackIdSet,
      toggleLikeTrack,
      persisted.followedArtists,
      toggleFollowArtist,
      persisted.pinnedIds,
      togglePin,
      persisted.playlists,
      createPlaylist,
      renamePlaylist,
      deletePlaylist,
      addTrackToPlaylist,
      removeTrackFromPlaylist,
      reorderPlaylistTrack,
      persisted.searchHistory,
      addSearchHistory,
      clearSearchHistory,
      persisted.downloads,
      offlineDownloadMap,
      cachedTrackIdSet,
      offlineBlobUrls,
      offlineMetaMap,
      activeOfflineBlobUrl,
      activePrimaryAudioUrl,
      queueDownload,
      pauseDownload,
      resumeDownload,
      retryDownload,
      removeDownload,
      clearStreamCache,
      downloadPlaylist,
      downloadAllAvailable,
      persisted.audioEffects,
      updateAudioEffects,
      applyEqPreset,
      persisted.customPresets,
      allPresets,
      saveCustomPreset,
      deleteCustomPreset,
      persisted.comments,
      addComment,
      voteComment,
      persisted.listeningHistory,
      persisted.preferences,
      updatePreferences,
      activeProfile,
      persisted.completedMilestones,
      toggleMilestone,
      exportBackupJson,
      importBackupJson,
      resetAllData,
      room,
      createRoom,
      joinRoom,
      leaveRoom,
      sendRoomChat,
      toasts,
      pushToast,
      dismissToast,
    ]
  );

  return (
    <AppContext.Provider value={value}>
      <PlaybackTimeContext.Provider value={currentTimeSec}>
        {children}
      </PlaybackTimeContext.Provider>
    </AppContext.Provider>
  );
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}

export function usePlaybackTime(): number {
  return useContext(PlaybackTimeContext);
}
