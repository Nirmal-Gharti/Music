import { useEffect, useState } from 'react';
import { Download, Loader2, Lock, LogIn, ShieldCheck, X, Youtube } from 'lucide-react';
import { useApp } from '../context/AppContext';

export function SignInModal() {
  const {
    signInModalOpen,
    signInModalReason,
    closeSignInModal,
    authUser,
    signInGoogle,
    youtubeConnected,
    youtubeConfigured,
  } = useApp();

  const [busy, setBusy] = useState<'standard' | 'youtube' | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!signInModalOpen) {
      setError(null);
      setBusy(null);
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeSignInModal();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [signInModalOpen, closeSignInModal]);

  if (!signInModalOpen) return null;

  const handleSignIn = async (withYouTube: boolean) => {
    setError(null);
    setBusy(withYouTube ? 'youtube' : 'standard');
    try {
      const ok = await signInGoogle({ includeYouTubeScope: withYouTube, selectAccount: true });
      if (ok) closeSignInModal();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Google sign-in was cancelled or blocked by the browser popup blocker.'
      );
    } finally {
      setBusy(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[80] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Sign in to Cadence"
      onClick={closeSignInModal}
    >
      <div
        className="w-full max-w-md rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-strong)] shadow-2xl p-6 space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
              {signInModalReason === 'download' ? (
                <Lock className="w-5 h-5" />
              ) : signInModalReason === 'youtube' ? (
                <Youtube className="w-5 h-5" />
              ) : (
                <LogIn className="w-5 h-5" />
              )}
            </div>
            <div>
              <h2 className="text-lg font-display font-bold text-[var(--text-primary)]">
                {signInModalReason === 'download'
                  ? 'Sign in to download offline'
                  : signInModalReason === 'youtube'
                    ? 'Connect YouTube Music'
                    : authUser
                      ? 'Switch Google account'
                      : 'Optional sign-in'}
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                {signInModalReason === 'download'
                  ? 'Offline downloads require a signed-in account.'
                  : 'Listen free on this device, or sign in anytime.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeSignInModal}
            aria-label="Close sign in dialog"
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-2.5 text-xs text-[var(--text-secondary)]">
          <div className="flex items-start gap-2.5 p-3 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
            <Download className="w-4 h-4 text-[var(--accent)] shrink-0 mt-0.5" />
            <span>
              <strong className="text-[var(--text-primary)]">Signed in:</strong> Save full-length songs offline on your device and keep your account profile ready to switch anytime.
            </span>
          </div>
          <div className="flex items-start gap-2.5 p-3 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
            <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
            <span>
              <strong className="text-[var(--text-primary)]">Without sign-in:</strong> You can still browse, search, play full online songs, use synced lyrics, EQ, and playlists locally — downloads stay locked.
            </span>
          </div>
        </div>

        {error && (
          <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/30 rounded-lg px-3 py-2">
            {error}
          </p>
        )}

        <div className="space-y-2.5">
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void handleSignIn(false)}
            className="w-full py-2.5 px-4 rounded-xl bg-[var(--accent)] text-white text-sm font-semibold flex items-center justify-center gap-2 hover:opacity-95 disabled:opacity-60"
          >
            {busy === 'standard' ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <LogIn className="w-4 h-4" />
            )}
            {authUser ? 'Switch Google account' : 'Sign in with Google'}
          </button>

          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void handleSignIn(true)}
            className="w-full py-2.5 px-4 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)] text-xs font-semibold flex items-center justify-center gap-2 hover:border-[var(--border-strong)] disabled:opacity-60"
          >
            {busy === 'youtube' ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Youtube className="w-4 h-4 text-rose-500" />
            )}
            {youtubeConnected
              ? 'Reconnect Google + YouTube Music'
              : 'Sign in & connect YouTube Music catalog'}
          </button>

          {!youtubeConfigured && (
            <p className="text-[11px] text-[var(--text-muted)] text-center leading-relaxed">
              Note: Connecting YouTube Music requires the YouTube Data API v3 to be enabled on the project&apos;s Google Cloud console (or a server <code className="font-mono">YOUTUBE_API_KEY</code>).
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
