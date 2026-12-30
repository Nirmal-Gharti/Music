import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Layers,
  LogIn,
  LogOut,
  RotateCcw,
  Upload,
  Users,
  Youtube,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { MODULAR_SOURCES, type ServerSourcesStatus } from '../sources/sourceRegistry';
import type { SegmentCategory, SkipAction, ThemeMode } from '../types/media';

const SEGMENT_LABELS: Record<SegmentCategory, string> = {
  intro: 'Musical intros',
  sponsor: 'Sponsor reads',
  outro: 'End outros & credits',
  silence: 'Dead air & silences',
  talking: 'Talking / radio chatter',
};

export function SettingsView() {
  const {
    preferences,
    updatePreferences,
    authUser,
    openSignInModal,
    signOutAccount,
    youtubeConnected,
    youtubeConfigured,
    youtubeStatusReason,
    exportBackupJson,
    importBackupJson,
    resetAllData,
    pushToast,
  } = useApp();

  const fileRef = useRef<HTMLInputElement | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [sourcesStatus, setSourcesStatus] = useState<ServerSourcesStatus | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/sources/status')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: ServerSourcesStatus | null) => {
        if (active && data) setSourcesStatus(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const handleExport = () => {
    const json = exportBackupJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cadence-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast({ text: 'Exported library and preferences backup', tone: 'success' });
  };

  const handleImportFile = (file: File) => {
    setImportError(null);
    const reader = new FileReader();
    reader.onload = () => {
      const res = importBackupJson(String(reader.result ?? ''));
      if (!res.ok) setImportError(res.error ?? 'Failed to import backup.');
    };
    reader.readAsText(file);
  };

  return (
    <div className="space-y-8 pb-8 max-w-4xl">
      <div className="space-y-1">
        <h1 className="text-3xl font-display font-bold tracking-tight text-[var(--text-primary)]">
          Preferences &amp; account
        </h1>
        <p className="text-sm text-[var(--text-secondary)]">
          Manage your optional Google sign-in, YouTube Music connection, appearance, audio quality, segment skipping, and backups.
        </p>
      </div>

      {/* Real Google Account & YouTube Music Connection */}
      <section className="p-6 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-base font-display font-semibold text-[var(--text-primary)]">
              Account &amp; YouTube Music
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              {authUser
                ? 'Signed in — offline downloads are unlocked on this device.'
                : 'Listening on this device without signing in. Sign in with Google to unlock offline downloads.'}
            </p>
          </div>
          {authUser && (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-500">
              <CheckCircle2 className="w-4 h-4" />
              Downloads unlocked
            </span>
          )}
        </div>

        {authUser ? (
          <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
            <div className="flex items-center gap-3 min-w-0">
              {authUser.photoURL ? (
                <img
                  src={authUser.photoURL}
                  alt={authUser.displayName}
                  referrerPolicy="no-referrer"
                  className="w-10 h-10 rounded-full object-cover shrink-0 border border-[var(--border-subtle)]"
                />
              ) : (
                <div className="w-10 h-10 rounded-full bg-[var(--accent)] text-white flex items-center justify-center font-bold shrink-0">
                  {authUser.displayName.slice(0, 1).toUpperCase()}
                </div>
              )}
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[var(--text-primary)] truncate">
                  {authUser.displayName}
                </p>
                <p className="text-xs text-[var(--text-muted)] truncate">{authUser.email}</p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => openSignInModal('account')}
                className="px-3 py-1.5 rounded-lg bg-[var(--bg-elevated)] text-[var(--text-primary)] text-xs font-medium flex items-center gap-1.5"
              >
                <Users className="w-3.5 h-3.5" />
                Switch account
              </button>
              <button
                type="button"
                onClick={() => openSignInModal('youtube')}
                className="px-3 py-1.5 rounded-lg bg-[var(--bg-elevated)] text-[var(--text-primary)] text-xs font-medium flex items-center gap-1.5"
              >
                <Youtube className="w-3.5 h-3.5 text-rose-500" />
                {youtubeConnected ? 'Reconnect YouTube' : 'Connect YouTube Music'}
              </button>
              <button
                type="button"
                onClick={() => void signOutAccount()}
                className="px-3 py-1.5 rounded-lg border border-rose-500/30 text-rose-400 hover:bg-rose-500/10 text-xs font-medium flex items-center gap-1.5"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign out
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => openSignInModal('account')}
              className="px-4 py-2 rounded-xl bg-[var(--accent)] text-white text-xs font-semibold flex items-center gap-2 hover:opacity-95"
            >
              <LogIn className="w-4 h-4" />
              Sign in with Google
            </button>
            <button
              type="button"
              onClick={() => openSignInModal('youtube')}
              className="px-4 py-2 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)] text-xs font-medium flex items-center gap-2"
            >
              <Youtube className="w-4 h-4 text-rose-500" />
              Connect YouTube Music
            </button>
          </div>
        )}

        <div className="space-y-3 pt-2 border-t border-[var(--border-subtle)]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-[var(--accent)]" />
              Player Core + Modular Sources ({MODULAR_SOURCES.length} adapters)
            </h3>
            <span className="text-[11px] text-[var(--text-muted)] whitespace-nowrap">
              Lyrics: LRCLIB {sourcesStatus?.lrclib.configured !== false ? 'active' : 'checking'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {MODULAR_SOURCES.map((src) => {
              let liveBadge = src.defaultStatusText;
              let isHealthy = true;

              if (src.id === 'google') {
                isHealthy = sourcesStatus ? Boolean(sourcesStatus.google?.configured) : true;
                liveBadge = isHealthy ? 'Ready · Direct web play' : 'Needs GEMINI_API_KEY';
              } else if (src.id === 'youtube') {
                isHealthy = youtubeConfigured || Boolean(sourcesStatus?.youtube.configured);
                liveBadge = isHealthy ? 'Ready · Visible 16:9 embed' : 'Needs YouTube API key or OAuth';
              } else if (src.id === 'audius') {
                liveBadge = sourcesStatus?.audius.configured
                  ? 'Connected (API key active)'
                  : 'Public mode · checks license';
              } else if (src.id === 'jamendo') {
                liveBadge = sourcesStatus?.jamendo.configured
                  ? 'Direct API v3 + Archive CC'
                  : 'Archive CC mirror active';
              } else if (src.id === 'soundcloud') {
                isHealthy = Boolean(sourcesStatus?.soundcloud.configured);
                liveBadge = isHealthy ? 'Official API connected' : 'Optional API token';
              }

              return (
                <div
                  key={src.id}
                  className="p-3 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-1.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
                    <span className="text-xs font-semibold text-[var(--text-primary)]">
                      {src.name}
                    </span>
                    <span
                      className={`text-[10px] font-medium whitespace-nowrap ${
                        isHealthy ? 'text-emerald-500' : 'text-amber-400'
                      }`}
                    >
                      {liveBadge}
                    </span>
                  </div>
                  <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
                    {src.tagline}
                  </p>
                </div>
              );
            })}
          </div>
          {!youtubeConfigured && youtubeStatusReason && (
            <p className="text-xs text-amber-400">{youtubeStatusReason}</p>
          )}
        </div>
      </section>

      {/* Appearance & Themes */}
      <section className="p-6 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-4">
        <h2 className="text-base font-display font-semibold text-[var(--text-primary)]">
          Theme &amp; player style
        </h2>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {([
            { id: 'oled', label: 'OLED Pure Black' },
            { id: 'dark', label: 'Dark Slate' },
            { id: 'light', label: 'Light' },
            { id: 'system', label: 'System' },
          ] as Array<{ id: ThemeMode; label: string }>).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => updatePreferences({ theme: t.id })}
              className={`px-3 py-2.5 rounded-xl border text-xs font-medium transition-colors ${
                preferences.theme === t.id
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-6 pt-2 text-xs text-[var(--text-secondary)]">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={preferences.canvasBackground}
              onChange={(e) => updatePreferences({ canvasBackground: e.target.checked })}
              className="accent-[var(--accent)]"
            />
            Ambient artwork glow backdrop
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={preferences.autoContinueRadio}
              onChange={(e) => updatePreferences({ autoContinueRadio: e.target.checked })}
              className="accent-[var(--accent)]"
            />
            Auto-play similar music when queue ends
          </label>
        </div>
      </section>

      {/* Sponsor / Non-Music Segment Skipping Rules */}
      <section className="p-6 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-4">
        <div>
          <h2 className="text-base font-display font-semibold text-[var(--text-primary)]">
            Automatic segment skipping
          </h2>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            Choose whether each non-musical category skips silently, notifies with an Undo toast, or plays normally.
          </p>
        </div>
        <div className="divide-y divide-[var(--border-subtle)]">
          {(Object.keys(SEGMENT_LABELS) as SegmentCategory[]).map((cat) => (
            <div key={cat} className="flex items-center justify-between gap-4 py-3">
              <span className="text-sm text-[var(--text-primary)]">{SEGMENT_LABELS[cat]}</span>
              <select
                value={preferences.skipRules[cat]}
                aria-label={`Skip rule for ${SEGMENT_LABELS[cat]}`}
                onChange={(e) =>
                  updatePreferences({
                    skipRules: { ...preferences.skipRules, [cat]: e.target.value as SkipAction },
                  })
                }
                className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]"
              >
                <option value="skip">Auto-skip</option>
                <option value="notify">Notify &amp; offer skip</option>
                <option value="ignore">Ignore</option>
              </select>
            </div>
          ))}
        </div>
      </section>

      {/* Audio Quality & Routing */}
      <section className="p-6 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-4">
        <h2 className="text-base font-display font-semibold text-[var(--text-primary)]">
          Audio quality &amp; network routing
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <label className="space-y-1.5 block">
            <span className="text-[var(--text-secondary)]">Audio streaming quality</span>
            <select
              value={preferences.audioQuality}
              onChange={(e) =>
                updatePreferences({
                  audioQuality: e.target.value as 'low' | 'normal' | 'high' | 'lossless',
                })
              }
              className="w-full px-3 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
            >
              <option value="low">Low (64 kbps)</option>
              <option value="normal">Normal (128 kbps)</option>
              <option value="high">High (256 kbps)</option>
              <option value="lossless">Lossless (FLAC)</option>
            </select>
          </label>
          <label className="space-y-1.5 block">
            <span className="text-[var(--text-secondary)]">Proxy / routing mode</span>
            <select
              value={preferences.proxyMode}
              onChange={(e) =>
                updatePreferences({
                  proxyMode: e.target.value as 'direct' | 'system' | 'custom',
                })
              }
              className="w-full px-3 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
            >
              <option value="direct">Direct connection</option>
              <option value="system">System proxy</option>
              <option value="custom">Custom endpoint</option>
            </select>
          </label>
        </div>

        <label className="flex items-center gap-2 pt-1 text-xs text-[var(--text-secondary)] cursor-pointer">
          <input
            type="checkbox"
            checked={preferences.fallbackEnabled}
            onChange={(e) => updatePreferences({ fallbackEnabled: e.target.checked })}
            className="accent-[var(--accent)]"
          />
          Automatic provider failover on error
        </label>
      </section>

      {/* Backup, Restore & Reset */}
      <section className="p-6 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-4">
        <div>
          <h2 className="text-base font-display font-semibold text-[var(--text-primary)]">
            Backup &amp; restore
          </h2>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            Export your entire library, custom playlists, EQ presets, lyrics, and settings as a portable JSON file.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleExport}
            className="px-4 py-2 rounded-lg bg-[var(--accent)] text-white text-xs font-medium flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            Export JSON backup
          </button>

          <input
            ref={fileRef}
            type="file"
            accept="application/json"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) handleImportFile(file);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="px-4 py-2 rounded-lg bg-[var(--bg-elevated)] text-[var(--text-primary)] text-xs font-medium flex items-center gap-1.5"
          >
            <Upload className="w-3.5 h-3.5" />
            Import backup
          </button>

          <button
            type="button"
            onClick={resetAllData}
            className="px-4 py-2 rounded-lg border border-rose-500/30 text-rose-400 hover:bg-rose-500/10 text-xs font-medium flex items-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset local data
          </button>
        </div>
        {importError && <p className="text-xs text-rose-400">{importError}</p>}
      </section>
    </div>
  );
}
