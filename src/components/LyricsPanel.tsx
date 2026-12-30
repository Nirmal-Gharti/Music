import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Edit3,
  Globe,
  Minus,
  Plus,
  RefreshCw,
  Search,
  Share2,
  X,
  Check,
} from 'lucide-react';
import { useApp, usePlaybackTime } from '../context/AppContext';
import type { LyricProviderId } from '../types/media';
import { getActiveLyricState, parseLrc, serializeLrc } from '../utils/lyricsEngine';

const PROVIDER_LABELS: Record<LyricProviderId, string> = {
  lrclib: 'LrcLib',
  musixmatch: 'Musixmatch',
  netease: 'NetEase',
  local: 'Custom Local',
};

export function LyricsPanel() {
  const {
    currentTrack,
    seekTo,
    preferences,
    updatePreferences,
    activeLyricProvider,
    setActiveLyricProvider,
    customLyrics,
    liveLyrics,
    isLoadingLyrics,
    searchLyricsForTrack,
    saveCustomLyrics,
    setQuoteModalData,
    pushToast,
  } = useApp();
  const currentTimeSec = usePlaybackTime();

  const [selectingQuote, setSelectingQuote] = useState(false);
  const [selectedIndices, setSelectedIndices] = useState<number[]>([]);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editorDraft, setEditorDraft] = useState('');
  const [manualSearchOpen, setManualSearchOpen] = useState(false);
  const [manualQuery, setManualQuery] = useState('');
  const activeLineRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    setManualQuery('');
    setManualSearchOpen(false);
  }, [currentTrack?.id]);

  const handleManualLyricsSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentTrack) return;
    const q = manualQuery.trim();
    if (!q) {
      void searchLyricsForTrack(currentTrack.id);
      return;
    }
    void searchLyricsForTrack(currentTrack.id, q);
  };

  const doc = useMemo(() => {
    if (!currentTrack) return undefined;
    if (activeLyricProvider === 'local' && customLyrics[currentTrack.id]) {
      return customLyrics[currentTrack.id];
    }
    if (activeLyricProvider === 'lrclib' && liveLyrics[currentTrack.id]) {
      return liveLyrics[currentTrack.id] ?? undefined;
    }
    const direct = currentTrack.lyricsSources?.[activeLyricProvider];
    if (direct) return direct;
    // Automatic fallback across configured provider priority
    for (const pid of preferences.lyricProviderOrder) {
      if (pid === 'local' && customLyrics[currentTrack.id]) {
        return customLyrics[currentTrack.id];
      }
      if (pid === 'lrclib' && liveLyrics[currentTrack.id]) {
        return liveLyrics[currentTrack.id] ?? undefined;
      }
      if (currentTrack.lyricsSources?.[pid]) {
        return currentTrack.lyricsSources[pid];
      }
    }
    return undefined;
  }, [activeLyricProvider, customLyrics, liveLyrics, currentTrack, preferences.lyricProviderOrder]);

  const activeState = useMemo(
    () => getActiveLyricState(doc?.lines ?? [], currentTimeSec, preferences.lyricOffsetMs),
    [doc, currentTimeSec, preferences.lyricOffsetMs]
  );

  useEffect(() => {
    if (!selectingQuote && activeLineRef.current) {
      activeLineRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [activeState.activeIndex, selectingQuote]);

  const toggleQuoteLine = (idx: number) => {
    setSelectedIndices((prev) => {
      if (prev.includes(idx)) return prev.filter((i) => i !== idx);
      if (prev.length >= 4) {
        pushToast({ text: 'Select up to 4 lyric lines for a quote card.' });
        return prev;
      }
      return [...prev, idx].sort((a, b) => a - b);
    });
  };

  const openEditor = () => {
    setEditorDraft(doc ? serializeLrc(doc.lines) : '[00:05.00] Write your first lyric line here\n[00:12.00] Second line synchronized in LRC format');
    setEditorOpen(true);
  };

  const handleSaveEditor = () => {
    if (!currentTrack) return;
    const parsed = parseLrc(editorDraft);
    if (parsed.length === 0) {
      pushToast({ text: 'Add at least one timestamped line like [00:05.00] Lyric text', tone: 'warning' });
      return;
    }
    saveCustomLyrics(currentTrack.id, {
      trackId: currentTrack.id,
      provider: 'local',
      synced: true,
      language: 'en',
      isCustom: true,
      lines: parsed,
    });
    setEditorOpen(false);
  };

  const availableProviders = useMemo(() => {
    const list: LyricProviderId[] = ['lrclib', 'musixmatch', 'netease', 'local'];
    return list;
  }, []);

  if (!currentTrack) {
    return (
      <div className="py-12 text-center text-xs text-[var(--text-muted)]">
        Play a song to load synchronized lyrics.
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Toolbar: Source switcher & controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--border-subtle)]">
        <div className="flex items-center gap-1 overflow-x-auto">
          {availableProviders.map((pid) => {
            const hasDoc = pid === 'local'
              ? Boolean(customLyrics[currentTrack.id])
              : pid === 'lrclib'
                ? Boolean(liveLyrics[currentTrack.id] || currentTrack.lyricsSources?.lrclib)
                : Boolean(currentTrack.lyricsSources?.[pid]);
            const isSelected = activeLyricProvider === pid;
            return (
              <button
                key={pid}
                type="button"
                onClick={() => {
                  setActiveLyricProvider(pid);
                  if (!hasDoc) {
                    pushToast({
                      text: `No ${PROVIDER_LABELS[pid]} lyrics found — showing best fallback.`,
                    });
                  }
                }}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  isSelected
                    ? 'bg-[var(--accent)] text-white'
                    : hasDoc
                      ? 'text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)]'
                      : 'text-[var(--text-muted)] opacity-60 hover:bg-[var(--bg-elevated)]'
                }`}
              >
                {PROVIDER_LABELS[pid]}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setManualSearchOpen((v) => !v)}
            aria-label="Search lyrics manually"
            title="Search lyrics manually"
            className={`p-1.5 rounded-md transition-colors ${
              manualSearchOpen
                ? 'bg-[var(--accent)] text-white'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)]'
            }`}
          >
            <Search className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => updatePreferences({ showRomanization: !preferences.showRomanization })}
            aria-label="Toggle romanization"
            title="Toggle romanization"
            className={`px-2 py-1 text-xs rounded-md transition-colors whitespace-nowrap shrink-0 ${
              preferences.showRomanization
                ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                : 'text-[var(--text-muted)] hover:bg-[var(--bg-elevated)]'
            }`}
          >
            Abc
          </button>
          <button
            type="button"
            onClick={() => updatePreferences({ showTranslation: !preferences.showTranslation })}
            aria-label="Toggle translation"
            title="Toggle translation"
            className={`p-1.5 rounded-md transition-colors ${
              preferences.showTranslation
                ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                : 'text-[var(--text-muted)] hover:bg-[var(--bg-elevated)]'
            }`}
          >
            <Globe className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={openEditor}
            aria-label="Edit custom synced lyrics"
            title="Add or edit LRC lyrics"
            className="p-1.5 rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] transition-colors"
          >
            <Edit3 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              if (selectingQuote && selectedIndices.length > 0 && doc) {
                setQuoteModalData({
                  track: currentTrack,
                  lines: selectedIndices.map((i) => doc.lines[i].text),
                });
                setSelectingQuote(false);
                setSelectedIndices([]);
              } else {
                setSelectingQuote((s) => !s);
                setSelectedIndices([]);
              }
            }}
            aria-label="Create shareable lyric quote card"
            className={`px-2.5 py-1 text-xs font-medium rounded-md flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 ${
              selectingQuote
                ? 'bg-[var(--accent)] text-white'
                : 'bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:opacity-90'
            }`}
          >
            <Share2 className="w-3.5 h-3.5" />
            {selectingQuote
              ? selectedIndices.length > 0
                ? `Export (${selectedIndices.length})`
                : 'Select lines'
              : 'Quote card'}
          </button>
        </div>
      </div>

      {/* Timing Offset Adjuster */}
      <div className="flex items-center justify-between gap-2 py-2 text-xs text-[var(--text-muted)] border-b border-[var(--border-subtle)]">
        <span className="truncate">
          Source: {doc ? PROVIDER_LABELS[doc.provider] : 'Unavailable'}
          {doc?.provider !== activeLyricProvider && doc ? ' (auto-fallback)' : ''}
          {doc?.matchedTitle ? ` · ${doc.matchedTitle}` : ''}
        </span>
        <div className="flex items-center gap-1.5 shrink-0">
          <span>Timing offset</span>
          <button
            type="button"
            onClick={() => updatePreferences({ lyricOffsetMs: Math.max(-10000, preferences.lyricOffsetMs - 200) })}
            aria-label="Shift lyrics earlier by 200ms"
            className="w-6 h-6 rounded flex items-center justify-center bg-[var(--bg-elevated)] hover:opacity-80 text-[var(--text-primary)]"
          >
            <Minus className="w-3 h-3" />
          </button>
          <span className="font-mono-num w-14 text-center text-[var(--text-primary)]">
            {preferences.lyricOffsetMs >= 0 ? `+${preferences.lyricOffsetMs}` : preferences.lyricOffsetMs}ms
          </span>
          <button
            type="button"
            onClick={() => updatePreferences({ lyricOffsetMs: Math.min(10000, preferences.lyricOffsetMs + 200) })}
            aria-label="Shift lyrics later by 200ms"
            className="w-6 h-6 rounded flex items-center justify-center bg-[var(--bg-elevated)] hover:opacity-80 text-[var(--text-primary)]"
          >
            <Plus className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Manual Lyrics Search Bar */}
      {(manualSearchOpen || (!doc && !isLoadingLyrics)) && (
        <form onSubmit={handleManualLyricsSearch} className="flex items-center gap-2 pt-3 pb-1">
          <input
            type="text"
            value={manualQuery}
            onChange={(e) => setManualQuery(e.target.value)}
            placeholder={`Search lyrics (e.g. "${currentTrack.title.split('|')[0].trim()}")`}
            aria-label="Manual lyrics search query"
            className="flex-1 min-w-0 px-3 py-1.5 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
          />
          <button
            type="submit"
            disabled={isLoadingLyrics}
            className="px-3 py-1.5 rounded-lg bg-[var(--accent)] text-white text-xs font-medium disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            Find
          </button>
          <button
            type="button"
            onClick={() => void searchLyricsForTrack(currentTrack.id)}
            disabled={isLoadingLyrics}
            aria-label="Retry automatic lyrics match"
            title="Retry automatic match"
            className="p-1.5 rounded-lg bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-50 shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoadingLyrics ? 'animate-spin' : ''}`} />
          </button>
        </form>
      )}

      {/* Synchronized Word-Level Lyrics Body */}
      <div className="flex-1 overflow-y-auto py-4 space-y-4 pr-1">
        {isLoadingLyrics && !doc ? (
          <div className="py-12 text-center space-y-2">
            <p className="text-sm text-[var(--text-secondary)]">Fetching synchronized lyrics…</p>
            <p className="text-xs text-[var(--text-muted)]">Matching LrcLib live for {currentTrack.title}</p>
          </div>
        ) : !doc || doc.lines.length === 0 ? (
          <div className="py-10 text-center space-y-3">
            <p className="text-sm text-[var(--text-secondary)]">
              No synchronized lyrics matched automatically.
            </p>
            <p className="text-xs text-[var(--text-muted)] max-w-xs mx-auto">
              Try typing just the song title and singer in the search bar above, or paste custom LRC lyrics.
            </p>
            <div className="flex items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => void searchLyricsForTrack(currentTrack.id)}
                className="px-3.5 py-2 text-xs font-medium rounded-lg bg-[var(--bg-elevated)] text-[var(--text-primary)] inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Retry match
              </button>
              <button
                type="button"
                onClick={openEditor}
                className="px-3.5 py-2 text-xs font-medium rounded-lg bg-[var(--accent)] text-white whitespace-nowrap"
              >
                Add custom LRC
              </button>
            </div>
          </div>
        ) : (
          <>
            {activeState.isInterlude && activeState.activeIndex === -1 && (
              <div className="flex items-center gap-2 py-2" aria-label="Instrumental intro">
                {[0, 1, 2].map((dot) => (
                  <span
                    key={dot}
                    className="w-2 h-2 rounded-full bg-[var(--accent)] interlude-dot"
                    style={{ animationDelay: `${dot * 0.24}s` }}
                  />
                ))}
                <span className="text-xs text-[var(--text-muted)] ml-1">Instrumental intro</span>
              </div>
            )}

            {doc.lines.map((line, idx) => {
              const isActive = idx === activeState.activeIndex;
              const isPast = activeState.activeIndex > idx;
              const isQuoteSelected = selectedIndices.includes(idx);

              return (
                <div key={`${line.timeMs}-${idx}`}>
                  <button
                    ref={isActive ? activeLineRef : null}
                    type="button"
                    onClick={() => {
                      if (selectingQuote) {
                        toggleQuoteLine(idx);
                      } else {
                        seekTo(Math.max(0, (line.timeMs - preferences.lyricOffsetMs) / 1000));
                      }
                    }}
                    className={`w-full text-left rounded-lg px-2.5 py-1.5 transition-all duration-150 ${
                      isQuoteSelected
                        ? 'bg-[var(--accent-soft)] ring-1 ring-[var(--accent)]'
                        : 'hover:bg-[var(--bg-elevated)]/60'
                    }`}
                  >
                    <p
                      className={`text-lg sm:text-xl leading-snug font-display transition-colors ${
                        isActive
                          ? 'font-bold text-[var(--text-primary)]'
                          : isPast
                            ? 'font-medium text-[var(--text-secondary)]/85'
                            : 'font-medium text-[var(--text-muted)]'
                      }`}
                    >
                      {isActive && line.words && line.words.length > 0 ? (
                        <span className="inline-flex flex-wrap gap-x-1.5">
                          {line.words.map((w, wi) => {
                            const done = wi < activeState.activeWordIndex;
                            const current = wi === activeState.activeWordIndex;
                            return (
                              <span
                                key={`${w.text}-${wi}`}
                                className="transition-colors duration-100"
                                style={{
                                  color: done || current
                                    ? 'var(--accent)'
                                    : 'var(--text-primary)',
                                  opacity: done ? 1 : current ? 0.96 : 0.72,
                                }}
                              >
                                {w.text}
                              </span>
                            );
                          })}
                        </span>
                      ) : (
                        line.text
                      )}
                    </p>
                    {preferences.showRomanization && line.romanization && (
                      <p className="text-xs text-[var(--text-muted)] mt-1">{line.romanization}</p>
                    )}
                    {preferences.showTranslation && line.translation && (
                      <p className="text-sm text-[var(--text-secondary)] mt-0.5 italic">{line.translation}</p>
                    )}
                  </button>

                  {isActive && activeState.isInterlude && (
                    <div className="flex items-center gap-2 px-3 pt-3" aria-label="Instrumental break">
                      {[0, 1, 2].map((dot) => (
                        <span
                          key={dot}
                          className="w-2 h-2 rounded-full bg-[var(--accent)] interlude-dot"
                          style={{ animationDelay: `${dot * 0.25}s` }}
                        />
                      ))}
                      <div className="h-1 flex-1 max-w-[140px] rounded-full bg-[var(--border-strong)] overflow-hidden ml-2">
                        <div
                          className="h-full bg-[var(--accent)] transition-all duration-200"
                          style={{ width: `${Math.round(activeState.interludeProgress * 100)}%` }}
                        />
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </>
        )}
      </div>

      {/* Custom LRC Editor Overlay */}
      {editorOpen && (
        <div className="fixed inset-0 z-[70] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-display font-semibold text-[var(--text-primary)]">
                Custom synced lyrics
              </h3>
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                aria-label="Close lyric editor"
                className="p-2 rounded-lg hover:bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              Enter LRC timestamps like <span className="font-mono-num">[00:12.50] Your line here</span>. Saved privately on this device.
            </p>
            <textarea
              value={editorDraft}
              onChange={(e) => setEditorDraft(e.target.value)}
              rows={9}
              aria-label="LRC lyrics text"
              className="w-full rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] p-3 text-sm font-mono-num text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="px-4 py-2 text-xs font-medium rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveEditor}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-[var(--accent)] text-white flex items-center gap-1.5"
              >
                <Check className="w-3.5 h-3.5" />
                Save lyrics
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
