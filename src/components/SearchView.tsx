import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Clock,
  ExternalLink,
  Globe,
  Loader2,
  Mic,
  Sparkles,
  Trash2,
  Youtube,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { TrackRow } from './TrackRow';
import { SearchAutocomplete } from './SearchAutocomplete';
import {
  mapOnlineItemToTrack,
  type GoogleCitation,
  type OnlineSearchResponse,
} from '../utils/onlineAdapter';
import { rankSimilarTracks } from '../utils/recommendations';
import type { SearchSuggestion, Track } from '../types/media';

type SearchScope =
  | 'all'
  | 'google'
  | 'downloadable'
  | 'jamendo'
  | 'audius'
  | 'archive'
  | 'youtube'
  | 'soundcloud'
  | 'preview'
  | 'podcast'
  | 'local';

const QUICK_SEARCH_TOPICS = [
  'Lofi hip hop',
  'Synthwave',
  'Ambient piano',
  'Electronic chill',
  'Indie acoustic',
  'Jazz beats',
];

export function SearchView() {
  const {
    tracks,
    searchHistory,
    addSearchHistory,
    clearSearchHistory,
    setAmbientMicOpen,
    registerOnlineTracks,
    playOnlineTrack,
    playTrack,
    pendingSearchQuery,
    clearPendingSearchQuery,
    recommendedTracks,
    youtubeAccessToken,
    youtubeConfigured,
    openSignInModal,
  } = useApp();

  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<SearchScope>('all');
  const [onlineResults, setOnlineResults] = useState<Track[]>([]);
  const [audiusCount, setAudiusCount] = useState(0);
  const [archiveCount, setArchiveCount] = useState(0);
  const [jamendoCount, setJamendoCount] = useState(0);
  const [soundcloudCount, setSoundcloudCount] = useState(0);
  const [soundcloudConfigured, setSoundcloudConfigured] = useState(true);
  const [googleCount, setGoogleCount] = useState(0);
  const [googleConfigured, setGoogleConfigured] = useState(true);
  const [googleError, setGoogleError] = useState<string | null>(null);
  const [googleCitations, setGoogleCitations] = useState<GoogleCitation[]>([]);
  const [downloadableCount, setDownloadableCount] = useState(0);
  const [youtubeCount, setYoutubeCount] = useState(0);
  const [youtubeError, setYoutubeError] = useState<string | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [lastSearchedQuery, setLastSearchedQuery] = useState('');

  const abortRef = useRef<AbortController | null>(null);
  const debounceTimerRef = useRef<number | null>(null);
  const lastStartedSearchKeyRef = useRef('');

  const runOnlineSearch = useCallback(
    async (rawQuery: string, activeScope: SearchScope) => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }

      const clean = rawQuery.trim();
      if (!clean || activeScope === 'local') {
        lastStartedSearchKeyRef.current = '';
        setOnlineResults([]);
        setAudiusCount(0);
        setArchiveCount(0);
        setJamendoCount(0);
        setSoundcloudCount(0);
        setGoogleCount(0);
        setGoogleError(null);
        setGoogleCitations([]);
        setDownloadableCount(0);
        setYoutubeCount(0);
        setYoutubeError(null);
        setSearchError(null);
        setIsSearching(false);
        return;
      }

      lastStartedSearchKeyRef.current = `${activeScope}:${clean}`;
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setIsSearching(true);
      setSearchError(null);
      setYoutubeError(null);
      setGoogleError(null);
      setLastSearchedQuery(clean);

      try {
        const headers: HeadersInit = {};
        if (youtubeAccessToken) headers['X-YouTube-Token'] = youtubeAccessToken;

        const res = await fetch(
          `/api/search?q=${encodeURIComponent(clean)}&type=${encodeURIComponent(activeScope)}`,
          { signal: controller.signal, headers }
        );

        const data = await res.json().catch(() => null);
        if (!res.ok || !data) {
          setSearchError(data?.error ?? 'Could not reach music search right now.');
          setOnlineResults([]);
          return;
        }

        const typed = data as OnlineSearchResponse;
        setAudiusCount(typed.audiusCount ?? 0);
        setArchiveCount(typed.archiveCount ?? 0);
        setJamendoCount(typed.jamendoCount ?? 0);
        setSoundcloudCount(typed.soundcloudCount ?? 0);
        setSoundcloudConfigured(typed.soundcloudConfigured !== false);
        setGoogleCount(typed.googleCount ?? 0);
        setGoogleConfigured(typed.googleConfigured !== false);
        setGoogleError(typed.googleError ?? null);
        setGoogleCitations(typed.googleCitations ?? []);
        setDownloadableCount(typed.downloadableCount ?? 0);
        setYoutubeCount(typed.youtubeCount ?? 0);
        setYoutubeError(typed.youtubeError ?? null);
        const mapped = (typed.results ?? []).map(mapOnlineItemToTrack);
        setOnlineResults(mapped);
        registerOnlineTracks(mapped);
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') return;
        setSearchError('You appear to be offline. Switch to Local to search saved songs.');
      } finally {
        if (!controller.signal.aborted) setIsSearching(false);
      }
    },
    [youtubeAccessToken, registerOnlineTracks]
  );

  // Pick up search handoff from HomeView
  useEffect(() => {
    if (pendingSearchQuery) {
      setQuery(pendingSearchQuery);
      setScope('all');
      addSearchHistory(pendingSearchQuery);
      void runOnlineSearch(pendingSearchQuery, 'all');
      clearPendingSearchQuery();
    }
  }, [pendingSearchQuery, addSearchHistory, runOnlineSearch, clearPendingSearchQuery]);

  // Debounced live search when typing
  useEffect(() => {
    if (scope === 'local') return;
    const clean = query.trim();
    if (!clean) {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      lastStartedSearchKeyRef.current = '';
      abortRef.current?.abort();
      setOnlineResults([]);
      setAudiusCount(0);
      setArchiveCount(0);
      setJamendoCount(0);
      setSoundcloudCount(0);
      setGoogleCount(0);
      setGoogleError(null);
      setGoogleCitations([]);
      setDownloadableCount(0);
      setYoutubeCount(0);
      setYoutubeError(null);
      setLastSearchedQuery('');
      setSearchError(null);
      return;
    }

    const requestKey = `${scope}:${clean}`;
    if (lastStartedSearchKeyRef.current === requestKey) {
      return;
    }

    const timer = window.setTimeout(() => {
      debounceTimerRef.current = null;
      void runOnlineSearch(clean, scope);
    }, 380);
    debounceTimerRef.current = timer;
    return () => {
      window.clearTimeout(timer);
      if (debounceTimerRef.current === timer) {
        debounceTimerRef.current = null;
      }
    };
  }, [query, scope, runOnlineSearch]);

  useEffect(
    () => () => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
      }
      abortRef.current?.abort();
    },
    []
  );

  const localResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    return tracks.filter((t) => {
      if (scope === 'local' && !t.localFileUrl && t.onlineProvider) return false;
      if (!q) return scope === 'local' ? Boolean(t.localFileUrl) || !t.onlineProvider : true;
      return (
        t.title.toLowerCase().includes(q) ||
        t.artist.toLowerCase().includes(q) ||
        t.album.toLowerCase().includes(q) ||
        t.genre.toLowerCase().includes(q)
      );
    });
  }, [tracks, query, scope]);

  const displayedResults = scope === 'local' ? localResults : onlineResults;

  const similarToSearch = useMemo(() => {
    const seed = displayedResults[0];
    if (!seed) return recommendedTracks.slice(0, 5);
    const exclude = new Set(displayedResults.map((t) => t.id));
    return rankSimilarTracks(seed, [...tracks, ...recommendedTracks], 5, exclude);
  }, [displayedResults, tracks, recommendedTracks]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = query.trim();
    if (!clean) return;
    addSearchHistory(clean);
    if (scope !== 'local') {
      void runOnlineSearch(clean, scope);
    }
  };

  const handleSelectSuggestion = (s: SearchSuggestion) => {
    if (!s.track) return;
    setQuery(s.label);
    if (s.track.onlineProvider) {
      playOnlineTrack(s.track, { openPlayer: false });
    } else {
      playTrack(s.track.id);
    }
  };

  return (
    <div className="space-y-6 pb-8">
      <div className="space-y-1">
        <h1 className="text-3xl font-display font-bold tracking-tight text-[var(--text-primary)]">
          Search music
        </h1>
        <p className="text-sm text-[var(--text-secondary)]">
          All Full shows YouTube Music first, then Jamendo, Audius, Internet Archive, and SoundCloud — or switch to Google Search to find any song across Google and play it directly here.
        </p>
      </div>

      {/* Live Search-As-You-Type Autocomplete Bar */}
      <form onSubmit={handleSubmit} className="flex items-center gap-2.5">
        <SearchAutocomplete
          value={query}
          onChange={setQuery}
          onSubmitQuery={(q) => {
            addSearchHistory(q);
            if (scope !== 'local') void runOnlineSearch(q, scope);
          }}
          onSelectTrack={handleSelectSuggestion}
          placeholder="Type any song, artist, or genre for instant suggestions…"
          ariaLabel="Search music online or offline"
        />
        <button
          type="submit"
          className="px-4 py-3 rounded-xl bg-[var(--accent)] text-white text-sm font-medium whitespace-nowrap shrink-0 hover:opacity-95"
        >
          Search
        </button>
        <button
          type="button"
          onClick={() => {
            setScope('google');
            const clean = query.trim();
            if (clean) {
              addSearchHistory(clean);
              void runOnlineSearch(clean, 'google');
            }
          }}
          title="Search the live Google web index and play directly inside Cadence"
          className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-3 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-primary)] hover:border-sky-500/50 whitespace-nowrap shrink-0"
        >
          <Globe className="w-3.5 h-3.5 text-sky-400" />
          Search Google
        </button>
        <button
          type="button"
          onClick={() => setAmbientMicOpen(true)}
          aria-label="Identify song playing nearby"
          title="Identify song playing nearby"
          className="p-3 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] shrink-0"
        >
          <Mic className="w-4 h-4" />
        </button>
      </form>

      {/* Scope Tabs + Count */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] overflow-x-auto max-w-full">
          {([
            { id: 'all', label: 'All Full' },
            { id: 'google', label: 'Google Search' },
            { id: 'downloadable', label: 'Downloadable' },
            { id: 'jamendo', label: 'Jamendo' },
            { id: 'audius', label: 'Audius' },
            { id: 'archive', label: 'Internet Archive' },
            { id: 'youtube', label: 'YouTube' },
            { id: 'soundcloud', label: 'SoundCloud' },
            { id: 'preview', label: '30s Previews' },
            { id: 'podcast', label: 'Podcasts' },
            { id: 'local', label: 'Local & Cloud' },
          ] as const).map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setScope(cat.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                scope === cat.id
                  ? 'bg-[var(--accent)] text-white'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-3 text-xs text-[var(--text-muted)]">
          {scope !== 'local' && lastSearchedQuery && (
            <span className="inline-flex items-center gap-1.5">
              <Globe className="w-3.5 h-3.5 text-[var(--accent)]" />
              {scope === 'preview'
                ? 'Explicit 30s preview clips'
                : scope === 'google'
                  ? `${googleCount} Google web matches ready to play`
                  : scope === 'downloadable'
                    ? `${downloadableCount} license-cleared downloads`
                    : `${youtubeCount + jamendoCount + audiusCount + archiveCount + soundcloudCount} full tracks (${downloadableCount} downloadable)`}
            </span>
          )}
          {(query.trim() || lastSearchedQuery || scope === 'local') && (
            <span className="font-mono-num">
              {displayedResults.length} {displayedResults.length === 1 ? 'result' : 'results'}
            </span>
          )}
        </div>
      </div>

      {/* Honest YouTube Music API setup notice */}
      {scope === 'youtube' && (!youtubeConfigured || youtubeError) && (
        <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-strong)] text-xs text-[var(--text-secondary)]">
          <div className="flex items-start gap-2.5 min-w-0 flex-1">
            <Youtube className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
            <span className="leading-relaxed">
              {youtubeError
                ? youtubeError
                : 'To search the full official YouTube Music catalog, connect your Google account with YouTube access (requires YouTube Data API v3 enabled on your Google Cloud project) or configure a server YOUTUBE_API_KEY.'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => openSignInModal('youtube')}
            className="px-3.5 py-2 rounded-lg bg-rose-500 text-white font-medium whitespace-nowrap hover:opacity-95 shrink-0"
          >
            Connect YouTube Music
          </button>
        </div>
      )}

      {/* Quick Discovery & Recent History when idle */}
      {!query && scope !== 'local' && (
        <div className="space-y-5 pt-2">
          <div className="space-y-2.5">
            <p className="text-xs font-medium text-[var(--text-muted)]">Explore full-length music</p>
            <div className="flex flex-wrap gap-2">
              {QUICK_SEARCH_TOPICS.map((topic) => (
                <button
                  key={topic}
                  type="button"
                  onClick={() => {
                    setQuery(topic);
                    addSearchHistory(topic);
                    void runOnlineSearch(topic, scope);
                  }}
                  className="px-3.5 py-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent)] transition-colors"
                >
                  {topic}
                </button>
              ))}
            </div>
          </div>

          {searchHistory.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                <span className="inline-flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5" />
                  Recent searches
                </span>
                <button
                  type="button"
                  onClick={clearSearchHistory}
                  className="hover:text-rose-400 inline-flex items-center gap-1"
                >
                  <Trash2 className="w-3 h-3" />
                  Clear history
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {searchHistory.map((item) => (
                  <button
                    key={item}
                    type="button"
                    onClick={() => {
                      setQuery(item);
                      void runOnlineSearch(item, scope);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  >
                    {item}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Error State */}
      {searchError && (
        <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-xl bg-amber-500/12 border border-amber-500/30 text-xs text-[var(--text-primary)]">
          <span className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            {searchError}
          </span>
          <button
            type="button"
            onClick={() => void runOnlineSearch(query, scope)}
            className="px-3 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] font-medium"
          >
            Retry
          </button>
        </div>
      )}

      {/* Loading Skeleton */}
      {isSearching && (
        <div className="space-y-2 py-2" aria-label="Searching online">
          <div className="flex items-center gap-2 text-xs text-[var(--text-muted)] pb-1">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent)]" />
            Searching music catalog…
          </div>
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-14 rounded-xl bg-[var(--bg-surface)] animate-pulse" />
          ))}
        </div>
      )}

      {/* Google Search Notice & Verified Citations */}
      {scope === 'google' && (!googleConfigured || googleError) && (
        <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-strong)] text-xs text-amber-400">
          <div className="flex items-start gap-2.5 min-w-0 flex-1">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span className="leading-relaxed">
              {googleError || 'Google Web Search requires GEMINI_API_KEY configured on the server.'}
            </span>
          </div>
          {query.trim() && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setScope('all');
                  void runOnlineSearch(query.trim(), 'all');
                }}
                className="px-3 py-1.5 rounded-lg bg-[var(--accent)] text-white font-medium hover:opacity-95"
              >
                Play via All Full
              </button>
              <a
                href={`https://www.google.com/search?q=${encodeURIComponent(`${query.trim()} song`)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-sky-400 hover:border-sky-500/40"
              >
                Open on Google
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          )}
        </div>
      )}

      {scope === 'google' && !isSearching && googleCitations.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 p-3 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[11px]">
          <span className="text-[var(--text-muted)] font-medium">Verified Google sources:</span>
          {googleCitations.slice(0, 5).map((cite) => {
            let label = cite.title || cite.url;
            try {
              const host = new URL(cite.url).hostname.replace(/^www\./, '');
              label = cite.title ? `${cite.title.slice(0, 28)} (${host})` : host;
            } catch {
              // fallback
            }
            return (
              <a
                key={cite.url}
                href={cite.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-sky-400 hover:border-sky-500/40"
              >
                <span className="truncate max-w-[180px]">{label}</span>
                <ExternalLink className="w-3 h-3 shrink-0" />
              </a>
            );
          })}
        </div>
      )}

      {/* Results List */}
      {!isSearching && displayedResults.length > 0 && (
        <div className="divide-y divide-[var(--border-subtle)] border-t border-b border-[var(--border-subtle)]">
          {displayedResults.map((track) => (
            <TrackRow key={track.id} track={track} />
          ))}
        </div>
      )}

      {/* Empty Result State */}
      {!isSearching && !searchError && (query.trim() || scope === 'local') && displayedResults.length === 0 && (
        <div className="py-14 px-6 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-center space-y-2">
          <p className="text-sm font-medium text-[var(--text-primary)]">
            {scope === 'local' ? 'No matching local tracks' : `No results for "${query.trim()}"`}
          </p>
          <p className="text-xs text-[var(--text-muted)]">
            {scope === 'local'
              ? 'Import MP3/M4A/FLAC files in Library or switch to All Full.'
              : scope === 'youtube' && !youtubeConfigured
                ? 'Connect YouTube Music above or switch to All Full / Audius.'
                : scope === 'google' && !googleConfigured
                  ? 'Add GEMINI_API_KEY in Settings > Secrets for live Google Search grounding.'
                  : scope === 'soundcloud' && !soundcloudConfigured
                    ? 'Official SoundCloud API requires a server SOUNDCLOUD_ACCESS_TOKEN. Switch to All Full, Jamendo, Audius, or Internet Archive for live streaming & legal downloads.'
                    : 'Try searching a song name, lyrics line, or artist.'}
          </p>
        </div>
      )}

      {/* Similar Music Recommendations */}
      {similarToSearch.length > 0 && (
        <section className="space-y-3 pt-4">
          <h2 className="text-lg font-display font-semibold text-[var(--text-primary)] flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[var(--accent)]" />
            Similar music you might like
          </h2>
          <div className="divide-y divide-[var(--border-subtle)] border-t border-b border-[var(--border-subtle)]">
            {similarToSearch.map((track) => (
              <TrackRow key={`sim-${track.id}`} track={track} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
