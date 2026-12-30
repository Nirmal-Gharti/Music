import {
  Heart,
  ListMusic,
  Maximize2,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useApp, usePlaybackTime } from '../context/AppContext';
import { Artwork } from './Artwork';
import { formatDuration } from '../utils/analyticsLogic';
import { isYouTubeEngineTrack } from '../sources/sourceRegistry';

export function MiniPlayer() {
  const {
    currentTrack,
    isPlaying,
    togglePlayPause,
    playNext,
    playPrevious,
    seekTo,
    playbackOrigin,
    activeOfflineBlobUrl,
    likedTrackIdSet,
    toggleLikeTrack,
    setNowPlayingOpen,
    setPlayerDrawerTab,
    volume,
    setVolume,
    isMuted,
    toggleMute,
  } = useApp();
  const currentTimeSec = usePlaybackTime();

  if (!currentTrack) return null;

  const isLiked = likedTrackIdSet.has(currentTrack.id);
  const pct = Math.min(100, (currentTimeSec / Math.max(1, currentTrack.durationSec)) * 100);

  const originText = activeOfflineBlobUrl
    ? 'Offline'
    : playbackOrigin === 'offline'
      ? 'Offline'
      : playbackOrigin === 'cache'
        ? 'Cached'
        : playbackOrigin === 'local'
          ? 'Local'
          : isYouTubeEngineTrack(currentTrack)
            ? currentTrack.onlineProvider === 'google'
              ? 'Google Search · YouTube Play'
              : 'YouTube Music · Full'
            : currentTrack.onlineProvider === 'google'
              ? currentTrack.sourceLabel || 'Google Search · Direct Play'
              : currentTrack.onlineProvider === 'archive'
                ? 'Open Audio · Full MP3'
                : currentTrack.onlineProvider === 'itunes'
                  ? '30s preview'
                  : 'Full track';

  return (
    <div
      className="fixed left-0 right-0 bottom-16 lg:bottom-0 z-40 glass-surface border-t border-[var(--border-subtle)]"
      role="region"
      aria-label="Persistent media player"
    >
      <div className="w-full h-[2px] bg-[var(--border-subtle)] relative">
        <div
          className="h-full transition-[width] duration-200 ease-linear"
          style={{ width: `${pct}%`, backgroundColor: 'var(--accent)' }}
        />
      </div>

      <div className="h-[64px] px-3 sm:px-5 flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => setNowPlayingOpen(true)}
          className="flex items-center gap-3 min-w-0 flex-1 lg:flex-none lg:w-[280px] text-left group"
          aria-label={`Open full player for ${currentTrack.title}`}
        >
          <Artwork track={currentTrack} className="w-11 h-11" rounded="rounded-lg" />
          <div className="min-w-0">
            <p className="text-sm font-medium text-[var(--text-primary)] truncate group-hover:text-[var(--accent)] transition-colors">
              {currentTrack.title}
            </p>
            <p className="text-xs text-[var(--text-muted)] truncate">
              {currentTrack.artist} · {originText}
            </p>
          </div>
        </button>

        <div className="flex flex-col items-center gap-1 lg:flex-1 lg:max-w-xl">
          <div className="flex items-center gap-2 sm:gap-4">
            <button
              type="button"
              onClick={playPrevious}
              aria-label="Previous track"
              className="hidden sm:flex p-1.5 rounded-full text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors"
            >
              <SkipBack className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={togglePlayPause}
              aria-label={isPlaying ? 'Pause playback' : 'Start playback'}
              className="w-9 h-9 rounded-full bg-[var(--text-primary)] text-[var(--bg-canvas)] flex items-center justify-center hover:scale-105 active:scale-95 transition-transform"
            >
              {isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}
            </button>
            <button
              type="button"
              onClick={() => playNext()}
              aria-label="Next track"
              className="p-1.5 rounded-full text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors"
            >
              <SkipForward className="w-4 h-4" />
            </button>
          </div>

          <div className="hidden lg:flex items-center gap-2.5 w-full text-[11px] font-mono-num text-[var(--text-muted)]">
            <span className="w-9 text-right">{formatDuration(currentTimeSec)}</span>
            <input
              type="range"
              min={0}
              max={Math.max(1, currentTrack.durationSec)}
              step={0.5}
              value={Math.min(currentTimeSec, currentTrack.durationSec)}
              onChange={(e) => seekTo(Number(e.target.value))}
              aria-label="Playback position"
              className="cadence-range flex-1"
            />
            <span className="w-9">{formatDuration(currentTrack.durationSec)}</span>
          </div>
        </div>

        <div className="hidden sm:flex items-center justify-end gap-1.5 lg:w-[280px]">
          <button
            type="button"
            onClick={() => toggleLikeTrack(currentTrack.id)}
            aria-label={isLiked ? 'Unlike current track' : 'Like current track'}
            className={`p-2 rounded-lg transition-colors ${
              isLiked ? 'text-rose-500' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Heart className={`w-4 h-4 ${isLiked ? 'fill-current' : ''}`} />
          </button>

          <button
            type="button"
            onClick={() => {
              setPlayerDrawerTab('queue');
              setNowPlayingOpen(true);
            }}
            aria-label="Open queue"
            className="p-2 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
          >
            <ListMusic className="w-4 h-4" />
          </button>

          <div className="hidden md:flex items-center gap-1.5 pl-1">
            <button
              type="button"
              onClick={toggleMute}
              aria-label={isMuted ? 'Unmute audio' : 'Mute audio'}
              className="p-1.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              {isMuted || volume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={isMuted ? 0 : volume}
              onChange={(e) => setVolume(Number(e.target.value))}
              aria-label="Volume"
              className="cadence-range w-20"
            />
          </div>

          <button
            type="button"
            onClick={() => setNowPlayingOpen(true)}
            aria-label="Expand player"
            className="p-2 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
          >
            <Maximize2 className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
