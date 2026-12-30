import { useState } from 'react';
import { Check, Plus, X } from 'lucide-react';
import { useApp } from '../context/AppContext';

export function PlaylistPickerModal() {
  const {
    playlistPickerTrackId,
    setPlaylistPickerTrackId,
    tracks,
    playlists,
    addTrackToPlaylist,
    createPlaylist,
  } = useApp();

  const [newName, setNewName] = useState('');

  if (!playlistPickerTrackId) return null;
  const track = tracks.find((t) => t.id === playlistPickerTrackId);
  if (!track) return null;

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    createPlaylist(newName, '', track.id);
    setNewName('');
    setPlaylistPickerTrackId(null);
  };

  return (
    <div className="fixed inset-0 z-[75] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-sm rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div className="min-w-0">
            <h3 className="text-base font-display font-semibold text-[var(--text-primary)]">
              Add to playlist
            </h3>
            <p className="text-xs text-[var(--text-muted)] truncate">{track.title} · {track.artist}</p>
          </div>
          <button
            type="button"
            onClick={() => setPlaylistPickerTrackId(null)}
            aria-label="Close playlist picker"
            className="p-2 rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-elevated)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-1 max-h-56 overflow-y-auto">
          {playlists.map((pl) => {
            const exists = pl.trackIds.includes(track.id);
            return (
              <button
                key={pl.id}
                type="button"
                disabled={exists}
                onClick={() => {
                  addTrackToPlaylist(pl.id, track.id);
                  setPlaylistPickerTrackId(null);
                }}
                className="w-full flex items-center justify-between px-3 py-2.5 rounded-lg hover:bg-[var(--bg-elevated)] text-left transition-colors disabled:opacity-60"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[var(--text-primary)] truncate">{pl.name}</p>
                  <p className="text-xs text-[var(--text-muted)] font-mono-num">{pl.trackIds.length} tracks</p>
                </div>
                {exists ? (
                  <Check className="w-4 h-4 text-emerald-500 shrink-0" />
                ) : (
                  <Plus className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                )}
              </button>
            );
          })}
        </div>

        <form onSubmit={handleCreate} className="flex items-center gap-2 pt-3 border-t border-[var(--border-subtle)]">
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="New playlist name…"
            aria-label="New playlist name"
            className="flex-1 min-w-0 px-3 py-2 text-xs rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
          />
          <button
            type="submit"
            disabled={!newName.trim()}
            className="px-3 py-2 rounded-lg bg-[var(--accent)] text-white text-xs font-medium disabled:opacity-40 whitespace-nowrap"
          >
            Create
          </button>
        </form>
      </div>
    </div>
  );
}
