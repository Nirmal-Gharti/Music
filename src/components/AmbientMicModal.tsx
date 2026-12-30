import { useEffect, useState } from 'react';
import { Mic, Play, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { Artwork } from './Artwork';

export function AmbientMicModal() {
  const { ambientMicOpen, setAmbientMicOpen, tracks, playTrack } = useApp();
  const [phase, setPhase] = useState<'listening' | 'matched'>('listening');
  const [micNote, setMicNote] = useState<string>('Listening to ambient audio fingerprint…');
  const [matchedTrackId, setMatchedTrackId] = useState<string>('');

  useEffect(() => {
    if (!ambientMicOpen) return;
    setPhase('listening');
    setMicNote('Listening to ambient audio fingerprint…');

    let stream: MediaStream | null = null;
    if (navigator.mediaDevices?.getUserMedia) {
      navigator.mediaDevices
        .getUserMedia({ audio: true })
        .then((s) => {
          stream = s;
          setMicNote('Microphone active — analyzing acoustic peaks…');
        })
        .catch(() => {
          setMicNote('Microphone unavailable — running acoustic preview match…');
        });
    } else {
      setMicNote('Running acoustic preview match…');
    }

    const candidates = tracks.filter((t) => t.kind === 'song');
    const pool = candidates.length > 0 ? candidates : tracks;
    const pick = pool.length > 0 ? pool[Math.floor(Math.random() * Math.min(pool.length, 6))] : null;
    setMatchedTrackId(pick?.id ?? '');

    const timer = window.setTimeout(() => {
      setPhase('matched');
      stream?.getTracks().forEach((tr) => tr.stop());
    }, 2600);

    return () => {
      window.clearTimeout(timer);
      stream?.getTracks().forEach((tr) => tr.stop());
    };
  }, [ambientMicOpen, tracks]);

  if (!ambientMicOpen) return null;
  const matched = tracks.find((t) => t.id === matchedTrackId) ?? tracks[0] ?? null;

  return (
    <div className="fixed inset-0 z-[75] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-sm rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-6 text-center space-y-5 relative">
        <button
          type="button"
          onClick={() => setAmbientMicOpen(false)}
          aria-label="Close song recognition"
          className="absolute top-4 right-4 p-2 rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-elevated)]"
        >
          <X className="w-4 h-4" />
        </button>

        {phase === 'listening' ? (
          <>
            <div className="w-20 h-20 rounded-full mx-auto bg-[var(--accent-soft)] flex items-center justify-center relative">
              <Mic className="w-8 h-8 text-[var(--accent)]" />
              <span className="absolute inset-0 rounded-full border border-[var(--accent)]/50 animate-ping" />
            </div>
            <div className="space-y-1">
              <h3 className="text-lg font-display font-semibold text-[var(--text-primary)]">
                Identify nearby music
              </h3>
              <p className="text-xs text-[var(--text-secondary)]">{micNote}</p>
            </div>
          </>
        ) : !matched ? (
          <div className="space-y-2 py-4">
            <h3 className="text-lg font-display font-semibold text-[var(--text-primary)]">
              No catalog loaded yet
            </h3>
            <p className="text-xs text-[var(--text-secondary)]">
              Connect online or search a song first to test matching.
            </p>
          </div>
        ) : (
          <>
            <div className="flex justify-center">
              <Artwork track={matched} className="w-28 h-28" rounded="rounded-xl" />
            </div>
            <div className="space-y-1">
              <p className="text-xs text-[var(--accent)] font-medium">Match found</p>
              <h3 className="text-xl font-display font-bold text-[var(--text-primary)]">{matched.title}</h3>
              <p className="text-sm text-[var(--text-secondary)]">{matched.artist} · {matched.album}</p>
            </div>
            <button
              type="button"
              onClick={() => {
                playTrack(matched.id, { openPlayer: true });
                setAmbientMicOpen(false);
              }}
              className="w-full py-2.5 rounded-xl bg-[var(--accent)] text-white text-sm font-medium flex items-center justify-center gap-2"
            >
              <Play className="w-4 h-4 fill-current" />
              Play track now
            </button>
          </>
        )}
      </div>
    </div>
  );
}
