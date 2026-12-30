import { memo } from 'react';
import {
  Check,
  Download,
  ExternalLink,
  Heart,
  ListPlus,
  Lock,
  Pause,
  Play,
  Plus,
  Radio,
} from 'lucide-react';
import type { Track } from '../types/media';
import { useApp } from '../context/AppContext';
import { Artwork } from './Artwork';
import { formatDuration } from '../utils/analyticsLogic';
import { isTrackDownloadPermitted, isYouTubeEngineTrack } from '../sources/sourceRegistry';

interface TrackRowProps {
  track: Track;
  index?: number;
  showIndex?: boolean;
  onRemove?: () => void;
  removeLabel?: string;
}

export const TrackRow = memo(function TrackRow({ track, index, showIndex = false }: TrackRowProps) {
  const {
    currentTrack,
    isPlaying,
    playTrack,
    playOnlineTrack,
    togglePlayPause,
    likedTrackIdSet,
    toggleLikeTrack,
    offlineDownloadMap,
    cachedTrackIdSet,
    offlineBlobUrls,
    queueDownload,
    addToQueue,
    startRadioFromTrack,
    setPlaylistPickerTrackId,
    authUser,
  } = useApp();

  const isCurrent = currentTrack?.id === track.id;
  const isLiked = likedTrackIdSet.has(track.id);
  const isYouTube = isYouTubeEngineTrack(track);
  const canDownload = isTrackDownloadPermitted(track);
  const dl = offlineDownloadMap.get(track.id);
  const isDownloaded = Boolean(offlineBlobUrls[track.id]) || dl?.status === 'completed';
  const isDownloading = dl?.status === 'downloading';
  const isCached = cachedTrackIdSet.has(track.id);

  const originLabel = track.localFileUrl
    ? 'Local ID3'
    : track.onlineProvider === 'cloud'
      ? 'Personal Cloud'
      : isDownloaded
        ? 'Offline'
        : track.sourceLabel
          ? track.sourceLabel
          : isYouTube
            ? 'YouTube Official Video'
            : track.onlineProvider === 'archive'
              ? 'Internet Archive · Free MP3'
              : track.onlineProvider === 'jamendo'
                ? 'Jamendo CC'
                : track.onlineProvider === 'audius'
                  ? 'Audius'
                  : track.onlineProvider === 'soundcloud'
                    ? 'SoundCloud'
                    : track.onlineProvider === 'itunes'
                      ? '30s preview'
                      : isCached
                        ? 'Cached'
                        : null;

  const triggerPlay = (opts?: { openPlayer?: boolean }) => {
    if (track.onlineProvider) {
      playOnlineTrack(track, opts);
    } else {
      playTrack(track.id, opts);
    }
  };

  return (
    <div
      className={`group flex items-center gap-3 px-3 py-2.5 rounded-xl transition-colors ${
        isCurrent ? 'bg-[var(--accent-soft)]' : 'hover:bg-[var(--bg-elevated)]/70'
      }`}
    >
      {showIndex && index !== undefined && (
        <span className="w-6 text-right text-xs font-mono-num text-[var(--text-muted)] shrink-0">
          {index + 1}
        </span>
      )}

      <button
        type="button"
        onClick={() => (isCurrent ? togglePlayPause() : triggerPlay())}
        className="flex items-center gap-3 flex-1 min-w-0 text-left"
        aria-label={isCurrent && isPlaying ? `Pause ${track.title}` : `Play ${track.title}`}
      >
        <div className="relative shrink-0">
          <Artwork track={track} className="w-11 h-11" rounded="rounded-lg" />
          <div
            className={`absolute inset-0 rounded-lg bg-black/50 flex items-center justify-center transition-opacity ${
              isCurrent ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
            }`}
          >
            {isCurrent && isPlaying ? (
              <Pause className="w-4 h-4 text-white fill-current" />
            ) : (
              <Play className="w-4 h-4 text-white fill-current ml-0.5" />
            )}
          </div>
        </div>

        <div className="min-w-0 flex-1">
          <p className={`text-sm font-medium truncate ${isCurrent ? 'text-[var(--accent)]' : 'text-[var(--text-primary)]'}`}>
            {track.title}
          </p>
          <p className="text-xs text-[var(--text-muted)] truncate">
            {track.artist}
            {track.album && track.album !== originLabel ? ` · ${track.album}` : ''}
            {originLabel ? ` · ${originLabel}` : ''}
          </p>
        </div>
      </button>

      <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
        <button
          type="button"
          onClick={() => startRadioFromTrack(track.id)}
          aria-label={`Start similar radio from ${track.title}`}
          title="Similar music radio"
          className="hidden lg:flex p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)] opacity-0 group-hover:opacity-100 transition-opacity"
        >
          <Radio className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => addToQueue(track.id)}
          aria-label={`Add ${track.title} to queue`}
          title="Add to queue"
          className="hidden sm:flex p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)] opacity-0 group-hover:opacity-100 transition-opacity"
        >
          <ListPlus className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => setPlaylistPickerTrackId(track.id)}
          aria-label={`Save ${track.title} to playlist`}
          title="Add to playlist"
          className="hidden sm:flex p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)]"
        >
          <Plus className="w-4 h-4" />
        </button>
        {track.googleSourceUrl && (
          <a
            href={track.googleSourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`View Google web source for ${track.title}`}
            title="Open verified Google web source"
            className="hidden md:flex p-1.5 rounded-lg text-sky-400 hover:bg-[var(--bg-surface)]"
          >
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        )}
        <button
          type="button"
          onClick={() => toggleLikeTrack(track.id)}
          aria-label={isLiked ? `Unlike ${track.title}` : `Like ${track.title}`}
          className={`p-1.5 rounded-lg transition-colors ${isLiked ? 'text-rose-500' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'}`}
        >
          <Heart className={`w-4 h-4 ${isLiked ? 'fill-current' : ''}`} />
        </button>

        {/* Strict License-Aware Download vs Stream-Only Badge */}
        {isDownloaded ? (
          <span
            title="Saved offline on this device"
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-emerald-500/12 border border-emerald-500/30 text-[11px] font-medium text-emerald-500 whitespace-nowrap"
          >
            <Check className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Offline</span>
          </span>
        ) : canDownload ? (
          <button
            type="button"
            onClick={() => queueDownload(track.id)}
            aria-label={
              isDownloading
                ? `Downloading ${track.title}`
                : !authUser
                  ? `Sign in to download ${track.title}`
                  : `Download ${track.title} offline`
            }
            title={
              isDownloading
                ? `Saving… ${dl?.progress ?? 0}%`
                : !authUser
                  ? `Sign in with Google to download (${track.licenseLabel || 'Permitted'})`
                  : `Download allowed (${track.licenseLabel || 'Open License'})`
            }
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-medium transition-colors whitespace-nowrap ${
              isDownloading
                ? 'border-[var(--accent)]/40 bg-[var(--accent-soft)] text-[var(--accent)]'
                : 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-emerald-500/50 hover:text-emerald-400'
            }`}
          >
            {!authUser ? <Lock className="w-3 h-3" /> : <Download className="w-3 h-3" />}
            <span className="hidden sm:inline">
              {isDownloading ? `${dl?.progress ?? 0}%` : 'Download'}
            </span>
          </button>
        ) : (
          <span
            title={track.licenseLabel || 'Stream only under artist/platform license'}
            className="inline-flex items-center px-2 py-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)]/70 text-[11px] font-medium text-[var(--text-muted)] whitespace-nowrap"
          >
            Stream only
          </span>
        )}

        <span className="hidden sm:inline-block w-11 text-right text-xs font-mono-num text-[var(--text-muted)]">
          {formatDuration(track.durationSec)}
        </span>
      </div>
    </div>
  );
});

