import { useState } from 'react';
import { Copy, LogOut, Pause, Play, Radio, Send, Users } from 'lucide-react';
import { useApp, usePlaybackTime } from '../context/AppContext';
import { Artwork } from './Artwork';
import { formatDuration } from '../utils/analyticsLogic';

export function RoomsView() {
  const {
    room,
    createRoom,
    joinRoom,
    leaveRoom,
    sendRoomChat,
    currentTrack,
    isPlaying,
    togglePlayPause,
    pushToast,
  } = useApp();
  const currentTimeSec = usePlaybackTime();

  const [joinCode, setJoinCode] = useState('');
  const [chatDraft, setChatDraft] = useState('');

  const handleCopyCode = () => {
    if (!room) return;
    navigator.clipboard?.writeText(room.code).catch(() => {});
    pushToast({ text: `Copied room code ${room.code}` });
  };

  const handleSendChat = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatDraft.trim()) return;
    sendRoomChat(chatDraft);
    setChatDraft('');
  };

  return (
    <div className="space-y-8 pb-8">
      <div className="space-y-1">
        <h1 className="text-3xl font-display font-bold tracking-tight text-[var(--text-primary)]">
          Listen Together rooms
        </h1>
        <p className="text-sm text-[var(--text-secondary)]">
          Synchronize playback position, play/pause, and track changes in real time across tabs or remote sessions.
        </p>
      </div>

      {!room?.active ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="p-6 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-4">
            <div className="w-11 h-11 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center">
              <Radio className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <h2 className="text-lg font-display font-semibold text-[var(--text-primary)]">
                Host a listening room
              </h2>
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                Generate a 6-character code. Open a second browser tab with the same code to experience instant BroadcastChannel sync.
              </p>
            </div>
            <button
              type="button"
              onClick={createRoom}
              className="px-5 py-2.5 rounded-xl bg-[var(--accent)] text-white text-sm font-medium hover:opacity-95"
            >
              Create room
            </button>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              joinRoom(joinCode);
            }}
            className="p-6 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-4"
          >
            <div className="w-11 h-11 rounded-xl bg-[var(--bg-elevated)] text-[var(--text-primary)] flex items-center justify-center">
              <Users className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <h2 className="text-lg font-display font-semibold text-[var(--text-primary)]">
                Join with a room code
              </h2>
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                Enter your friend’s active code to lock your queue and playhead to the session.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                placeholder="E.g. A7K9P2"
                maxLength={6}
                aria-label="Room code"
                className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] font-mono-num text-sm uppercase tracking-widest text-[var(--text-primary)]"
              />
              <button
                type="submit"
                disabled={joinCode.trim().length < 4}
                className="px-4 py-2.5 rounded-xl bg-[var(--text-primary)] text-[var(--bg-canvas)] text-sm font-medium disabled:opacity-40 whitespace-nowrap"
              >
                Join
              </button>
            </div>
          </form>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Active Room Controls */}
          <div className="lg:col-span-7 space-y-5">
            <div className="p-5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="text-xs text-[var(--text-muted)]">Active room code</p>
                <div className="flex items-center gap-2.5 mt-1">
                  <span className="text-2xl font-display font-bold font-mono-num tracking-widest text-[var(--text-primary)]">
                    {room.code}
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyCode}
                    aria-label="Copy room code"
                    className="p-1.5 rounded-lg bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  >
                    <Copy className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <button
                type="button"
                onClick={leaveRoom}
                className="px-3.5 py-2 rounded-lg text-xs font-medium text-rose-400 border border-rose-500/30 hover:bg-rose-500/10 flex items-center gap-1.5"
              >
                <LogOut className="w-3.5 h-3.5" />
                Leave room
              </button>
            </div>

            {/* Synced Now Playing Card */}
            {currentTrack && (
              <div className="p-5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex items-center gap-4">
                <Artwork track={currentTrack} className="w-16 h-16" rounded="rounded-xl" />
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="text-xs text-[var(--accent)] font-medium">Synced session playback</p>
                  <p className="text-base font-display font-semibold text-[var(--text-primary)] truncate">
                    {currentTrack.title}
                  </p>
                  <p className="text-xs text-[var(--text-muted)] font-mono-num truncate">
                    {currentTrack.artist} · {formatDuration(currentTimeSec)} / {formatDuration(currentTrack.durationSec)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={togglePlayPause}
                  aria-label={isPlaying ? 'Pause room playback' : 'Play room playback'}
                  className="w-11 h-11 rounded-full bg-[var(--accent)] text-white flex items-center justify-center shrink-0"
                >
                  {isPlaying ? <Pause className="w-5 h-5 fill-current" /> : <Play className="w-5 h-5 fill-current ml-0.5" />}
                </button>
              </div>
            )}

            {/* Participants */}
            <div className="p-5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-3">
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                Connected listeners ({room.participants.length})
              </h3>
              <div className="space-y-2">
                {room.participants.map((p) => (
                  <div key={p.id} className="flex items-center justify-between text-xs py-1">
                    <span className="flex items-center gap-2 text-[var(--text-primary)]">
                      <span
                        className="w-6 h-6 rounded-full inline-flex items-center justify-center text-white font-semibold text-[11px]"
                        style={{ backgroundColor: p.accent }}
                      >
                        {p.name.slice(0, 1)}
                      </span>
                      {p.name}
                    </span>
                    <span className="text-[var(--text-muted)]">{p.isHost ? 'Host' : 'Listener'}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Room Chat */}
          <div className="lg:col-span-5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-5 flex flex-col min-h-[340px]">
            <h3 className="text-sm font-semibold text-[var(--text-primary)] pb-3 border-b border-[var(--border-subtle)]">
              Session chat
            </h3>
            <div className="flex-1 overflow-y-auto py-3 space-y-3 max-h-[300px]">
              {room.messages.map((m) => (
                <div key={m.id} className="space-y-0.5">
                  <p className="text-xs font-medium text-[var(--accent)]">{m.sender}</p>
                  <p className="text-sm text-[var(--text-secondary)]">{m.text}</p>
                </div>
              ))}
            </div>
            <form onSubmit={handleSendChat} className="flex items-center gap-2 pt-3 border-t border-[var(--border-subtle)]">
              <input
                type="text"
                value={chatDraft}
                onChange={(e) => setChatDraft(e.target.value)}
                placeholder="Send a message to the room…"
                aria-label="Room chat message"
                className="flex-1 min-w-0 px-3 py-2 text-xs rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
              />
              <button
                type="submit"
                disabled={!chatDraft.trim()}
                aria-label="Send message"
                className="px-3 py-2 rounded-lg bg-[var(--accent)] text-white disabled:opacity-40"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
