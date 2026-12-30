import { useEffect, useMemo, useRef, useState } from 'react';
import { Clock, Disc3, Loader2, Music2, Search, User, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { OnlineSuggestResponse } from '../utils/onlineAdapter';
import { mergeSearchSuggestions } from '../utils/recommendations';
import type { SearchSuggestion } from '../types/media';

interface SearchAutocompleteProps {
  value: string;
  onChange: (value: string) => void;
  onSubmitQuery: (query: string) => void;
  onSelectTrack?: (suggestion: SearchSuggestion) => void;
  placeholder?: string;
  ariaLabel?: string;
  variant?: 'default' | 'hero';
  autoFocus?: boolean;
}

export function SearchAutocomplete({
  value,
  onChange,
  onSubmitQuery,
  onSelectTrack,
  placeholder = 'Search songs, artists, or genres…',
  ariaLabel = 'Search music',
  variant = 'default',
  autoFocus = false,
}: SearchAutocompleteProps) {
  const {
    tracks,
    searchHistory,
    playOnlineTrack,
    registerOnlineTracks,
    addSearchHistory,
    youtubeAccessToken,
  } = useApp();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [remoteItems, setRemoteItems] = useState<OnlineSuggestResponse['suggestions']>([]);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [brokenCovers, setBrokenCovers] = useState<Record<string, true>>({});
  const containerRef = useRef<HTMLDivElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // Close dropdown on outside click
  useEffect(() => {
    const onDocDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        setActiveIndex(-1);
      }
    };
    document.addEventListener('mousedown', onDocDown);
    return () => document.removeEventListener('mousedown', onDocDown);
  }, []);

  // Fast debounced remote live suggestions
  useEffect(() => {
    const clean = value.trim();
    if (!clean || clean.length < 2) {
      abortRef.current?.abort();
      setRemoteItems([]);
      setLoading(false);
      return;
    }

    const timer = window.setTimeout(async () => {
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      setLoading(true);
      try {
        const headers: HeadersInit = {};
        if (youtubeAccessToken) headers['X-YouTube-Token'] = youtubeAccessToken;
        const res = await fetch(`/api/suggest?q=${encodeURIComponent(clean)}`, {
          signal: ctrl.signal,
          headers,
        });
        if (!res.ok) return;
        const data = (await res.json()) as OnlineSuggestResponse;
        if (!ctrl.signal.aborted) {
          setRemoteItems(data.suggestions ?? []);
        }
      } catch {
        // Silently keep local & history suggestions when offline
      } finally {
        if (!ctrl.signal.aborted) setLoading(false);
      }
    }, 180);

    return () => window.clearTimeout(timer);
  }, [value, youtubeAccessToken]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const suggestions = useMemo(() => {
    const clean = value.trim();
    if (!clean) {
      return searchHistory.slice(0, 5).map<SearchSuggestion>((h) => ({
        id: `hist-${h}`,
        type: 'query',
        label: h,
        subtitle: 'Recent search',
      }));
    }
    return mergeSearchSuggestions(clean, tracks, remoteItems, searchHistory, 8);
  }, [value, tracks, remoteItems, searchHistory]);

  const chooseSuggestion = (s: SearchSuggestion) => {
    setOpen(false);
    setActiveIndex(-1);
    if (s.type === 'song' && s.track) {
      addSearchHistory(s.label);
      if (onSelectTrack) {
        onSelectTrack(s);
      } else if (s.track.onlineProvider) {
        registerOnlineTracks([s.track]);
        playOnlineTrack(s.track, { openPlayer: false });
      } else {
        onChange(s.label);
        onSubmitQuery(s.label);
      }
      return;
    }
    onChange(s.label);
    addSearchHistory(s.label);
    onSubmitQuery(s.label);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      setOpen(true);
      return;
    }
    if (e.key === 'Escape') {
      setOpen(false);
      setActiveIndex(-1);
      return;
    }
    if (e.key === 'ArrowDown' && suggestions.length > 0) {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % suggestions.length);
      return;
    }
    if (e.key === 'ArrowUp' && suggestions.length > 0) {
      e.preventDefault();
      setActiveIndex((prev) => (prev <= 0 ? suggestions.length - 1 : prev - 1));
      return;
    }
    if (e.key === 'Enter') {
      if (open && activeIndex >= 0 && suggestions[activeIndex]) {
        e.preventDefault();
        chooseSuggestion(suggestions[activeIndex]);
      } else {
        setOpen(false);
        setActiveIndex(-1);
      }
    }
  };

  const isHero = variant === 'hero';
  const showDropdown = open && (suggestions.length > 0 || loading);

  return (
    <div ref={containerRef} className="relative flex-1 min-w-0">
      <Search
        className={`w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none ${
          isHero ? 'text-white/60' : 'text-[var(--text-muted)]'
        }`}
      />
      <input
        type="text"
        value={value}
        autoFocus={autoFocus}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
          setActiveIndex(-1);
        }}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        aria-label={ariaLabel}
        aria-autocomplete="list"
        aria-expanded={showDropdown}
        role="combobox"
        className={
          isHero
            ? `w-full pl-10 ${value ? 'pr-10' : 'pr-3'} py-2.5 rounded-xl bg-black/55 backdrop-blur-md border border-white/20 text-left text-sm text-white placeholder:text-white/60 focus:outline-none focus:ring-2 focus:ring-white/60`
            : `w-full pl-10 ${value ? 'pr-10' : 'pr-3'} py-3 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-left text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]`
        }
      />
      {value && (
        <button
          type="button"
          onClick={() => {
            onChange('');
            setRemoteItems([]);
            setActiveIndex(-1);
          }}
          aria-label="Clear search query"
          className={`absolute right-3 top-1/2 -translate-y-1/2 p-1 ${
            isHero ? 'text-white/70 hover:text-white' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
          }`}
        >
          <X className="w-4 h-4" />
        </button>
      )}

      {showDropdown && (
        <div
          role="listbox"
          className="absolute left-0 right-0 top-[calc(100%+6px)] z-50 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-strong)] shadow-2xl overflow-hidden max-h-[340px] overflow-y-auto"
        >
          {loading && suggestions.length === 0 && (
            <div className="px-4 py-3 flex items-center gap-2 text-xs text-[var(--text-muted)]">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent)]" />
              Finding music suggestions…
            </div>
          )}
          {suggestions.map((s, idx) => {
            const highlighted = idx === activeIndex;
            const Icon =
              s.type === 'query'
                ? Clock
                : s.type === 'artist'
                  ? User
                  : s.type === 'genre'
                    ? Disc3
                    : Music2;
            return (
              <button
                key={s.id}
                type="button"
                role="option"
                aria-selected={highlighted}
                onMouseEnter={() => setActiveIndex(idx)}
                onClick={() => chooseSuggestion(s)}
                className={`w-full px-3.5 py-2.5 flex items-center gap-3 text-left transition-colors ${
                  highlighted ? 'bg-[var(--accent-soft)]' : 'hover:bg-[var(--bg-elevated)]'
                }`}
              >
                {s.coverUrl && !brokenCovers[s.coverUrl] ? (
                  <img
                    src={s.coverUrl}
                    alt=""
                    referrerPolicy="no-referrer"
                    onError={() =>
                      setBrokenCovers((prev) =>
                        s.coverUrl ? { ...prev, [s.coverUrl]: true } : prev,
                      )
                    }
                    className="w-9 h-9 rounded-lg object-cover shrink-0 border border-[var(--border-subtle)]"
                  />
                ) : (
                  <div className="w-9 h-9 rounded-lg bg-[var(--bg-elevated)] flex items-center justify-center shrink-0 text-[var(--text-muted)]">
                    <Icon className="w-4 h-4" />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-[var(--text-primary)] truncate">
                    {s.label}
                  </p>
                  {s.subtitle && (
                    <p className="text-xs text-[var(--text-muted)] truncate">{s.subtitle}</p>
                  )}
                </div>
                {s.type === 'song' && s.track?.onlineProvider === 'youtube' ? (
                  <span className="text-[10px] font-medium text-rose-500 shrink-0">
                    YT Full
                  </span>
                ) : s.type === 'song' && s.track?.isFullTrack ? (
                  <span className="text-[10px] font-medium text-emerald-500 shrink-0">
                    Full
                  </span>
                ) : null}
              </button>
            );
          })}
          {loading && suggestions.length > 0 && (
            <div className="px-3.5 py-1.5 border-t border-[var(--border-subtle)] flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
              <Loader2 className="w-3 h-3 animate-spin" />
              Updating suggestions…
            </div>
          )}
        </div>
      )}
    </div>
  );
}
