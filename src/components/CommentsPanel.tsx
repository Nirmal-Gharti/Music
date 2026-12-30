import { useState } from 'react';
import { Send, ThumbsDown, ThumbsUp } from 'lucide-react';
import { useApp } from '../context/AppContext';

export function CommentsPanel() {
  const { currentTrack, comments, addComment, voteComment } = useApp();
  const [draft, setDraft] = useState('');

  if (!currentTrack) {
    return (
      <div className="py-12 text-center text-xs text-[var(--text-muted)]">
        Play a song to view or post listening notes.
      </div>
    );
  }

  const list = comments[currentTrack.id] ?? [];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;
    addComment(currentTrack.id, draft);
    setDraft('');
  };

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Community engagement summary including restored dislikes */}
      <div className="flex items-center justify-between pb-3 border-b border-[var(--border-subtle)] text-xs">
        <span className="text-[var(--text-secondary)]">
          Community feedback · {list.length} comments
        </span>
        <div className="flex items-center gap-3 font-mono-num text-[var(--text-primary)]">
          <span className="inline-flex items-center gap-1">
            <ThumbsUp className="w-3.5 h-3.5 text-[var(--accent)]" />
            {currentTrack.likes.toLocaleString()}
          </span>
          <span className="inline-flex items-center gap-1 text-[var(--text-muted)]">
            <ThumbsDown className="w-3.5 h-3.5" />
            {currentTrack.dislikes.toLocaleString()}
          </span>
        </div>
      </div>

      {/* Add local comment */}
      <form onSubmit={handleSubmit} className="flex items-center gap-2 py-3 border-b border-[var(--border-subtle)]">
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Add a note or listening comment…"
          aria-label="Add comment"
          className="flex-1 min-w-0 px-3 py-2 text-xs rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
        />
        <button
          type="submit"
          disabled={!draft.trim()}
          aria-label="Post comment"
          className="px-3 py-2 rounded-lg bg-[var(--accent)] text-white text-xs font-medium disabled:opacity-40 flex items-center gap-1 whitespace-nowrap"
        >
          <Send className="w-3.5 h-3.5" />
          Post
        </button>
      </form>

      <div className="flex-1 overflow-y-auto py-3 space-y-4 pr-1">
        {list.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)] py-8 text-center">
            No comments yet. Share a listening impression above.
          </p>
        ) : (
          list.map((cm) => (
            <div key={cm.id} className="space-y-1.5 pb-3 border-b border-[var(--border-subtle)] last:border-b-0">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-[var(--text-primary)]">
                  {cm.author} <span className="font-normal text-[var(--text-muted)]">{cm.handle}</span>
                </span>
                <span className="text-[var(--text-muted)]">{cm.timestamp}</span>
              </div>
              <p className="text-sm text-[var(--text-secondary)] leading-relaxed">{cm.text}</p>
              <div className="flex items-center gap-4 pt-1 text-xs font-mono-num">
                <button
                  type="button"
                  onClick={() => voteComment(currentTrack.id, cm.id, 'like')}
                  aria-label="Like comment"
                  className={`inline-flex items-center gap-1 transition-colors ${
                    cm.userVote === 'like' ? 'text-[var(--accent)]' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <ThumbsUp className="w-3.5 h-3.5" />
                  {cm.likes}
                </button>
                <button
                  type="button"
                  onClick={() => voteComment(currentTrack.id, cm.id, 'dislike')}
                  aria-label="Dislike comment"
                  className={`inline-flex items-center gap-1 transition-colors ${
                    cm.userVote === 'dislike' ? 'text-rose-400' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <ThumbsDown className="w-3.5 h-3.5" />
                  {cm.dislikes}
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
