import { useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FolderOpen,
  HardDrive,
  Info,
  Lock,
  LogIn,
  Pause,
  Play,
  RefreshCw,
  Trash2,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { Artwork } from './Artwork';
import { formatBytes, formatDuration } from '../utils/analyticsLogic';
import { isTrackDownloadPermitted } from '../sources/sourceRegistry';
import type { QualityTier } from '../types/media';

export function DownloadsView() {
  const {
    tracks,
    downloads,
    offlineBlobUrls,
    offlineMetaMap,
    queueDownload,
    pauseDownload,
    resumeDownload,
    retryDownload,
    removeDownload,
    clearStreamCache,
    downloadAllAvailable,
    importLocalFiles,
    preferences,
    updatePreferences,
    playTrack,
    authUser,
    openSignInModal,
  } = useApp();

  const importInputRef = useRef<HTMLInputElement | null>(null);
  const [tab, setTab] = useState<'offline' | 'cache'>('offline');

  const offlineItems = useMemo(
    () => downloads.filter((d) => d.storageType === 'offline'),
    [downloads]
  );
  const cacheItems = useMemo(
    () => downloads.filter((d) => d.storageType === 'cache'),
    [downloads]
  );

  const realSavedBytes = useMemo(
    () => Object.values(offlineMetaMap).reduce((sum, m) => sum + m.sizeBytes, 0),
    [offlineMetaMap]
  );
  const realSavedCount = useMemo(() => Object.keys(offlineBlobUrls).length, [offlineBlobUrls]);

  const cacheBytes = useMemo(
    () => cacheItems.reduce((sum, d) => sum + d.sizeBytes, 0),
    [cacheItems]
  );
  const cacheLimitBytes = preferences.cacheLimitMb * 1024 * 1024;
  const cachePct = Math.min(100, Math.round((cacheBytes / Math.max(1, cacheLimitBytes)) * 100));

  const visible = tab === 'offline' ? offlineItems : cacheItems;
  // Show strictly tracks whose artist/license permits offline downloads (Jamendo CC, Internet Archive, Audius downloadable, SoundCloud downloadable)
  const notSavedYet = useMemo(
    () =>
      tracks.filter(
        (t) =>
          !t.localFileUrl &&
          t.kind !== 'podcast' &&
          isTrackDownloadPermitted(t) &&
          !offlineBlobUrls[t.id]
      ),
    [tracks, offlineBlobUrls]
  );

  return (
    <div className="space-y-8 pb-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-display font-bold tracking-tight text-[var(--text-primary)]">
            Downloads &amp; offline audio
          </h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1">
            Save complete full-length MP3 tracks offline on your device. Sign in with Google is required to download online tracks.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={importInputRef}
            type="file"
            accept="audio/*,.mp3,.m4a,.flac,.wav,.ogg,.aac,.opus"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                importLocalFiles(e.target.files);
              }
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => importInputRef.current?.click()}
            className="px-3.5 py-2 rounded-lg text-xs font-medium flex items-center gap-1.5 border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] whitespace-nowrap"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            Import MP3/FLAC
          </button>
          <button
            type="button"
            onClick={() => updatePreferences({ offlineSimulated: !preferences.offlineSimulated })}
            className={`px-3.5 py-2 rounded-lg text-xs font-medium flex items-center gap-2 border transition-colors whitespace-nowrap ${
              preferences.offlineSimulated
                ? 'border-amber-500/50 bg-amber-500/15 text-amber-400'
                : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {preferences.offlineSimulated ? <WifiOff className="w-3.5 h-3.5" /> : <Wifi className="w-3.5 h-3.5" />}
            {preferences.offlineSimulated ? 'Offline mode: On' : 'Simulate offline mode'}
          </button>
        </div>
      </div>

      {/* Strict Download Gate Card when Signed Out */}
      {!authUser && (
        <div className="p-6 rounded-2xl bg-[var(--bg-surface)] border border-[var(--accent)]/40 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0 flex-1">
            <div className="w-11 h-11 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
              <Lock className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <h2 className="text-base font-display font-semibold text-[var(--text-primary)]">
                Sign in to unlock offline downloads
              </h2>
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed max-w-xl">
                You can listen online freely without an account. To download full-length songs for offline playback, sign in with your Google account first.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => openSignInModal('download')}
            className="px-4 py-2.5 rounded-xl bg-[var(--accent)] text-white text-xs font-semibold flex items-center gap-2 hover:opacity-95 whitespace-nowrap shrink-0"
          >
            <LogIn className="w-4 h-4" />
            Sign in with Google
          </button>
        </div>
      )}

      {/* Storage Breakdown */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="p-5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-1">
          <p className="text-xs text-[var(--text-muted)] flex items-center gap-1.5">
            <HardDrive className="w-3.5 h-3.5" />
            Real offline audio stored
          </p>
          <p className="text-2xl font-display font-bold font-mono-num text-[var(--text-primary)]">
            {formatBytes(realSavedBytes)}
          </p>
          <p className="text-xs text-[var(--text-muted)]">
            {realSavedCount} {realSavedCount === 1 ? 'song' : 'songs'} ready offline
          </p>
        </div>

        <div className="p-5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-2">
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span>Temporary stream cache</span>
            <span className="font-mono-num">{cachePct}% of limit</span>
          </div>
          <p className="text-2xl font-display font-bold font-mono-num text-[var(--text-primary)]">
            {formatBytes(cacheBytes)}
          </p>
          <div className="h-1.5 rounded-full bg-[var(--bg-elevated)] overflow-hidden">
            <div
              className="h-full bg-[var(--accent)] transition-all duration-300"
              style={{ width: `${cachePct}%` }}
            />
          </div>
        </div>

        <div className="p-5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="text-[var(--text-secondary)]">Cache limit</span>
            <span className="font-mono-num text-[var(--text-primary)]">{preferences.cacheLimitMb} MB</span>
          </div>
          <input
            type="range"
            min={64}
            max={2048}
            step={64}
            value={preferences.cacheLimitMb}
            aria-label="Temporary cache size limit"
            onChange={(e) => updatePreferences({ cacheLimitMb: Number(e.target.value) })}
            className="cadence-range w-full"
          />
          <div className="flex items-center justify-between text-xs pt-1">
            <label className="flex items-center gap-2 text-[var(--text-secondary)] cursor-pointer">
              <input
                type="checkbox"
                checked={preferences.wifiOnlyDownloads}
                onChange={(e) => updatePreferences({ wifiOnlyDownloads: e.target.checked })}
                className="accent-[var(--accent)]"
              />
              Wi-Fi only
            </label>
            <button
              type="button"
              onClick={clearStreamCache}
              className="text-rose-400 hover:underline"
            >
              Clear cache
            </button>
          </div>
        </div>
      </div>

      {/* Honest Offline Availability Note */}
      <div className="px-4 py-3 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)] flex items-start gap-2.5">
        <Info className="w-4 h-4 text-[var(--accent)] shrink-0 mt-0.5" />
        <span>
          Download full-length MP3s strictly from license-cleared catalogs (<strong>Jamendo</strong>, <strong>Internet Archive</strong>, downloadable <strong>Audius</strong> &amp; <strong>SoundCloud</strong> tracks) when signed in with Google, or import any MP3/FLAC/M4A/WAV file from your device. Stream-only tracks stay clearly labeled.
        </span>
      </div>

      {/* Tabs + Default Quality */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
          <button
            type="button"
            onClick={() => setTab('offline')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              tab === 'offline' ? 'bg-[var(--accent)] text-white' : 'text-[var(--text-secondary)]'
            }`}
          >
            Offline downloads ({offlineItems.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('cache')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              tab === 'cache' ? 'bg-[var(--accent)] text-white' : 'text-[var(--text-secondary)]'
            }`}
          >
            Stream cache ({cacheItems.length})
          </button>
        </div>

        <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
          <label htmlFor="dl-quality-select">Download quality</label>
          <select
            id="dl-quality-select"
            value={preferences.audioQuality}
            onChange={(e) => updatePreferences({ audioQuality: e.target.value as QualityTier })}
            className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)] text-xs"
          >
            <option value="low">Low (64 kbps)</option>
            <option value="normal">Normal (128 kbps)</option>
            <option value="high">High (256 kbps)</option>
            <option value="lossless">Lossless (FLAC)</option>
          </select>
        </div>
      </div>

      {/* Active List */}
      {visible.length === 0 ? (
        <div className="py-12 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-center space-y-2">
          <p className="text-sm font-medium text-[var(--text-primary)]">
            No {tab === 'offline' ? 'offline downloads' : 'cached streams'} yet
          </p>
          <p className="text-xs text-[var(--text-muted)]">
            {tab === 'offline'
              ? authUser
                ? 'Save any downloadable full-length song below to keep it offline.'
                : 'Sign in with Google above to start saving full-length songs offline.'
              : 'Played tracks are tracked here to help manage storage usage.'}
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {visible.map((entry) => {
            const track = tracks.find((t) => t.id === entry.trackId);
            if (!track) return null;
            const realMeta = offlineMetaMap[entry.trackId];
            const hasRealAudio = Boolean(offlineBlobUrls[entry.trackId]);
            const displaySize = realMeta?.sizeBytes ?? entry.sizeBytes;
            const savedDur = realMeta?.durationSec ?? track.durationSec;

            const statusText = hasRealAudio
              ? realMeta?.sourceKind === 'preview'
                ? '30s preview saved offline'
                : realMeta?.sourceKind === 'local'
                  ? `Local file saved offline · ${formatDuration(savedDur)}`
                  : `Full MP3 saved offline · ${formatDuration(savedDur)}`
              : entry.status === 'downloading'
                ? `Saving full song… ${entry.progress}%`
                : entry.status === 'paused'
                  ? `Paused ${entry.progress}%`
                  : entry.status === 'failed'
                    ? entry.errorMessage || 'Download failed'
                    : 'Tap Save audio for offline copy';

            return (
              <div
                key={`${entry.trackId}-${entry.storageType}`}
                className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 p-3.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]"
              >
                <button
                  type="button"
                  onClick={() => playTrack(track.id)}
                  className="flex items-center gap-3 min-w-0 flex-1 text-left"
                >
                  <Artwork track={track} className="w-11 h-11" rounded="rounded-lg" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-[var(--text-primary)] truncate">{track.title}</p>
                    <p className="text-xs text-[var(--text-muted)] truncate flex items-center gap-1.5 mt-0.5">
                      {hasRealAudio ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                      ) : null}
                      <span className="truncate">
                        {track.artist} · {formatBytes(displaySize)} · {statusText}
                      </span>
                    </p>
                    {entry.status === 'downloading' && (
                      <div className="h-1 rounded-full bg-[var(--bg-elevated)] overflow-hidden mt-1.5 max-w-xs">
                        <div
                          className="h-full bg-[var(--accent)] transition-all duration-200"
                          style={{ width: `${entry.progress}%` }}
                        />
                      </div>
                    )}
                  </div>
                </button>

                <div className="flex items-center gap-1 shrink-0">
                  {!hasRealAudio && entry.status !== 'downloading' && (
                    <button
                      type="button"
                      onClick={() => queueDownload(entry.trackId, preferences.audioQuality)}
                      className="px-2.5 py-1.5 rounded-lg bg-[var(--accent)] text-white text-xs font-medium flex items-center gap-1 hover:opacity-95"
                    >
                      {authUser ? <Download className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                      {authUser ? 'Save audio' : 'Sign in'}
                    </button>
                  )}
                  {entry.status === 'downloading' && (
                    <button
                      type="button"
                      onClick={() => pauseDownload(entry.trackId)}
                      aria-label={`Pause ${track.title}`}
                      className="p-2 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)]"
                    >
                      <Pause className="w-4 h-4" />
                    </button>
                  )}
                  {entry.status === 'paused' && (
                    <button
                      type="button"
                      onClick={() => resumeDownload(entry.trackId)}
                      aria-label={`Resume ${track.title}`}
                      className="p-2 rounded-lg text-[var(--accent)] hover:bg-[var(--bg-elevated)]"
                    >
                      <Play className="w-4 h-4 fill-current" />
                    </button>
                  )}
                  {entry.status === 'failed' && (
                    <button
                      type="button"
                      onClick={() => retryDownload(entry.trackId)}
                      aria-label={`Retry ${track.title}`}
                      className="p-2 rounded-lg text-amber-400 hover:bg-[var(--bg-elevated)]"
                    >
                      <RefreshCw className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => removeDownload(entry.trackId)}
                    aria-label={`Remove ${track.title} from storage`}
                    className="p-2 rounded-lg text-[var(--text-muted)] hover:text-rose-400 hover:bg-[var(--bg-elevated)]"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Quick Download Suggestions */}
      {tab === 'offline' && notSavedYet.length > 0 && (
        <section className="space-y-3 pt-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-display font-semibold text-[var(--text-primary)]">
              Available to save offline ({notSavedYet.length})
            </h2>
            <button
              type="button"
              onClick={() => downloadAllAvailable(notSavedYet.map((t) => t.id))}
              className="px-3 py-1.5 rounded-lg bg-[var(--accent)] text-white text-xs font-medium flex items-center gap-1.5 hover:opacity-95 whitespace-nowrap"
            >
              {authUser ? <Download className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
              {authUser ? `Download all (${Math.min(12, notSavedYet.length)})` : 'Sign in to download all'}
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {notSavedYet.slice(0, 12).map((t) => (
              <div
                key={t.id}
                className="flex items-center gap-3 p-3 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]"
              >
                <Artwork track={t} className="w-10 h-10" rounded="rounded-md" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-[var(--text-primary)] truncate">{t.title}</p>
                  <p className="text-xs text-[var(--text-muted)] truncate">
                    {t.artist} · {t.onlineProvider === 'itunes' ? '30s preview' : t.onlineProvider === 'archive' ? `Open Audio MP3 · ${formatDuration(t.durationSec)}` : `Full MP3 · ${formatDuration(t.durationSec)}`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => queueDownload(t.id, preferences.audioQuality)}
                  aria-label={authUser ? `Download ${t.title} offline` : `Sign in to download ${t.title}`}
                  title={authUser ? 'Download full MP3 offline' : 'Sign in with Google to download'}
                  className="p-2 rounded-lg bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:bg-[var(--accent)] hover:text-white transition-colors"
                >
                  {authUser ? <Download className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
