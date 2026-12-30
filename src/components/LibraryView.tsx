import { useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Cloud,
  Download,
  FolderOpen,
  FolderPlus,
  Heart,
  Link2,
  Pin,
  Play,
  Plus,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { TrackRow } from './TrackRow';
import { formatBytes } from '../utils/analyticsLogic';

type LibrarySection = 'playlists' | 'liked' | 'artists' | 'local' | 'history';

export function LibraryView() {
  const {
    tracks,
    localTracks,
    cloudTracks,
    importLocalFiles,
    removeLocalTrack,
    addPersonalCloudTrack,
    removePersonalCloudTrack,
    likedTrackIds,
    followedArtists,
    toggleFollowArtist,
    playlists,
    createPlaylist,
    deletePlaylist,
    removeTrackFromPlaylist,
    reorderPlaylistTrack,
    downloadPlaylist,
    pinnedIds,
    togglePin,
    playTrack,
    listeningHistory,
  } = useApp();

  const [section, setSection] = useState<LibrarySection>('playlists');
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(playlists[0]?.id ?? null);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [newPlaylistDesc, setNewPlaylistDesc] = useState('');
  const [creating, setCreating] = useState(false);
  const [cloudUrl, setCloudUrl] = useState('');
  const [cloudTitle, setCloudTitle] = useState('');
  const [cloudArtist, setCloudArtist] = useState('');
  const [cloudError, setCloudError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);

  const selectedPlaylist = playlists.find((p) => p.id === selectedPlaylistId) ?? playlists[0] ?? null;
  const likedTracks = likedTrackIds
    .map((id) => tracks.find((t) => t.id === id))
    .filter((t): t is NonNullable<typeof t> => Boolean(t));

  const uniqueArtists = Array.from(new Set(tracks.filter((t) => t.kind !== 'podcast').map((t) => t.artist)));

  const handleAddCloudSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setCloudError(null);
    const res = addPersonalCloudTrack(cloudUrl, {
      title: cloudTitle || undefined,
      artist: cloudArtist || undefined,
    });
    if (!res.ok) {
      setCloudError(res.error ?? 'Could not add personal cloud URL.');
      return;
    }
    setCloudUrl('');
    setCloudTitle('');
    setCloudArtist('');
    setSection('local');
  };

  const handleCreatePlaylist = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPlaylistName.trim()) return;
    const created = createPlaylist(newPlaylistName, newPlaylistDesc);
    setSelectedPlaylistId(created.id);
    setNewPlaylistName('');
    setNewPlaylistDesc('');
    setCreating(false);
  };

  return (
    <div className="space-y-7 pb-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-display font-bold tracking-tight text-[var(--text-primary)]">
            Library
          </h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1">
            Playlists, liked songs, followed artists, local device music, and listening history.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="audio/*,.mp3,.m4a,.flac,.wav,.ogg,.aac,.opus"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files) {
                importLocalFiles(e.target.files);
                setSection('local');
                e.target.value = '';
              }
            }}
          />
          <input
            ref={folderInputRef}
            type="file"
            accept="audio/*,.mp3,.m4a,.flac,.wav,.ogg,.aac,.opus"
            multiple
            {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
            className="hidden"
            onChange={(e) => {
              if (e.target.files) {
                importLocalFiles(e.target.files);
                setSection('local');
                e.target.value = '';
              }
            }}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="px-3.5 py-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] flex items-center gap-1.5 whitespace-nowrap"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            Import files
          </button>
          <button
            type="button"
            onClick={() => folderInputRef.current?.click()}
            className="px-3.5 py-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] flex items-center gap-1.5 whitespace-nowrap"
          >
            <FolderPlus className="w-3.5 h-3.5" />
            Import folder
          </button>
          <button
            type="button"
            onClick={() => {
              setSection('playlists');
              setCreating(true);
            }}
            className="px-3.5 py-2 rounded-lg bg-[var(--accent)] text-white text-xs font-medium flex items-center gap-1.5 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            New playlist
          </button>
        </div>
      </div>

      {/* Section Tabs */}
      <div className="flex items-center gap-1 p-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] overflow-x-auto w-fit max-w-full">
        {([
          { id: 'playlists', label: `Playlists (${playlists.length})` },
          { id: 'liked', label: `Liked (${likedTracks.length})` },
          { id: 'artists', label: `Artists (${followedArtists.length})` },
          { id: 'local', label: `Local & Cloud (${localTracks.length + cloudTracks.length})` },
          { id: 'history', label: 'History' },
        ] as const).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setSection(tab.id)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              section === tab.id
                ? 'bg-[var(--accent)] text-white'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Create Playlist Form */}
      {creating && section === 'playlists' && (
        <form
          onSubmit={handleCreatePlaylist}
          className="p-5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-3 max-w-lg"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">Create custom playlist</h3>
            <button
              type="button"
              onClick={() => setCreating(false)}
              aria-label="Cancel creating playlist"
              className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <input
            type="text"
            value={newPlaylistName}
            onChange={(e) => setNewPlaylistName(e.target.value)}
            placeholder="Playlist name (e.g., Late Night Synths)"
            aria-label="Playlist name"
            className="w-full px-3 py-2 text-sm rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
          />
          <input
            type="text"
            value={newPlaylistDesc}
            onChange={(e) => setNewPlaylistDesc(e.target.value)}
            placeholder="Short description (optional)"
            aria-label="Playlist description"
            className="w-full px-3 py-2 text-sm rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setCreating(false)}
              className="px-3 py-1.5 text-xs text-[var(--text-secondary)] rounded-lg hover:bg-[var(--bg-elevated)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!newPlaylistName.trim()}
              className="px-4 py-1.5 text-xs font-medium bg-[var(--accent)] text-white rounded-lg disabled:opacity-40"
            >
              Create playlist
            </button>
          </div>
        </form>
      )}

      {/* Playlists View */}
      {section === 'playlists' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-4 space-y-2">
            {playlists.map((pl) => {
              const isSelected = selectedPlaylist?.id === pl.id;
              const isPinned = pinnedIds.includes(pl.id);
              return (
                <button
                  key={pl.id}
                  type="button"
                  onClick={() => setSelectedPlaylistId(pl.id)}
                  className={`w-full flex items-center gap-3 p-3 rounded-xl border text-left transition-colors ${
                    isSelected
                      ? 'bg-[var(--accent-soft)] border-[var(--accent)]/50'
                      : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <div
                    className="w-11 h-11 rounded-lg shrink-0 flex items-center justify-center text-white font-display font-bold"
                    style={{ background: `linear-gradient(135deg, ${pl.coverAccent}, #0f172a)` }}
                  >
                    {pl.name.slice(0, 1)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-[var(--text-primary)] truncate">
                      {pl.name}
                      {isPinned ? ' · Pinned' : ''}
                    </p>
                    <p className="text-xs text-[var(--text-muted)] font-mono-num">
                      {pl.trackIds.length} tracks
                    </p>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="lg:col-span-8 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-5 space-y-4">
            {!selectedPlaylist ? (
              <p className="text-sm text-[var(--text-muted)] py-8 text-center">
                Create a playlist to start organizing tracks.
              </p>
            ) : (
              <>
                <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-[var(--border-subtle)]">
                  <div>
                    <h2 className="text-xl font-display font-bold text-[var(--text-primary)]">
                      {selectedPlaylist.name}
                    </h2>
                    <p className="text-xs text-[var(--text-secondary)] mt-1">
                      {selectedPlaylist.description || 'Custom local-first playlist'} · {selectedPlaylist.trackIds.length} tracks
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {selectedPlaylist.trackIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => playTrack(selectedPlaylist.trackIds[0], { queue: selectedPlaylist.trackIds })}
                        className="px-3 py-1.5 rounded-lg bg-[var(--accent)] text-white text-xs font-medium flex items-center gap-1.5"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                        Play
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => downloadPlaylist(selectedPlaylist.id)}
                      aria-label={`Download playlist ${selectedPlaylist.name}`}
                      title="Download playlist offline"
                      className="p-2 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)]"
                    >
                      <Download className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => togglePin(selectedPlaylist.id)}
                      aria-label="Pin playlist"
                      className={`p-2 rounded-lg ${
                        pinnedIds.includes(selectedPlaylist.id)
                          ? 'text-[var(--accent)] bg-[var(--accent-soft)]'
                          : 'text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)]'
                      }`}
                    >
                      <Pin className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => deletePlaylist(selectedPlaylist.id)}
                      aria-label={`Delete playlist ${selectedPlaylist.name}`}
                      className="p-2 rounded-lg text-[var(--text-muted)] hover:text-rose-400 hover:bg-[var(--bg-elevated)]"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {selectedPlaylist.trackIds.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)] py-8 text-center">
                    This playlist is empty. Click “+” on any track to add it here.
                  </p>
                ) : (
                  <div className="space-y-1">
                    {selectedPlaylist.trackIds.map((tid, idx) => {
                      const track = tracks.find((t) => t.id === tid);
                      if (!track) return null;
                      return (
                        <div key={`${tid}-${idx}`} className="flex items-center gap-1">
                          <div className="flex-1 min-w-0">
                            <TrackRow track={track} index={idx} showIndex />
                          </div>
                          <div className="flex items-center shrink-0">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => reorderPlaylistTrack(selectedPlaylist.id, idx, idx - 1)}
                              aria-label={`Move ${track.title} up in playlist`}
                              className="p-1.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] disabled:opacity-25"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === selectedPlaylist.trackIds.length - 1}
                              onClick={() => reorderPlaylistTrack(selectedPlaylist.id, idx, idx + 1)}
                              aria-label={`Move ${track.title} down in playlist`}
                              className="p-1.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] disabled:opacity-25"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => removeTrackFromPlaylist(selectedPlaylist.id, tid)}
                              aria-label={`Remove ${track.title} from playlist`}
                              className="p-1.5 text-[var(--text-muted)] hover:text-rose-400"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* Liked Songs */}
      {section === 'liked' && (
        <div className="space-y-3">
          {likedTracks.length === 0 ? (
            <div className="py-12 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-center space-y-2">
              <Heart className="w-6 h-6 text-[var(--text-muted)] mx-auto" />
              <p className="text-sm text-[var(--text-primary)]">No liked songs yet</p>
              <p className="text-xs text-[var(--text-muted)]">Tap the heart icon on any track to save it here.</p>
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)] border-t border-b border-[var(--border-subtle)]">
              {likedTracks.map((t, idx) => (
                <TrackRow key={t.id} track={t} index={idx} showIndex />
              ))}
            </div>
          )}
        </div>
      )}

      {/* Followed Artists */}
      {section === 'artists' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {uniqueArtists.map((artist) => {
            const isFollowing = followedArtists.includes(artist);
            const count = tracks.filter((t) => t.artist === artist).length;
            return (
              <div
                key={artist}
                className="flex items-center justify-between gap-3 p-4 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[var(--text-primary)] truncate">{artist}</p>
                  <p className="text-xs text-[var(--text-muted)] font-mono-num">
                    {count} {count === 1 ? 'release' : 'releases'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => toggleFollowArtist(artist)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1 whitespace-nowrap ${
                    isFollowing
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {isFollowing && <UserCheck className="w-3.5 h-3.5" />}
                  {isFollowing ? 'Following' : 'Follow'}
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Unified Local ID3 Files & Personal Cloud Storage */}
      {section === 'local' && (
        <div className="space-y-6">
          {/* Personal Cloud Audio Link Importer */}
          <form
            onSubmit={handleAddCloudSubmit}
            className="p-5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-3"
          >
            <div className="flex items-center gap-2">
              <Cloud className="w-4 h-4 text-sky-400 shrink-0" />
              <h3 className="text-sm font-display font-semibold text-[var(--text-primary)]">
                Add personal cloud audio track
              </h3>
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              Paste a direct <code className="text-[var(--text-primary)]">https://</code> audio file link from Nextcloud, WebDAV, or your own storage to mix it alongside streamed and local tracks with automatic LRCLIB synced lyrics and 10-band EQ.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
              <div className="md:col-span-6 relative">
                <Link2 className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="url"
                  value={cloudUrl}
                  onChange={(e) => setCloudUrl(e.target.value)}
                  placeholder="https://cloud.example.com/music/track.mp3"
                  aria-label="Personal cloud HTTPS audio URL"
                  className="w-full pl-8 pr-3 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]"
                />
              </div>
              <input
                type="text"
                value={cloudTitle}
                onChange={(e) => setCloudTitle(e.target.value)}
                placeholder="Track title (optional)"
                aria-label="Cloud track title"
                className="md:col-span-2 px-3 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]"
              />
              <input
                type="text"
                value={cloudArtist}
                onChange={(e) => setCloudArtist(e.target.value)}
                placeholder="Artist (optional)"
                aria-label="Cloud track artist"
                className="md:col-span-2 px-3 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]"
              />
              <button
                type="submit"
                className="md:col-span-2 px-3.5 py-2 rounded-lg bg-[var(--accent)] text-white text-xs font-medium hover:opacity-95 whitespace-nowrap"
              >
                Add cloud link
              </button>
            </div>
            {cloudError && <p className="text-xs text-rose-400">{cloudError}</p>}
          </form>

          {localTracks.length === 0 && cloudTracks.length === 0 ? (
            <div className="py-12 px-6 rounded-2xl bg-[var(--bg-surface)] border border-dashed border-[var(--border-strong)] text-center space-y-3">
              <FolderOpen className="w-7 h-7 text-[var(--accent)] mx-auto" />
              <h3 className="text-base font-display font-semibold text-[var(--text-primary)]">
                Unified local &amp; personal cloud library
              </h3>
              <p className="text-xs text-[var(--text-secondary)] max-w-lg mx-auto">
                Load MP3, FLAC, M4A, WAV, or OGG files or entire folders from your phone or SD card. Cadence extracts ID3 title, artist, album &amp; embedded cover art automatically and pairs tracks with LRCLIB synced lyrics and Studio EQ.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-4 py-2 rounded-lg bg-[var(--accent)] text-white text-xs font-medium"
                >
                  Choose audio files
                </button>
                <button
                  type="button"
                  onClick={() => folderInputRef.current?.click()}
                  className="px-4 py-2 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)] text-xs font-medium"
                >
                  Choose music folder
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {localTracks.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    Local device tracks ({localTracks.length})
                  </h3>
                  {localTracks.map((t) => (
                    <div key={t.id} className="flex items-center gap-2">
                      <div className="flex-1 min-w-0">
                        <TrackRow track={t} />
                      </div>
                      <span className="text-xs font-mono-num text-[var(--text-muted)] shrink-0">
                        {formatBytes(t.localFileSizeBytes ?? 0)}
                      </span>
                      <button
                        type="button"
                        onClick={() => removeLocalTrack(t.id)}
                        aria-label={`Remove local file ${t.title}`}
                        className="p-2 rounded-lg text-[var(--text-muted)] hover:text-rose-400"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {cloudTracks.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    Personal cloud tracks ({cloudTracks.length})
                  </h3>
                  {cloudTracks.map((t) => (
                    <div key={t.id} className="flex items-center gap-2">
                      <div className="flex-1 min-w-0">
                        <TrackRow track={t} />
                      </div>
                      <button
                        type="button"
                        onClick={() => removePersonalCloudTrack(t.id)}
                        aria-label={`Remove personal cloud track ${t.title}`}
                        className="p-2 rounded-lg text-[var(--text-muted)] hover:text-rose-400"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Play History */}
      {section === 'history' && (
        <div className="divide-y divide-[var(--border-subtle)] border-t border-b border-[var(--border-subtle)]">
          {listeningHistory.slice(0, 20).map((ev) => {
            const track = tracks.find((t) => t.id === ev.trackId);
            if (!track) return null;
            return (
              <div key={ev.id} className="flex items-center justify-between gap-4 py-3">
                <button
                  type="button"
                  onClick={() => playTrack(track.id)}
                  className="text-left min-w-0 flex-1 hover:text-[var(--accent)]"
                >
                  <p className="text-sm font-medium text-[var(--text-primary)] truncate">{track.title}</p>
                  <p className="text-xs text-[var(--text-muted)] truncate">
                    {track.artist} · {ev.genre}
                  </p>
                </button>
                <span className="text-xs font-mono-num text-[var(--text-muted)] shrink-0">
                  {new Date(ev.timestamp).toLocaleDateString()}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
