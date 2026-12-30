import { useMemo, useState } from 'react';
import { Headphones, Play, Radio, RefreshCw, Sparkles } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { Artwork } from './Artwork';
import { TrackRow } from './TrackRow';
import { formatDuration } from '../utils/analyticsLogic';

type ExploreFilter = 'all' | 'charts' | 'podcasts';

const GENRES = [
  { name: 'Electronic', note: 'Modular & breakbeats', color: '#4f86f7' },
  { name: 'Lo-Fi', note: 'Tape loops & rain', color: '#35a682' },
  { name: 'Ambient', note: 'Deep acoustics', color: '#64a3b5' },
  { name: 'Hip-Hop', note: 'Beats & vocals', color: '#d98a4a' },
  { name: 'Pop', note: 'Full-length hits', color: '#8b5cf6' },
  { name: 'Rock', note: 'Guitars & drums', color: '#c46a5c' },
];

export function ExploreView() {
  const {
    tracks,
    trendingTracks,
    isLoadingTrending,
    refreshTrending,
    playTrack,
    startRadioFromTrack,
    recommendedTracks,
    playOnlineTrack,
    openOnlineSearch,
  } = useApp();
  const [filter, setFilter] = useState<ExploreFilter>('all');
  const [selectedGenre, setSelectedGenre] = useState<string>('All');

  const charts = useMemo(() => {
    const source = trendingTracks.length > 0 ? trendingTracks : tracks.filter((t) => t.kind !== 'podcast');
    return source.slice().sort((a, b) => b.plays - a.plays);
  }, [trendingTracks, tracks]);

  const podcasts = useMemo(() => tracks.filter((t) => t.kind === 'podcast'), [tracks]);

  const handleSelectGenre = (name: string) => {
    setSelectedGenre(name);
    void refreshTrending(name);
  };

  return (
    <div className="space-y-9 pb-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-display font-bold tracking-tight text-[var(--text-primary)]">
            Explore &amp; charts
          </h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1">
            Live full-length trending charts, genres, and similar-track recommendations.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
          {([
            { id: 'all', label: 'All' },
            { id: 'charts', label: 'Charts' },
            { id: 'podcasts', label: 'Podcasts' },
          ] as const).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                filter === tab.id
                  ? 'bg-[var(--accent)] text-white'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Moods & Genres */}
      {filter === 'all' && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-display font-semibold text-[var(--text-primary)]">
              Genres
            </h2>
            {selectedGenre !== 'All' && (
              <button
                type="button"
                onClick={() => handleSelectGenre('All')}
                className="text-xs text-[var(--accent)] hover:underline"
              >
                Show all trending
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {GENRES.map((g) => {
              const active = selectedGenre === g.name;
              return (
                <button
                  key={g.name}
                  type="button"
                  onClick={() => handleSelectGenre(g.name)}
                  className={`p-4 rounded-xl text-left border transition-colors space-y-2 ${
                    active
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <div className="w-8 h-1 rounded-full" style={{ backgroundColor: g.color }} />
                  <p className="text-sm font-semibold text-[var(--text-primary)]">{g.name}</p>
                  <p className="text-xs text-[var(--text-muted)]">{g.note}</p>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Recommended Similar Music */}
      {filter === 'all' && recommendedTracks.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-display font-semibold text-[var(--text-primary)] flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[var(--accent)]" />
            Recommended for your taste
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {recommendedTracks.slice(0, 6).map((track) => (
              <button
                key={`exp-rec-${track.id}`}
                type="button"
                onClick={() =>
                  track.onlineProvider
                    ? playOnlineTrack(track, { openPlayer: false })
                    : playTrack(track.id)
                }
                className="flex items-center gap-3 p-3 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] transition-colors text-left"
              >
                <Artwork track={track} className="w-12 h-12" rounded="rounded-lg" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-[var(--text-primary)] truncate">{track.title}</p>
                  <p className="text-xs text-[var(--text-muted)] truncate">
                    {track.artist} · {track.genre}
                  </p>
                </div>
                <Play className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Live Trending Charts */}
      {(filter === 'all' || filter === 'charts') && (
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-lg font-display font-semibold text-[var(--text-primary)]">
              {selectedGenre === 'All' ? 'Top charts' : `${selectedGenre} charts`}
            </h2>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => void refreshTrending(selectedGenre)}
                className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] flex items-center gap-1"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isLoadingTrending ? 'animate-spin' : ''}`} />
                Refresh
              </button>
              {charts[0] && (
                <button
                  type="button"
                  onClick={() => startRadioFromTrack(charts[0].id)}
                  className="text-xs font-medium text-[var(--accent)] flex items-center gap-1"
                >
                  <Radio className="w-3.5 h-3.5" />
                  Play chart radio
                </button>
              )}
            </div>
          </div>

          {charts.length === 0 ? (
            <div className="py-12 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-center text-xs text-[var(--text-muted)]">
              {isLoadingTrending ? 'Loading live charts…' : 'No trending tracks loaded yet. Try refreshing or searching online.'}
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)] border-t border-b border-[var(--border-subtle)]">
              {charts.map((track, idx) => (
                <TrackRow key={track.id} track={track} index={idx} showIndex />
              ))}
            </div>
          )}
        </section>
      )}

      {/* Podcasts */}
      {(filter === 'all' || filter === 'podcasts') && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-display font-semibold text-[var(--text-primary)] flex items-center gap-2">
              <Headphones className="w-4 h-4 text-[var(--accent)]" />
              Podcasts
            </h2>
            <button
              type="button"
              onClick={() => openOnlineSearch('podcast')}
              className="text-xs text-[var(--accent)] hover:underline"
            >
              Search podcasts
            </button>
          </div>
          {podcasts.length === 0 ? (
            <div className="p-6 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs text-[var(--text-muted)]">
              No saved podcasts yet. Search the Podcasts tab to find shows.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {podcasts.map((ep) => (
                <div
                  key={ep.id}
                  className="flex gap-4 p-4 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]"
                >
                  <Artwork track={ep} className="w-20 h-20" rounded="rounded-xl" />
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <p className="text-xs text-[var(--accent)] font-medium">
                      {ep.podcastShow || ep.artist} · {formatDuration(ep.durationSec)}
                    </p>
                    <p className="text-sm font-semibold text-[var(--text-primary)] leading-snug">{ep.title}</p>
                    {ep.description && (
                      <p className="text-xs text-[var(--text-muted)] line-clamp-2">{ep.description}</p>
                    )}
                    <button
                      type="button"
                      onClick={() => playTrack(ep.id, { openPlayer: true })}
                      className="pt-1 text-xs font-medium text-[var(--text-primary)] hover:text-[var(--accent)] inline-flex items-center gap-1"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      Play episode
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
