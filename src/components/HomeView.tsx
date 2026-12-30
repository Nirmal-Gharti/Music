import { useMemo, useState } from 'react';
import { ArrowRight, Play, Radio, RefreshCw, Sparkles, Youtube } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { HERO_BANNER_URL } from '../data/catalog';
import { Artwork } from './Artwork';
import { TrackRow } from './TrackRow';
import { SearchAutocomplete } from './SearchAutocomplete';
import type { SearchSuggestion } from '../types/media';

const GENRES = ['All', 'Electronic', 'Lo-Fi', 'Hip-Hop', 'Pop', 'Ambient', 'Rock'];

export function HomeView() {
  const {
    tracks,
    trendingTracks,
    isLoadingTrending,
    refreshTrending,
    playTrack,
    playOnlineTrack,
    startRadioFromTrack,
    playlists,
    setActiveTab,
    activeProfile,
    authUser,
    openSignInModal,
    youtubeConfigured,
    openOnlineSearch,
    recommendedTracks,
    recommendationSeedTrack,
    refreshRecommendations,
    isLoadingRecommendations,
  } = useApp();

  const [genre, setGenre] = useState('All');
  const [heroSearch, setHeroSearch] = useState('');

  const featured = trendingTracks[0] ?? tracks[0] ?? null;
  const chartTracks = trendingTracks.slice(0, 8);

  const greeting = useMemo(() => {
    const h = new Date().getHours();
    if (h < 12) return 'Good morning';
    if (h < 18) return 'Good afternoon';
    return 'Good evening';
  }, []);

  const handleGenreClick = (next: string) => {
    setGenre(next);
    void refreshTrending(next);
  };

  const handleSelectHeroSuggestion = (s: SearchSuggestion) => {
    if (!s.track) return;
    if (s.track.onlineProvider) {
      playOnlineTrack(s.track, { openPlayer: false });
    } else {
      playTrack(s.track.id);
    }
  };

  return (
    <div className="space-y-10 pb-8">
      {/* Editorial Hero Spotlight */}
      <section className="relative rounded-2xl border border-[var(--border-subtle)] min-h-[260px] sm:min-h-[300px] flex items-end">
        <div className="absolute inset-0 rounded-2xl overflow-hidden pointer-events-none">
          <img
            src={HERO_BANNER_URL}
            alt="Warm minimalist analog listening studio at night"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover"
          />
          <div
            className="absolute inset-0"
            style={{
              background:
                'linear-gradient(90deg, rgba(0,0,0,0.88) 0%, rgba(0,0,0,0.62) 52%, rgba(0,0,0,0.22) 100%)',
            }}
          />
        </div>

        <div className="relative z-10 p-5 sm:p-9 max-w-2xl space-y-3.5 sm:space-y-4 w-full">
          <p className="text-xs font-medium text-white/75 tracking-wide">
            {greeting}
            {authUser ? `, ${activeProfile.name}` : ''} · Ad-free · Real full-length music
          </p>
          <h1
            className="text-2xl sm:text-4xl lg:text-[2.75rem] font-display font-bold tracking-tight text-white leading-[1.12]"
            style={{ textWrap: 'balance' }}
          >
            Full-length music, tuned for your room.
          </h1>
          <p className="text-xs sm:text-sm text-white/80 max-w-lg leading-relaxed">
            Stream full songs online with no sign-in required. Sign in with Google anytime to unlock offline downloads or connect the official YouTube Music catalog.
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              openOnlineSearch(heroSearch || 'Lofi hip hop');
            }}
            className="flex items-center gap-2 max-w-lg pt-1"
          >
            <SearchAutocomplete
              variant="hero"
              value={heroSearch}
              onChange={setHeroSearch}
              onSubmitQuery={(q) => openOnlineSearch(q)}
              onSelectTrack={handleSelectHeroSuggestion}
              placeholder="Search songs, artists…"
              ariaLabel="Quick music search"
            />
            <button
              type="submit"
              className="px-4 py-2.5 rounded-xl bg-white text-black text-xs sm:text-sm font-semibold hover:opacity-90 whitespace-nowrap shrink-0"
            >
              Search
            </button>
          </form>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            {featured && (
              <button
                type="button"
                onClick={() =>
                  featured.onlineProvider
                    ? playOnlineTrack(featured, { openPlayer: true })
                    : playTrack(featured.id, { openPlayer: true })
                }
                className="px-3.5 py-2 rounded-xl bg-[var(--accent)] hover:opacity-95 text-white text-xs font-semibold flex items-center gap-1.5 transition-opacity whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                Play trending
              </button>
            )}
            {!youtubeConfigured && (
              <button
                type="button"
                onClick={() => openSignInModal('youtube')}
                className="px-3.5 py-2 rounded-xl bg-white/15 backdrop-blur-md text-white text-xs font-medium hover:bg-white/25 transition-colors flex items-center gap-1.5 whitespace-nowrap"
              >
                <Youtube className="w-3.5 h-3.5 text-rose-400" />
                Connect YouTube Music
              </button>
            )}
            <button
              type="button"
              onClick={() => setActiveTab('downloads')}
              className="px-2 py-2 text-xs font-medium text-white/85 hover:text-white flex items-center gap-1 underline underline-offset-4 decoration-white/30 hover:decoration-white transition-colors whitespace-nowrap"
            >
              Downloads
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </section>

      {/* Live Trending Full-Length Music */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-display font-semibold tracking-tight text-[var(--text-primary)]">
            Trending full tracks
          </h2>
          <div className="flex items-center gap-1 p-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] overflow-x-auto max-w-full">
            {GENRES.map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => handleGenreClick(g)}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  genre === g
                    ? 'bg-[var(--accent)] text-white'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {g}
              </button>
            ))}
          </div>
        </div>

        {isLoadingTrending && trendingTracks.length === 0 ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="space-y-2.5 p-2.5">
                <div className="aspect-square rounded-xl bg-[var(--bg-surface)] animate-pulse" />
                <div className="h-3.5 w-3/4 rounded bg-[var(--bg-surface)] animate-pulse" />
                <div className="h-3 w-1/2 rounded bg-[var(--bg-surface)] animate-pulse" />
              </div>
            ))}
          </div>
        ) : trendingTracks.length === 0 ? (
          <div className="p-8 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-center space-y-3">
            <p className="text-sm font-medium text-[var(--text-primary)]">
              No live tracks loaded right now
            </p>
            <p className="text-xs text-[var(--text-muted)]">
              Search any song above, import local audio files in Library, or retry fetching trending tracks.
            </p>
            <button
              type="button"
              onClick={() => void refreshTrending(genre)}
              className="px-3.5 py-2 rounded-lg bg-[var(--accent)] text-white text-xs font-medium inline-flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Retry trending
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
            {trendingTracks.slice(0, 5).map((track) => (
              <button
                key={track.id}
                type="button"
                onClick={() => playOnlineTrack(track, { openPlayer: false })}
                className="group text-left space-y-2.5 p-2.5 rounded-xl hover:bg-[var(--bg-surface)] transition-colors"
              >
                <div className="relative aspect-square rounded-xl overflow-hidden">
                  <Artwork track={track} className="w-full h-full" rounded="rounded-xl" />
                  <div className="absolute right-2.5 bottom-2.5 w-9 h-9 rounded-full bg-black/75 text-white flex items-center justify-center opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all">
                    <Play className="w-4 h-4 fill-current ml-0.5" />
                  </div>
                </div>
                <div className="min-w-0 px-0.5">
                  <p className="text-sm font-medium text-[var(--text-primary)] truncate">{track.title}</p>
                  <p className="text-xs text-[var(--text-muted)] truncate">
                    {track.artist} · {track.onlineProvider === 'youtube' ? 'YT Full' : 'Full'}
                  </p>
                </div>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Recommended Similar Music */}
      {recommendedTracks.length > 0 && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-xl font-display font-semibold tracking-tight text-[var(--text-primary)] flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[var(--accent)]" />
                Similar music recommended for you
              </h2>
              {recommendationSeedTrack && (
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  Matched to “{recommendationSeedTrack.title}” · {recommendationSeedTrack.genre}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => recommendationSeedTrack && refreshRecommendations(recommendationSeedTrack)}
              className="px-3 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoadingRecommendations ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
            {recommendedTracks.slice(0, 5).map((track) => (
              <button
                key={`rec-${track.id}`}
                type="button"
                onClick={() =>
                  track.onlineProvider
                    ? playOnlineTrack(track, { openPlayer: false })
                    : playTrack(track.id)
                }
                className="group text-left space-y-2.5 p-2.5 rounded-xl bg-[var(--bg-surface)]/50 hover:bg-[var(--bg-surface)] border border-transparent hover:border-[var(--border-subtle)] transition-colors"
              >
                <div className="relative aspect-square rounded-xl overflow-hidden">
                  <Artwork track={track} className="w-full h-full" rounded="rounded-xl" />
                  <div className="absolute right-2.5 bottom-2.5 w-9 h-9 rounded-full bg-black/75 text-white flex items-center justify-center opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all">
                    <Play className="w-4 h-4 fill-current ml-0.5" />
                  </div>
                </div>
                <div className="min-w-0 px-0.5">
                  <p className="text-sm font-medium text-[var(--text-primary)] truncate">{track.title}</p>
                  <p className="text-xs text-[var(--text-muted)] truncate">
                    {track.artist} · {track.onlineProvider === 'youtube' ? 'YT Full' : 'Full'}
                  </p>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Two-Column: Live Top List + Your Playlists & Instant Radio */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        <div className="lg:col-span-7 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-display font-semibold tracking-tight text-[var(--text-primary)]">
              More trending now
            </h2>
            <button
              type="button"
              onClick={() => setActiveTab('explore')}
              className="text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              View charts
            </button>
          </div>
          {chartTracks.length > 0 ? (
            <div className="divide-y divide-[var(--border-subtle)] border-t border-b border-[var(--border-subtle)]">
              {chartTracks.slice(0, 6).map((track, idx) => (
                <TrackRow key={track.id} track={track} index={idx} showIndex />
              ))}
            </div>
          ) : (
            <div className="p-6 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs text-[var(--text-muted)]">
              Trending tracks will appear here when connected online.
            </div>
          )}
        </div>

        <div className="lg:col-span-5 space-y-3">
          <h2 className="text-xl font-display font-semibold tracking-tight text-[var(--text-primary)]">
            Your playlists &amp; radio
          </h2>
          <div className="space-y-2">
            {playlists.slice(0, 3).map((pl) => {
              const firstTrack = tracks.find((t) => t.id === pl.trackIds[0]);
              return (
                <button
                  key={pl.id}
                  type="button"
                  onClick={() => {
                    if (firstTrack) playTrack(firstTrack.id, { queue: pl.trackIds });
                  }}
                  className="w-full flex items-center gap-3.5 p-3 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] transition-colors text-left"
                >
                  <div
                    className="w-12 h-12 rounded-lg shrink-0 flex items-center justify-center text-white font-display font-bold text-lg"
                    style={{ background: `linear-gradient(135deg, ${pl.coverAccent}, #111827)` }}
                  >
                    {pl.name.slice(0, 1)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-[var(--text-primary)] truncate">{pl.name}</p>
                    <p className="text-xs text-[var(--text-muted)] truncate">
                      {pl.trackIds.length} tracks
                    </p>
                  </div>
                  <Play className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                </button>
              );
            })}

            {playlists.length === 0 && (
              <button
                type="button"
                onClick={() => setActiveTab('library')}
                className="w-full flex items-center gap-3.5 p-3 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] transition-colors text-left"
              >
                <div className="w-12 h-12 rounded-lg shrink-0 bg-[var(--bg-elevated)] flex items-center justify-center text-[var(--text-primary)] font-display font-bold text-lg">
                  +
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-[var(--text-primary)] truncate">
                    Create your first playlist
                  </p>
                  <p className="text-xs text-[var(--text-muted)] truncate">
                    Save favorite full songs or import MP3/FLAC files
                  </p>
                </div>
              </button>
            )}

            {featured && (
              <button
                type="button"
                onClick={() => startRadioFromTrack(featured.id)}
                className="w-full flex items-center gap-3.5 p-3 rounded-xl border border-dashed border-[var(--border-strong)] hover:bg-[var(--bg-surface)] transition-colors text-left"
              >
                <div className="w-12 h-12 rounded-lg shrink-0 bg-[var(--accent-soft)] flex items-center justify-center text-[var(--accent)]">
                  <Radio className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-[var(--text-primary)] truncate">
                    Start similar-music radio
                  </p>
                  <p className="text-xs text-[var(--text-muted)] truncate">
                    Queue songs that match {featured.title}
                  </p>
                </div>
              </button>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
