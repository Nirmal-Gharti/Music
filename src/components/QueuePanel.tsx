import { ArrowDown, ArrowUp, Plus, Radio, Sparkles, Trash2, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { Artwork } from './Artwork';
import { formatDuration } from '../utils/analyticsLogic';

export function QueuePanel() {
  const {
    tracks,
    queueIds,
    currentTrack,
    playTrack,
    playOnlineTrack,
    addToQueue,
    removeFromQueue,
    reorderQueueItem,
    clearQueue,
    preferences,
    updatePreferences,
    startRadioFromTrack,
    recommendedTracks,
    upNextSimilarTrack,
  } = useApp();

  const queueTracks = queueIds
    .map((id) => tracks.find((t) => t.id === id))
    .filter((t): t is NonNullable<typeof t> => Boolean(t));

  const queueIdSet = new Set(queueIds);
  const similarNotQueued = recommendedTracks
    .filter((t) => !queueIdSet.has(t.id) && t.id !== currentTrack?.id && t.id !== upNextSimilarTrack?.id)
    .slice(0, 4);

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="flex items-center justify-between gap-2 pb-3 border-b border-[var(--border-subtle)]">
        <div className="text-xs text-[var(--text-secondary)]">
          Up next · <span className="font-mono-num text-[var(--text-primary)]">{queueTracks.length}</span> tracks
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => updatePreferences({ autoContinueRadio: !preferences.autoContinueRadio })}
            className={`px-2.5 py-1 text-xs rounded-md flex items-center gap-1 whitespace-nowrap ${
              preferences.autoContinueRadio
                ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                : 'text-[var(--text-muted)] hover:bg-[var(--bg-elevated)]'
            }`}
          >
            <Radio className="w-3.5 h-3.5" />
            Auto-similar: {preferences.autoContinueRadio ? 'On' : 'Off'}
          </button>
          <button
            type="button"
            onClick={clearQueue}
            className="px-2 py-1 text-xs text-[var(--text-muted)] hover:text-rose-400 hover:bg-[var(--bg-elevated)] rounded-md flex items-center gap-1 whitespace-nowrap"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Clear
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto py-3 space-y-1 pr-1">
        {preferences.autoContinueRadio && upNextSimilarTrack && currentTrack && (
          <div className="mb-2.5 p-2.5 rounded-xl bg-[var(--accent-soft)] border border-[var(--accent)]/25 space-y-1.5">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--accent)] flex items-center gap-1">
              <Sparkles className="w-3 h-3" />
              Next after this song · Similar vibe
            </p>
            <button
              type="button"
              onClick={() =>
                upNextSimilarTrack.onlineProvider
                  ? playOnlineTrack(upNextSimilarTrack, { openPlayer: true })
                  : playTrack(upNextSimilarTrack.id)
              }
              className="w-full flex items-center gap-2.5 text-left"
            >
              <Artwork track={upNextSimilarTrack} className="w-9 h-9" rounded="rounded-md" />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-[var(--text-primary)] truncate">
                  {upNextSimilarTrack.title}
                </p>
                <p className="text-[11px] text-[var(--text-secondary)] truncate">
                  {upNextSimilarTrack.artist} · {upNextSimilarTrack.genre || upNextSimilarTrack.mood} · {formatDuration(upNextSimilarTrack.durationSec)}
                </p>
              </div>
            </button>
          </div>
        )}
        {queueTracks.map((track, idx) => {
          const isCurrent = track.id === currentTrack?.id;
          return (
            <div
              key={`${track.id}-${idx}`}
              className={`group flex items-center gap-3 p-2 rounded-xl transition-colors ${
                isCurrent ? 'bg-[var(--accent-soft)]' : 'hover:bg-[var(--bg-elevated)]'
              }`}
            >
              <button
                type="button"
                onClick={() =>
                  track.onlineProvider
                    ? playOnlineTrack(track, { openPlayer: true })
                    : playTrack(track.id)
                }
                className="flex items-center gap-3 flex-1 min-w-0 text-left"
              >
                <Artwork track={track} className="w-10 h-10" rounded="rounded-md" />
                <div className="min-w-0 flex-1">
                  <p className={`text-sm font-medium truncate ${isCurrent ? 'text-[var(--accent)]' : 'text-[var(--text-primary)]'}`}>
                    {track.title}
                  </p>
                  <p className="text-xs text-[var(--text-muted)] truncate">
                    {track.artist} · {formatDuration(track.durationSec)}
                  </p>
                </div>
              </button>

              <div className="flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() => reorderQueueItem(idx, idx - 1)}
                  disabled={idx === 0}
                  aria-label={`Move ${track.title} up`}
                  className="p-1.5 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] disabled:opacity-25"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => reorderQueueItem(idx, idx + 1)}
                  disabled={idx === queueTracks.length - 1}
                  aria-label={`Move ${track.title} down`}
                  className="p-1.5 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] disabled:opacity-25"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
                {!isCurrent && (
                  <button
                    type="button"
                    onClick={() => removeFromQueue(track.id)}
                    aria-label={`Remove ${track.title} from queue`}
                    className="p-1.5 rounded text-[var(--text-muted)] hover:text-rose-400"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          );
        })}

        <div className="pt-3 border-t border-[var(--border-subtle)] mt-3 space-y-3">
          {currentTrack && (
            <button
              type="button"
              onClick={() => startRadioFromTrack(currentTrack.id)}
              className="w-full py-2 px-3 rounded-lg bg-[var(--bg-elevated)] hover:opacity-90 text-xs font-medium text-[var(--text-primary)] flex items-center justify-center gap-2"
            >
              <Radio className="w-3.5 h-3.5 text-[var(--accent)]" />
              Rebuild queue from similar music
            </button>
          )}

          {similarNotQueued.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[11px] font-medium text-[var(--text-muted)] flex items-center gap-1.5 px-1">
                <Sparkles className="w-3 h-3 text-[var(--accent)]" />
                Similar songs to add
              </p>
              {similarNotQueued.map((track) => (
                <div
                  key={`qrec-${track.id}`}
                  className="flex items-center gap-2.5 p-2 rounded-xl hover:bg-[var(--bg-elevated)] transition-colors"
                >
                  <button
                    type="button"
                    onClick={() =>
                      track.onlineProvider
                        ? playOnlineTrack(track, { openPlayer: true })
                        : playTrack(track.id)
                    }
                    className="flex items-center gap-2.5 flex-1 min-w-0 text-left"
                  >
                    <Artwork track={track} className="w-9 h-9" rounded="rounded-md" />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-medium text-[var(--text-primary)] truncate">
                        {track.title}
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)] truncate">
                        {track.artist} · {formatDuration(track.durationSec)}
                      </p>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => addToQueue(track.id)}
                    aria-label={`Add ${track.title} to queue`}
                    className="p-1.5 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--accent)]"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
