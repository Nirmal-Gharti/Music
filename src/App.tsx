import {
  AlertTriangle,
  BarChart3,
  Compass,
  Download,
  Home,
  Layers,
  Library,
  LogIn,
  Moon,
  Search,
  Settings,
  Sun,
  Users,
  X,
} from 'lucide-react';
import { AppProvider, useApp } from './context/AppContext';
import { HomeView } from './components/HomeView';
import { ExploreView } from './components/ExploreView';
import { SearchView } from './components/SearchView';
import { LibraryView } from './components/LibraryView';
import { DownloadsView } from './components/DownloadsView';
import { InsightsView } from './components/InsightsView';
import { RoomsView } from './components/RoomsView';
import { BlueprintView } from './components/BlueprintView';
import { SettingsView } from './components/SettingsView';
import { MiniPlayer } from './components/MiniPlayer';
import { NowPlayingModal } from './components/NowPlayingModal';
import { AmbientMicModal } from './components/AmbientMicModal';
import { PlaylistPickerModal } from './components/PlaylistPickerModal';
import { QuoteCardModal } from './components/QuoteCardModal';
import { SignInModal } from './components/SignInModal';
import { YouTubeAudioPlayer } from './components/YouTubeAudioPlayer';
import type { NavTab } from './types/media';

const PRIMARY_NAV: Array<{ id: NavTab; label: string; icon: typeof Home }> = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'search', label: 'Search', icon: Search },
  { id: 'explore', label: 'Explore', icon: Compass },
  { id: 'library', label: 'Library', icon: Library },
  { id: 'downloads', label: 'Downloads', icon: Download },
];

const SECONDARY_NAV: Array<{ id: NavTab; label: string; icon: typeof Home }> = [
  { id: 'insights', label: 'Insights', icon: BarChart3 },
  { id: 'rooms', label: 'Listen Together', icon: Users },
  { id: 'blueprint', label: 'Blueprint', icon: Layers },
  { id: 'settings', label: 'Settings', icon: Settings },
];

