import { useEffect, useMemo, useState } from 'react';
import {
  AlignLeft,
  Check,
  ChevronDown,
  Download,
  ExternalLink,
  Heart,
  ListMusic,
  Lock,
  MessageSquare,
  Pause,
  Play,
  Plus,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Sliders,
  Timer,
} from 'lucide-react';
import { useApp, usePlaybackTime } from '../context/AppContext';
import { Artwork } from './Artwork';
import { VideoCanvas } from './VideoCanvas';
import { LyricsPanel } from './LyricsPanel';
import { QueuePanel } from './QueuePanel';
import { AudioEffectsPanel } from './AudioEffectsPanel';
import { CommentsPanel } from './CommentsPanel';
import { formatDuration } from '../utils/analyticsLogic';
import { buildOfficialPlatformLinks, isTrackDownloadPermitted, isYouTubeEngineTrack } from '../sources/sourceRegistry';
import type { PlayerStyle, SegmentCategory } from '../types/media';

const SEGMENT_COLORS: Record<SegmentCategory, string> = {
  intro: '#38bdf8',
  sponsor: '#f59e0b',
  outro: '#94a3b8',
  silence: '#64748b',
  talking: '#a78bfa',
};

const PLAYER_STYLES: Array<{ id: PlayerStyle; label: string }> = [
  { id: 'minimal', label: 'Minimal' },
  { id: 'dynamic', label: 'Dynamic' },
  { id: 'lyric', label: 'Lyric Focus' },
  { id: 'waveform', label: 'Waveform' },
];

export function NowPlayingModal() {
  const {
    nowPlayingOpen,
    setNowPlayingOpen,
    currentTrack,
    isPlaying,
    isBuffering,
    togglePlayPause,
    playNext,
    playPrevious,
    seekTo,
    shuffle,
    toggleShuffle,
    repeatMode,
    cycleRepeat,
    playbackOrigin,
    likedTrackIdSet,
    toggleLikeTrack,
    offlineDownloadMap,
    queueDownload,
    preferences,
    updatePreferences,
    playerDrawerTab,
    setPlayerDrawerTab,
    setPlaylistPickerTrackId,
    sleepTimerSec,
    sleepAtTrackEnd,
    setSleepTimer,
    customLyrics,
    liveLyrics,
    activeLyricProvider,
    activeOfflineBlobUrl,
    offlineMetaMap,
    authUser,
  } = useApp();
  const currentTimeSec = usePlaybackTime();

  const [sleepMenuOpen, setSleepMenuOpen] = useState(false);

  useEffect(() => {
    if (!nowPlayingOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setNowPlayingOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [nowPlayingOpen, setNowPlayingOpen]);

  const activeLyricLines = useMemo(() => {
    if (!currentTrack) return [];
    const doc =
      (activeLyricProvider === 'local'
        ? customLyrics[currentTrack.id]
        : activeLyricProvider === 'lrclib'
          ? liveLyrics[currentTrack.id] ?? currentTrack.lyricsSources?.lrclib
          : currentTrack.lyricsSources?.[activeLyricProvider]) ??
      liveLyrics[currentTrack.id] ??
      currentTrack.lyricsSources?.lrclib ??
      currentTrack.lyricsSources?.musixmatch ??
      customLyrics[currentTrack.id];
    return doc?.lines ?? [];
  }, [currentTrack, activeLyricProvider, customLyrics, liveLyrics]);

  if (!nowPlayingOpen || !currentTrack) return null;

  const isLiked = likedTrackIdSet.has(currentTrack.id);
  const dlEntry = offlineDownloadMap.get(currentTrack.id);
  const isDownloaded = Boolean(activeOfflineBlobUrl) || dlEntry?.status === 'completed';
  const isYouTube = isYouTubeEngineTrack(currentTrack);
  const canDownload = isTrackDownloadPermitted(currentTrack);
  const officialLinks = buildOfficialPlatformLinks(currentTrack);
  const style = preferences.playerStyle;
  const offlineKind = offlineMetaMap[currentTrack.id]?.sourceKind;

  const qualityLabel = activeOfflineBlobUrl
    ? offlineKind === 'preview'
      ? 'Offline preview (30s)'
      : offlineKind === 'local'
        ? 'Local ID3 file'
        : 'Offline (full song)'
    : currentTrack.onlineProvider === 'google'
      ? currentTrack.sourceLabel || 'Google Search · Direct Play'
      : isYouTube
        ? 'YouTube Official Embed · Stream only'
        : currentTrack.onlineProvider === 'cloud'
        ? 'Personal Cloud · HTTPS'
        : currentTrack.onlineProvider === 'archive'
          ? 'Internet Archive · Free MP3'
          : currentTrack.onlineProvider === 'jamendo'
            ? canDownload
              ? 'Jamendo CC · Downloadable'
              : 'Jamendo · Stream only'
            : currentTrack.onlineProvider === 'soundcloud'
              ? canDownload
                ? 'SoundCloud · Downloadable'
                : 'SoundCloud · Stream only'
              : currentTrack.onlineProvider === 'audius'
                ? canDownload
                  ? 'Audius · Downloadable'
                  : 'Audius · Stream only'
                : currentTrack.onlineProvider === 'itunes'
                  ? '30s preview · Stream only'
                  : playbackOrigin === 'offline'
                    ? 'Offline'
                    : playbackOrigin === 'cache'
                      ? 'Cached'
                      : playbackOrigin === 'local'
                        ? 'Local'
                        : preferences.audioQuality;

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)] overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-label={`Now Playing: ${currentTrack.title}`}
    >
      {(style === 'dynamic' || style === 'lyric') && preferences.canvasBackground && (
        <div
          className="pointer-events-none absolute inset-0 opacity-35 transition-all duration-700"
          style={{
            background: `radial-gradient(circle at 22% 28%, ${currentTrack.accentHex}66 0%, transparent 52%), radial-gradient(circle at 80% 72%, ${currentTrack.secondaryHex}99 0%, transparent 55%)`,
          }}
          aria-hidden="true"
        />
      )}

      {/* Top Header Bar */}
      <div className="relative z-10 flex items-center justify-between gap-4 px-4 sm:px-8 h-16 border-b border-[var(--border-subtle)] shrink-0">
        <button
          type="button"
          onClick={() => setNowPlayingOpen(false)}
          aria-label="Minimize player"
          className="p-2 -ml-2 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors flex items-center gap-1.5 text-sm"
        >
          <ChevronDown className="w-5 h-5" />
          <span className="hidden sm:inline">Back</span>
        </button>

        <div className="flex items-center gap-1 p-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] overflow-x-auto">
          {PLAYER_STYLES.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => updatePreferences({ playerStyle: opt.id })}
              className={`px-2.5 sm:px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                style === opt.id
                  ? 'bg-[var(--accent)] text-white'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <span className="hidden sm:inline-block text-xs text-[var(--text-muted)] whitespace-nowrap">
          {qualityLabel}
        </span>
      </div>

      {/* Main Content Split */}
      <div className="relative z-10 flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-6 px-4 sm:px-8 py-5 overflow-y-auto lg:overflow-hidden">
        {/* Left: Artwork / Waveform Stage + Transport */}
        <div
          className={`flex flex-col justify-center gap-5 min-h-0 ${
            style === 'lyric' ? 'lg:col-span-5' : 'lg:col-span-6'
          }`}
        >
          <div className="w-full max-w-lg mx-auto">
            {isYouTube ? (
              <div
                id="cadence-yt-stage"
                className="w-full aspect-video rounded-2xl overflow-hidden border border-[var(--border-strong)] bg-black"
                aria-label="YouTube Official Video Stage"
              />
            ) : style === 'waveform' ? (
              <div className="relative h-64 sm:h-72 rounded-2xl overflow-hidden border border-[var(--border-subtle)] bg-black">
                <VideoCanvas
                  track={currentTrack}
                  isPlaying={isPlaying}
                  currentTimeSec={currentTimeSec}
                  showSubtitles={false}
                  lyricOffsetMs={preferences.lyricOffsetMs}
                  activeLyricLines={activeLyricLines}
                  variant="waveform"
                />
              </div>
            ) : (
              <div
                className={`relative mx-auto overflow-hidden transition-transform duration-500 ${
                  style === 'minimal' ? 'w-60 h-60 sm:w-72 sm:h-72 rounded-2xl' : 'w-64 h-64 sm:w-80 sm:h-80 rounded-3xl'
                } ${isPlaying && style === 'dynamic' ? 'scale-[1.02]' : 'scale-100'}`}
                style={{
                  boxShadow:
                    style === 'dynamic'
                      ? `0 24px 64px -18px ${currentTrack.accentHex}70`
                      : '0 12px 32px -12px rgba(0,0,0,0.45)',
                }}
              >
                <Artwork track={currentTrack} className="w-full h-full" rounded="rounded-none" />
              </div>
            )}
          </div>

          <div className="w-full max-w-lg mx-auto space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <h2 className="text-2xl sm:text-3xl font-display font-bold tracking-tight text-[var(--text-primary)] truncate">
                  {currentTrack.title}
                </h2>
                <p className="text-sm text-[var(--text-secondary)] truncate mt-1">
                  {currentTrack.artist}
                  {currentTrack.album ? ` · ${currentTrack.album}` : ''} · {qualityLabel}
                  {isBuffering ? ' · Buffering…' : ''}
                </p>
                <div className="flex flex-wrap items-center gap-2.5 mt-1.5 text-[11px]">
                  {currentTrack.externalUrl && (
                    <a
                      href={currentTrack.externalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[var(--accent)] hover:underline"
                    >
                      Source page
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                  <a
                    href={officialLinks.youtubeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[var(--text-muted)] hover:text-rose-400"
                  >
                    YouTube Music
                    <ExternalLink className="w-3 h-3" />
                  </a>
                  <a
                    href={officialLinks.spotifyUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[var(--text-muted)] hover:text-emerald-400"
                  >
                    Spotify
                    <ExternalLink className="w-3 h-3" />
                  </a>
                  <a
                    href={officialLinks.appleMusicUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[var(--text-muted)] hover:text-pink-400"
                  >
                    Apple Music
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => toggleLikeTrack(currentTrack.id)}
                  aria-label={isLiked ? 'Unlike track' : 'Like track'}
                  className={`p-2 rounded-lg transition-colors ${isLiked ? 'text-rose-500' : 'text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)]'}`}
                >
                  <Heart className={`w-5 h-5 ${isLiked ? 'fill-current' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={() => setPlaylistPickerTrackId(currentTrack.id)}
                  aria-label="Add to playlist"
                  className="p-2 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)]"
                >
                  <Plus className="w-5 h-5" />
                </button>
                {isDownloaded ? (
                  <span
                    title="Saved offline"
                    className="p-2 rounded-lg text-emerald-500 inline-flex items-center"
                  >
                    <Check className="w-5 h-5" />
                  </span>
                ) : canDownload ? (
                  <button
                    type="button"
                    onClick={() => queueDownload(currentTrack.id, preferences.audioQuality)}
                    aria-label={
                      !authUser
                        ? 'Sign in to download offline'
                        : 'Download full track offline'
                    }
                    title={
                      !authUser
                        ? `Sign in with Google to download (${currentTrack.licenseLabel || 'Permitted'})`
                        : `Download allowed (${currentTrack.licenseLabel || 'Open License'})`
                    }
                    className="p-2 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-emerald-400 transition-colors"
                  >
                    {!authUser ? <Lock className="w-5 h-5" /> : <Download className="w-5 h-5" />}
                  </button>
                ) : (
                  <span
                    title={currentTrack.licenseLabel || 'Stream only'}
                    className="px-2 py-1 rounded-md border border-[var(--border-subtle)] text-[11px] font-medium text-[var(--text-muted)] whitespace-nowrap"
                  >
                    Stream only
                  </span>
                )}
              </div>
            </div>

            {/* Seekbar with Sponsor / Non-Music Segment Markers */}
            <div className="space-y-1.5">
              <div className="relative flex items-center">
                {currentTrack.segments.length > 0 && (
                  <div className="pointer-events-none absolute inset-x-0 h-1 rounded-full overflow-hidden z-0">
                    {currentTrack.segments.map((seg) => {
                      const left = (seg.startSec / Math.max(1, currentTrack.durationSec)) * 100;
                      const width = Math.max(1.2, ((seg.endSec - seg.startSec) / Math.max(1, currentTrack.durationSec)) * 100);
                      return (
                        <span
                          key={seg.id}
                          style={{ left: `${left}%`, width: `${width}%`, backgroundColor: SEGMENT_COLORS[seg.category] }}
                          className="absolute top-0 bottom-0 opacity-85"
                        />
                      );
                    })}
                  </div>
                )}
                <input
                  type="range"
                  min={0}
                  max={Math.max(1, currentTrack.durationSec)}
                  step={0.5}
                  value={Math.min(currentTimeSec, currentTrack.durationSec)}
                  onChange={(e) => seekTo(Number(e.target.value))}
                  aria-label="Seek position"
                  className="cadence-range w-full relative z-10"
                />
              </div>
              <div className="flex items-center justify-between text-xs font-mono-num text-[var(--text-muted)]">
                <span>{formatDuration(currentTimeSec)}</span>
                {currentTrack.segments.length > 0 && (
                  <span className="font-sans text-[11px] truncate px-2">
                    {currentTrack.segments.length} skip {currentTrack.segments.length === 1 ? 'segment' : 'segments'} marked
                  </span>
                )}
                <span>{formatDuration(currentTrack.durationSec)}</span>
              </div>
            </div>

            {/* Transport Buttons */}
            <div className="flex items-center justify-between pt-1">
              <button
                type="button"
                onClick={toggleShuffle}
                aria-label="Toggle shuffle"
                className={`p-2.5 rounded-full transition-colors ${shuffle ? 'text-[var(--accent)] bg-[var(--accent-soft)]' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'}`}
              >
                <Shuffle className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={playPrevious}
                aria-label="Previous track"
                className="p-2.5 rounded-full text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors"
              >
                <SkipBack className="w-6 h-6" />
              </button>

              <button
                type="button"
                onClick={togglePlayPause}
                aria-label={isPlaying ? 'Pause' : 'Play'}
                className="w-14 h-14 rounded-full bg-[var(--text-primary)] text-[var(--bg-canvas)] flex items-center justify-center hover:scale-105 active:scale-95 transition-transform shadow-lg"
              >
                {isPlaying ? <Pause className="w-6 h-6 fill-current" /> : <Play className="w-6 h-6 fill-current ml-0.5" />}
              </button>

              <button
                type="button"
                onClick={() => playNext()}
                aria-label="Next track"
                className="p-2.5 rounded-full text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors"
              >
                <SkipForward className="w-6 h-6" />
              </button>

              <button
                type="button"
                onClick={cycleRepeat}
                aria-label={`Repeat mode: ${repeatMode}`}
                className={`p-2.5 rounded-full transition-colors ${repeatMode !== 'off' ? 'text-[var(--accent)] bg-[var(--accent-soft)]' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'}`}
              >
                {repeatMode === 'one' ? <Repeat1 className="w-4 h-4" /> : <Repeat className="w-4 h-4" />}
              </button>
            </div>

            {/* Sleep Timer Control */}
            <div className="flex items-center justify-center relative">
              <button
                type="button"
                onClick={() => setSleepMenuOpen((o) => !o)}
                className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] flex items-center gap-1.5 px-3 py-1.5 rounded-lg hover:bg-[var(--bg-elevated)] transition-colors"
              >
                <Timer className="w-3.5 h-3.5" />
                {sleepAtTrackEnd
                  ? 'Sleep: End of track'
                  : sleepTimerSec !== null
                    ? `Sleep: ${formatDuration(sleepTimerSec)}`
                    : 'Sleep timer'}
              </button>
              {sleepMenuOpen && (
                <div className="absolute bottom-9 z-20 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-1.5 flex items-center gap-1 shadow-xl">
                  {[15, 30, 60].map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => {
                        setSleepTimer(m, false);
                        setSleepMenuOpen(false);
                      }}
                      className="px-2.5 py-1 text-xs rounded-md hover:bg-[var(--bg-elevated)] whitespace-nowrap"
                    >
                      {m}m
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => {
                      setSleepTimer(null, true);
                      setSleepMenuOpen(false);
                    }}
                    className="px-2.5 py-1 text-xs rounded-md hover:bg-[var(--bg-elevated)] whitespace-nowrap"
                  >
                    End of track
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSleepTimer(null, false);
                      setSleepMenuOpen(false);
                    }}
                    className="px-2.5 py-1 text-xs rounded-md text-rose-400 hover:bg-[var(--bg-elevated)] whitespace-nowrap"
                  >
                    Off
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right: Integrated Interactive Drawer */}
        <div
          className={`flex flex-col min-h-[380px] lg:min-h-0 rounded-2xl bg-[var(--bg-surface)]/95 border border-[var(--border-subtle)] p-4 sm:p-5 overflow-hidden ${
            style === 'lyric' ? 'lg:col-span-7' : 'lg:col-span-6'
          }`}
        >
          <div className="flex items-center gap-1 pb-3 mb-3 border-b border-[var(--border-subtle)] overflow-x-auto shrink-0">
            {([
              { id: 'lyrics', label: 'Lyrics', icon: AlignLeft },
              { id: 'queue', label: 'Queue', icon: ListMusic },
              { id: 'effects', label: 'Audio FX', icon: Sliders },
              { id: 'comments', label: 'Comments', icon: MessageSquare },
            ] as const).map((tab) => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setPlayerDrawerTab(tab.id)}
                  className={`flex-1 min-w-[82px] py-2 px-3 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                    playerDrawerTab === tab.id
                      ? 'bg-[var(--accent)] text-white'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="flex-1 min-h-0 overflow-hidden">
            {playerDrawerTab === 'lyrics' && <LyricsPanel />}
            {playerDrawerTab === 'queue' && <QueuePanel />}
            {playerDrawerTab === 'effects' && <AudioEffectsPanel />}
            {playerDrawerTab === 'comments' && <CommentsPanel />}
          </div>
        </div>
      </div>
    </div>
  );
}