function AppShell() {
  const {
    activeTab,
    setActiveTab,
    preferences,
    updatePreferences,
    currentTrack,
    registerMediaElement,
    registerOnlineAudioElement,
    sourceErrorBanner,
    dismissSourceError,
    toasts,
    dismissToast,
    activeProfile,
    activePrimaryAudioUrl,
    authUser,
    openSignInModal,
  } = useApp();

  const toggleLightDark = () => {
    updatePreferences({
      theme: preferences.theme === 'light' ? 'oled' : 'light',
    });
  };

  const isOffline =
    preferences.offlineSimulated ||
    (typeof navigator !== 'undefined' && navigator.onLine === false);

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex">
      {/* Single persistent primary audio element routed through Web Audio DSP rack (prevents reconnect glitches & lag) */}
      <audio
        ref={registerMediaElement}
        src={activePrimaryAudioUrl || undefined}
        preload="auto"
        className="hidden"
      />

      {/* Persistent HTML5 audio element for explicit 30s iTunes preview clips */}
      <audio
        ref={registerOnlineAudioElement}
        src={currentTrack?.audioPreviewUrl && !activePrimaryAudioUrl && !isOffline ? currentTrack.audioPreviewUrl : undefined}
        preload="auto"
        className="hidden"
      />

      {/* Official YouTube IFrame Player controller for full-length YouTube Music streaming */}
      <YouTubeAudioPlayer />

      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex flex-col w-[236px] shrink-0 fixed inset-y-0 left-0 z-30 bg-[var(--bg-surface)] border-r border-[var(--border-subtle)] px-3.5 py-5 pb-24">
        <button
          type="button"
          onClick={() => setActiveTab('home')}
          className="px-3 mb-7 text-left text-xl font-display font-bold tracking-tight text-[var(--text-primary)] whitespace-nowrap shrink-0"
        >
          Cadence
        </button>

        <nav className="space-y-1" aria-label="Primary navigation">
          {PRIMARY_NAV.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Icon className="w-[18px] h-[18px] shrink-0" />
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="my-5 border-t border-[var(--border-subtle)]" />

        <nav className="space-y-1 flex-1" aria-label="Studio navigation">
          {SECONDARY_NAV.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Icon className="w-[18px] h-[18px] shrink-0" />
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Bottom Account / Optional Sign-In & Theme Toggle */}
        <div className="pt-4 border-t border-[var(--border-subtle)] flex items-center justify-between gap-2 px-2">
          <button
            type="button"
            onClick={() => (authUser ? setActiveTab('settings') : openSignInModal('account'))}
            className="min-w-0 flex items-center gap-2 text-left hover:opacity-90"
            aria-label={authUser ? `Signed in as ${authUser.displayName}` : 'Sign in with Google'}
          >
            {authUser?.photoURL ? (
              <img
                src={authUser.photoURL}
                alt={authUser.displayName}
                referrerPolicy="no-referrer"
                className="w-7 h-7 rounded-full object-cover shrink-0 border border-[var(--border-subtle)]"
              />
            ) : (
              <div
                className="w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold text-white shrink-0"
                style={{ backgroundColor: authUser ? '#3b82f6' : '#334155' }}
              >
                {authUser ? authUser.displayName.slice(0, 1).toUpperCase() : <LogIn className="w-3.5 h-3.5" />}
              </div>
            )}
            <div className="min-w-0">
              <p className="text-xs font-medium text-[var(--text-primary)] truncate">
                {authUser ? activeProfile.name : 'Sign in'}
              </p>
              <p className="text-[11px] text-[var(--text-muted)] truncate">
                {authUser ? 'Downloads unlocked' : 'Optional sign-in'}
              </p>
            </div>
          </button>
          <button
            type="button"
            onClick={toggleLightDark}
            aria-label={preferences.theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme'}
            className="p-2 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] shrink-0"
          >
            {preferences.theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 lg:pl-[236px] flex flex-col">
        {/* Compact Mobile Top Header */}
        <header className="lg:hidden sticky top-0 z-30 h-13 glass-surface border-b border-[var(--border-subtle)] px-4 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setActiveTab('home')}
            className="text-lg font-display font-bold tracking-tight text-[var(--text-primary)] whitespace-nowrap shrink-0"
          >
            Cadence
          </button>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setActiveTab('rooms')}
              aria-label="Open Listen Together rooms"
              className={`p-2 rounded-lg ${activeTab === 'rooms' ? 'text-[var(--accent)]' : 'text-[var(--text-secondary)]'}`}
            >
              <Users className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('insights')}
              aria-label="Open listening insights"
              className={`p-2 rounded-lg ${activeTab === 'insights' ? 'text-[var(--accent)]' : 'text-[var(--text-secondary)]'}`}
            >
              <BarChart3 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('blueprint')}
              aria-label="Open architecture blueprint"
              className={`p-2 rounded-lg ${activeTab === 'blueprint' ? 'text-[var(--accent)]' : 'text-[var(--text-secondary)]'}`}
            >
              <Layers className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => (authUser ? setActiveTab('settings') : openSignInModal('account'))}
              aria-label={authUser ? 'Account settings' : 'Sign in with Google'}
              className={`p-2 rounded-lg ${authUser ? 'text-emerald-500' : 'text-[var(--text-secondary)]'}`}
            >
              <LogIn className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('settings')}
              aria-label="Open settings"
              className={`p-2 rounded-lg ${activeTab === 'settings' ? 'text-[var(--accent)]' : 'text-[var(--text-secondary)]'}`}
            >
              <Settings className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={toggleLightDark}
              aria-label="Toggle light and dark theme"
              className="p-2 rounded-lg text-[var(--text-secondary)]"
            >
              {preferences.theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            </button>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-8 pt-6 pb-36 lg:pb-24">
          {sourceErrorBanner && (
            <div
              role="status"
              className="mb-6 flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-amber-500/12 border border-amber-500/30 text-xs text-[var(--text-primary)]"
            >
              <span className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                {sourceErrorBanner}
              </span>
              <button
                type="button"
                onClick={dismissSourceError}
                aria-label="Dismiss notice"
                className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {activeTab === 'home' && <HomeView />}
          {activeTab === 'explore' && <ExploreView />}
          {activeTab === 'search' && <SearchView />}
          {activeTab === 'library' && <LibraryView />}
          {activeTab === 'downloads' && <DownloadsView />}
          {activeTab === 'insights' && <InsightsView />}
          {activeTab === 'rooms' && <RoomsView />}
          {activeTab === 'blueprint' && <BlueprintView />}
          {activeTab === 'settings' && <SettingsView />}
        </main>
      </div>

      {/* Mobile Bottom Tab Bar */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 h-16 glass-surface border-t border-[var(--border-subtle)] grid grid-cols-5 items-center"
      >
        {PRIMARY_NAV.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`flex flex-col items-center justify-center h-full gap-1 text-[10px] font-medium transition-colors ${
                active ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="whitespace-nowrap">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Persistent Mini-Player */}
      <MiniPlayer />

      {/* Overlays & Modals */}
      <NowPlayingModal />
      <AmbientMicModal />
      <PlaylistPickerModal />
      <QuoteCardModal />
      <SignInModal />

      {/* Non-intrusive Toast Notifications */}
      <div className="fixed bottom-32 lg:bottom-auto lg:top-4 right-4 z-[90] flex flex-col gap-2 max-w-[calc(100vw-2rem)] sm:max-w-sm pointer-events-none">
        {toasts.map((t) => (
          <div
            key={t.id}
            role="status"
            className="pointer-events-auto flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-strong)] shadow-xl text-xs text-[var(--text-primary)]"
          >
            <span className="truncate">{t.text}</span>
            <div className="flex items-center gap-2 shrink-0">
              {t.actionLabel && t.onAction && (
                <button
                  type="button"
                  onClick={() => {
                    t.onAction?.();
                    dismissToast(t.id);
                  }}
                  className="font-semibold text-[var(--accent)] hover:underline whitespace-nowrap"
                >
                  {t.actionLabel}
                </button>
              )}
              <button
                type="button"
                onClick={() => dismissToast(t.id)}
                aria-label="Dismiss notification"
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function App() {
  return (
    <AppProvider>
      <AppShell />
    </AppProvider>
  );
}
