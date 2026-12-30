import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Disc3,
  Gauge,
  Loader2,
  Orbit,
  Play,
  RotateCcw,
  Save,
  Search,
  Sliders,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { EQ_LABELS } from '../data/catalog';
import { audioEngine } from '../engine/audioEngine';
import { formatDuration } from '../utils/analyticsLogic';
import {
  mapOnlineItemToTrack,
  type DspAlternativesResponse,
  type OnlineSearchItem,
} from '../utils/onlineAdapter';
import type { ReverbRoomId } from '../types/media';
import { isYouTubeEngineTrack } from '../sources/sourceRegistry';

const dspAltCache = new Map<string, DspAlternativesResponse>();

const SPEED_PRESETS = [0.75, 0.85, 1, 1.15, 1.25, 1.5];
const ROOM_OPTIONS: Array<{ id: ReverbRoomId; label: string; desc: string }> = [
  { id: 'studio', label: 'Studio', desc: 'Tight room' },
  { id: 'club', label: 'Club', desc: 'Warm punch' },
  { id: 'hall', label: 'Hall', desc: 'Concert air' },
  { id: 'cathedral', label: 'Cathedral', desc: 'Deep tail' },
];

type FxTab = 'eq' | 'space' | 'master';

/**
 * Generates a smooth SVG path through the 10 EQ bands (log-spaced across 320×84 viewBox).
 */
function buildEqCurvePath(bands: number[], width: number, height: number): string {
  const padX = 12;
  const usableW = width - padX * 2;
  const midY = height / 2;
  const scaleY = (height / 2 - 8) / 12;
  const pts = bands.map((db, i) => ({
    x: padX + (i / Math.max(1, bands.length - 1)) * usableW,
    y: midY - Math.max(-12, Math.min(12, db)) * scaleY,
  }));
  if (pts.length === 0) return '';
  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 1; i < pts.length; i++) {
    const prev = pts[i - 1];
    const cur = pts[i];
    const cx = (prev.x + cur.x) / 2;
    d += ` C ${cx.toFixed(1)} ${prev.y.toFixed(1)}, ${cx.toFixed(1)} ${cur.y.toFixed(1)}, ${cur.x.toFixed(1)} ${cur.y.toFixed(1)}`;
  }
  return d;
}

export function AudioEffectsPanel() {
  const {
    audioEffects,
    updateAudioEffects,
    applyEqPreset,
    allPresets,
    saveCustomPreset,
    deleteCustomPreset,
    currentTrack,
    isPlaying,
    openOnlineSearch,
    switchTrackForStudioFx,
  } = useApp();

  const [tab, setTab] = useState<FxTab>('eq');
  const [presetName, setPresetName] = useState('');
  const [grDb, setGrDb] = useState(0);
  const [dspAlts, setDspAlts] = useState<DspAlternativesResponse | null>(null);
  const [loadingDspAlts, setLoadingDspAlts] = useState(false);
  const [autoSwitchExact, setAutoSwitchExact] = useState(true);
  const specCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const isYouTube = isYouTubeEngineTrack(currentTrack);

  // Resolve Audius / Open Audio Studio MP3 matches inline whenever playing a YouTube track
  useEffect(() => {
    if (!isYouTube || !currentTrack) {
      setDspAlts(null);
      setLoadingDspAlts(false);
      return;
    }

    const cached = dspAltCache.get(currentTrack.id);
    if (cached) {
      setDspAlts(cached);
      setLoadingDspAlts(false);
      return;
    }

    const ctrl = new AbortController();
    setLoadingDspAlts(true);
    const params = new URLSearchParams({
      title: currentTrack.title,
      artist: currentTrack.artist,
      duration: String(Math.round(currentTrack.durationSec || 0)),
    });
    fetch(`/api/dsp-alternatives?${params.toString()}`, { signal: ctrl.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: DspAlternativesResponse | null) => {
        if (ctrl.signal.aborted) return;
        if (data) {
          dspAltCache.set(currentTrack.id, data);
          setDspAlts(data);
        } else {
          setDspAlts({ queryTitle: currentTrack.title, queryArtist: currentTrack.artist, exactMatch: null, alternatives: [] });
        }
      })
      .catch(() => {
        if (!ctrl.signal.aborted) {
          setDspAlts({ queryTitle: currentTrack.title, queryArtist: currentTrack.artist, exactMatch: null, alternatives: [] });
        }
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoadingDspAlts(false);
      });

    return () => ctrl.abort();
  }, [isYouTube, currentTrack]);

  const handleUseStudioMp3 = (item: OnlineSearchItem) => {
    const mapped = mapOnlineItemToTrack(item);
    switchTrackForStudioFx(mapped, { preserveTimestamp: true });
  };

  // Auto-bridge to exact Studio MP3 when user engages Web Audio FX controls on YouTube
  const applyStudioEffects = (patch: Parameters<typeof updateAudioEffects>[0]) => {
    updateAudioEffects(patch);
    if (isYouTube && autoSwitchExact && dspAlts?.exactMatch && patch.enabled !== false) {
      handleUseStudioMp3(dspAlts.exactMatch);
    }
  };

  const applyStudioPreset = (presetId: string) => {
    applyEqPreset(presetId);
    if (isYouTube && autoSwitchExact && dspAlts?.exactMatch && presetId !== 'flat') {
      handleUseStudioMp3(dspAlts.exactMatch);
    }
  };

  // Throttled live FFT spectrum & compressor GR meter (runs ONLY while Audio FX panel is mounted & playing)
  useEffect(() => {
    if (!isPlaying || isYouTube) return;
    let rafId = 0;
    let lastMs = 0;
    let active = true;

    const tick = (ts: number) => {
      if (!active) return;
      if (ts - lastMs >= 66) {
        lastMs = ts;
        if (tab === 'eq' && specCanvasRef.current) {
          const canvas = specCanvasRef.current;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            const w = canvas.width;
            const h = canvas.height;
            ctx.clearRect(0, 0, w, h);
            const freq = audioEngine.getFrequencyData();
            const bars = 32;
            const gap = 2;
            const barW = (w - gap * (bars - 1)) / bars;
            for (let i = 0; i < bars; i++) {
              const amp = Math.max(0.03, (freq[i] ?? 0) / 255);
              const bh = amp * (h - 6);
              ctx.fillStyle = audioEffects.enabled
                ? `rgba(255,255,255,${0.12 + amp * 0.24})`
                : 'rgba(255,255,255,0.08)';
              ctx.fillRect(i * (barW + gap), h - bh, barW, bh);
            }
          }
        }
        if (tab === 'master') {
          const next = Math.round(Math.abs(audioEngine.getGainReductionDb()) * 10) / 10;
          setGrDb((prev) => (Math.abs(prev - next) >= 0.2 ? next : prev));
        }
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => {
      active = false;
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [isPlaying, isYouTube, tab, audioEffects.enabled]);

  const handleBandChange = (index: number, value: number) => {
    const next = audioEffects.bands.slice();
    next[index] = value;
    applyStudioEffects({ enabled: true, presetId: 'custom', bands: next });
  };

  const handleSave = () => {
    if (!presetName.trim()) return;
    saveCustomPreset(presetName);
    setPresetName('');
  };

  const vibePresets = useMemo(() => allPresets.filter((p) => p.category === 'vibe'), [allPresets]);
  const genrePresets = useMemo(() => allPresets.filter((p) => p.category === 'genre'), [allPresets]);
  const headphonePresets = useMemo(() => allPresets.filter((p) => p.category === 'headphone'), [allPresets]);
  const customPresets = useMemo(() => allPresets.filter((p) => p.category === 'custom'), [allPresets]);

  const curvePath = useMemo(
    () => buildEqCurvePath(audioEffects.enabled ? audioEffects.bands : audioEffects.bands.map(() => 0), 320, 84),
    [audioEffects.bands, audioEffects.enabled]
  );

  const curveFill = `${curvePath} L 308 84 L 12 84 Z`;

  return (
    <div className="space-y-4 overflow-y-auto h-full pr-1">
      {/* Master Bypass / A-B Compare / Reset */}
      <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[var(--border-subtle)]">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => updateAudioEffects({ enabled: !audioEffects.enabled })}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
              audioEffects.enabled
                ? 'bg-[var(--accent)] text-white'
                : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)]'
            }`}
          >
            {audioEffects.enabled ? 'Studio DSP On' : 'Bypassed'}
          </button>
          <span className="hidden sm:inline-flex items-center gap-1 px-2 py-1 text-[10px] font-mono-num rounded-md bg-[var(--bg-elevated)] text-[var(--text-muted)]">
            <Activity className="w-3 h-3 text-emerald-400" />
            Limiter Protected
          </span>
        </div>
        <button
          type="button"
          onClick={() => applyEqPreset('flat')}
          className="px-2.5 py-1.5 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] rounded-lg flex items-center gap-1.5 whitespace-nowrap"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Reset All
        </button>
      </div>

      {isYouTube && currentTrack && (
        <div className="p-3 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-strong)] space-y-2.5 text-[11px]">
          <div className="flex items-start justify-between gap-2">
            <div className="space-y-0.5 min-w-0">
              <p className="font-medium text-[var(--text-primary)] flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                Studio DSP Audio Bridge
              </p>
              <p className="text-[var(--text-muted)] leading-relaxed">
                YouTube Speed works live right now. Browser CORS blocks iframe audio nodes, so EQ/8D/Reverb runs on an Audius or Open Audio MP3 match:
              </p>
            </div>
            {dspAlts?.exactMatch && (
              <button
                type="button"
                onClick={() => handleUseStudioMp3(dspAlts.exactMatch!)}
                className="px-2.5 py-1.5 rounded-lg bg-[var(--accent)] text-white text-[10px] font-semibold whitespace-nowrap shrink-0 hover:opacity-95"
              >
                Unlock Live EQ & FX
              </button>
            )}
          </div>

          {loadingDspAlts && (
            <div className="flex items-center gap-2 text-[var(--text-muted)] py-1">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent)]" />
              Finding Studio MP3 match for "{currentTrack.title}"…
            </div>
          )}

          {!loadingDspAlts && dspAlts && dspAlts.alternatives.length > 0 && (
            <div className="space-y-1.5">
              {dspAlts.alternatives.slice(0, 3).map((alt) => (
                <div
                  key={alt.track.id}
                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)]"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-[var(--text-primary)] truncate">
                      {alt.track.title}
                    </p>
                    <p className="text-[10px] text-[var(--text-muted)] truncate">
                      {alt.track.artist} · {alt.matchLabel} · {formatDuration(alt.track.durationSec)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleUseStudioMp3(alt.track)}
                    className={`px-2 py-1 rounded-md text-[10px] font-medium whitespace-nowrap shrink-0 flex items-center gap-1 ${
                      alt.confidence === 'exact'
                        ? 'bg-[var(--accent)] text-white'
                        : 'bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:border-[var(--accent)]'
                    }`}
                  >
                    <Play className="w-2.5 h-2.5 fill-current" />
                    Use Live FX
                  </button>
                </div>
              ))}
              {dspAlts.exactMatch && (
                <button
                  type="button"
                  onClick={() => setAutoSwitchExact((v) => !v)}
                  className="text-[10px] text-[var(--text-muted)] hover:text-[var(--text-primary)] flex items-center gap-1.5 pt-0.5"
                >
                  <span
                    className={`w-2 h-2 rounded-full ${
                      autoSwitchExact ? 'bg-emerald-400' : 'bg-[var(--border-strong)]'
                    }`}
                  />
                  Auto-switch to exact MP3 on FX change: {autoSwitchExact ? 'On' : 'Off'}
                </button>
              )}
            </div>
          )}

          {!loadingDspAlts && dspAlts && dspAlts.alternatives.length === 0 && (
            <div className="flex items-center justify-between gap-2 pt-0.5">
              <span className="text-[var(--text-muted)]">
                No direct Audius/Open Audio MP3 matched this title automatically.
              </span>
              <button
                type="button"
                onClick={() => openOnlineSearch(currentTrack.title)}
                className="px-2.5 py-1 rounded-md bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] text-[10px] font-medium whitespace-nowrap shrink-0 flex items-center gap-1"
              >
                <Search className="w-3 h-3" />
                Search MP3s
              </button>
            </div>
          )}
        </div>
      )}

      {/* Compact Studio Sub-Navigation */}
      <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
        {([
          { id: 'eq', label: 'EQ & Vibes', icon: Sliders },
          { id: 'space', label: 'Space & 8D', icon: Orbit },
          { id: 'master', label: 'Master & Speed', icon: Gauge },
        ] as const).map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`py-1.5 px-2 rounded-lg text-[11px] font-medium flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                active
                  ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: EQ & VIBE PRESETS */}
      {tab === 'eq' && (
        <div className="space-y-4">
          {/* Interactive Frequency Response Curve + Live Spectrum Backdrop */}
          <div className="relative h-[92px] rounded-xl overflow-hidden bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
            <canvas
              ref={specCanvasRef}
              width={320}
              height={92}
              className="absolute inset-0 w-full h-full opacity-90"
              aria-hidden="true"
            />
            <svg
              viewBox="0 0 320 84"
              preserveAspectRatio="none"
              className="relative z-10 w-full h-full"
              aria-label="EQ response curve"
            >
              <line x1="0" y1="42" x2="320" y2="42" stroke="rgba(255,255,255,0.12)" strokeDasharray="3 4" />
              <line x1="0" y1="21" x2="320" y2="21" stroke="rgba(255,255,255,0.05)" />
              <line x1="0" y1="63" x2="320" y2="63" stroke="rgba(255,255,255,0.05)" />
              <path d={curveFill} fill="var(--accent-soft)" />
              <path d={curvePath} fill="none" stroke="var(--accent)" strokeWidth="2.2" strokeLinecap="round" />
            </svg>
            <div className="pointer-events-none absolute top-1.5 left-2.5 right-2.5 flex items-center justify-between text-[10px] font-mono-num text-[var(--text-muted)]">
              <span>+12 dB</span>
              <span>{audioEffects.enabled ? 'LIVE CURVE' : 'FLAT BYPASS'}</span>
            </div>
          </div>

          {/* 10-Band Vertical Sliders */}
          <div className="overflow-x-auto pb-1">
            <div className="grid grid-cols-10 gap-1.5 min-w-[330px] pt-1">
              {audioEffects.bands.map((db, idx) => {
                const fillPct = ((db + 12) / 24) * 100;
                return (
                  <div key={EQ_LABELS[idx]} className="flex flex-col items-center gap-1.5">
                    <span className="text-[10px] font-mono-num text-[var(--text-muted)]">
                      {db > 0 ? `+${db}` : db}
                    </span>
                    <div className="relative h-24 w-5 flex items-center justify-center">
                      <div className="absolute inset-y-0 w-1 rounded-full bg-[var(--border-strong)] overflow-hidden">
                        <div
                          className="absolute bottom-0 inset-x-0 rounded-full bg-[var(--accent)]"
                          style={{ height: `${fillPct}%` }}
                        />
                      </div>
                      <input
                        type="range"
                        min={-12}
                        max={12}
                        step={0.5}
                        value={db}
                        aria-label={`${EQ_LABELS[idx]} Hz band`}
                        onChange={(e) => handleBandChange(idx, Number(e.target.value))}
                        className="relative z-10 h-24 w-5 opacity-0 cursor-pointer"
                        style={{ writingMode: 'vertical-lr', direction: 'rtl' }}
                      />
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute w-3 h-3 rounded-full bg-[var(--accent)] border-2 border-[var(--bg-surface)] shadow-sm"
                        style={{ bottom: `calc(${fillPct}% - 6px)` }}
                      />
                    </div>
                    <span className="text-[10px] font-mono-num text-[var(--text-secondary)]">
                      {EQ_LABELS[idx]}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 1-Click Full Studio Vibe Presets */}
          <div className="space-y-3 pt-2 border-t border-[var(--border-subtle)]">
            <div>
              <p className="text-[11px] font-medium text-[var(--text-muted)] mb-2 flex items-center gap-1.5">
                <Disc3 className="w-3.5 h-3.5 text-[var(--accent)]" />
                One-tap studio vibes (full FX chain)
              </p>
              <div className="flex flex-wrap gap-1.5">
                {vibePresets.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => applyStudioPreset(p.id)}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                      audioEffects.presetId === p.id
                        ? 'bg-[var(--accent)] text-white'
                        : 'bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:opacity-85'
                    }`}
                  >
                    {p.name}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <p className="text-[11px] font-medium text-[var(--text-muted)] mb-2">Genre tuning</p>
              <div className="flex flex-wrap gap-1.5">
                {genrePresets.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => applyStudioPreset(p.id)}
                    className={`px-2.5 py-1.5 text-xs rounded-md transition-colors whitespace-nowrap ${
                      audioEffects.presetId === p.id
                        ? 'bg-[var(--accent)] text-white'
                        : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {p.name}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <p className="text-[11px] font-medium text-[var(--text-muted)] mb-2">Headphone correction</p>
              <div className="flex flex-wrap gap-1.5">
                {headphonePresets.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => applyStudioPreset(p.id)}
                    className={`px-2.5 py-1.5 text-xs rounded-md transition-colors whitespace-nowrap ${
                      audioEffects.presetId === p.id
                        ? 'bg-[var(--accent)] text-white'
                        : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {p.name}
                  </button>
                ))}
              </div>
            </div>

            {customPresets.length > 0 && (
              <div>
                <p className="text-[11px] font-medium text-[var(--text-muted)] mb-2">Saved FX presets</p>
                <div className="flex flex-wrap gap-1.5">
                  {customPresets.map((p) => (
                    <div key={p.id} className="inline-flex items-center rounded-md bg-[var(--bg-elevated)] overflow-hidden">
                      <button
                        type="button"
                        onClick={() => applyStudioPreset(p.id)}
                        className={`px-2.5 py-1.5 text-xs whitespace-nowrap ${
                          audioEffects.presetId === p.id
                            ? 'bg-[var(--accent)] text-white'
                            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {p.name}
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteCustomPreset(p.id)}
                        aria-label={`Delete preset ${p.name}`}
                        className="px-1.5 py-1.5 text-[var(--text-muted)] hover:text-rose-400"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex items-center gap-2 pt-1">
              <input
                type="text"
                value={presetName}
                onChange={(e) => setPresetName(e.target.value)}
                placeholder="Save full FX chain as…"
                aria-label="Custom FX preset name"
                className="flex-1 min-w-0 px-3 py-1.5 text-xs rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
              />
              <button
                type="button"
                onClick={handleSave}
                disabled={!presetName.trim()}
                className="px-3 py-1.5 text-xs font-medium rounded-lg bg-[var(--accent)] text-white disabled:opacity-40 flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                <Save className="w-3.5 h-3.5" />
                Save
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: SPACE, REVERB ROOMS, STEREO WIDTH, DELAY, & 8D */}
      {tab === 'space' && (
        <div className="space-y-4">
          {/* Convolution Reverb + Room Selector */}
          <div className="p-3 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-[var(--text-primary)]">Convolution Reverb Room</span>
              <span className="font-mono-num text-[var(--accent)]">{audioEffects.reverb}%</span>
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {ROOM_OPTIONS.map((room) => {
                const active = (audioEffects.reverbRoom ?? 'studio') === room.id;
                return (
                  <button
                    key={room.id}
                    type="button"
                    onClick={() => applyStudioEffects({ enabled: true, reverbRoom: room.id })}
                    className={`py-2 px-1.5 rounded-lg border text-center transition-colors ${
                      active
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                    }`}
                  >
                    <p className="text-[11px] font-medium">{room.label}</p>
                    <p className="text-[9px] text-[var(--text-muted)]">{room.desc}</p>
                  </button>
                );
              })}
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={audioEffects.reverb}
              aria-label="Reverb mix"
              onChange={(e) => applyStudioEffects({ enabled: true, reverb: Number(e.target.value) })}
              className="cadence-range w-full"
            />
          </div>

          {/* Mid/Side Stereo Widener */}
          <div className="p-3 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-[var(--text-primary)]">Stereo Field Width (M/S)</span>
              <span className="font-mono-num text-[var(--accent)]">{audioEffects.stereoWidth ?? 100}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={200}
              step={5}
              value={audioEffects.stereoWidth ?? 100}
              aria-label="Stereo field width"
              onChange={(e) => applyStudioEffects({ enabled: true, stereoWidth: Number(e.target.value) })}
              className="cadence-range w-full"
            />
            <div className="flex justify-between text-[10px] text-[var(--text-muted)]">
              <span>Mono</span>
              <span>Natural 100%</span>
              <span>Ultra-wide</span>
            </div>
          </div>

          {/* Stereo Tape Delay / Echo */}
          <div className="p-3 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-[var(--text-primary)]">Stereo Tape Echo</span>
              <span className="font-mono-num text-[var(--accent)]">{audioEffects.delay}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={audioEffects.delay}
              aria-label="Stereo delay mix"
              onChange={(e) => applyStudioEffects({ enabled: true, delay: Number(e.target.value) })}
              className="cadence-range w-full"
            />
            <div className="grid grid-cols-2 gap-3 pt-1">
              <div className="space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-[var(--text-muted)]">Time</span>
                  <span className="font-mono-num text-[var(--text-primary)]">{audioEffects.delayTimeMs ?? 300}ms</span>
                </div>
                <input
                  type="range"
                  min={80}
                  max={650}
                  step={10}
                  value={audioEffects.delayTimeMs ?? 300}
                  aria-label="Delay time"
                  onChange={(e) => updateAudioEffects({ delayTimeMs: Number(e.target.value) })}
                  className="cadence-range w-full"
                />
              </div>
              <div className="space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-[var(--text-muted)]">Feedback</span>
                  <span className="font-mono-num text-[var(--text-primary)]">{audioEffects.delayFeedback ?? 26}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={65}
                  value={audioEffects.delayFeedback ?? 26}
                  aria-label="Delay feedback"
                  onChange={(e) => updateAudioEffects({ delayFeedback: Number(e.target.value) })}
                  className="cadence-range w-full"
                />
              </div>
            </div>
          </div>

          {/* Zero-CPU Audio-Thread 8D Spatial Orbit */}
          <div className="p-3 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-xs font-medium text-[var(--text-primary)]">8D Spatial Orbit</p>
                <p className="text-[10px] text-[var(--text-muted)]">Runs on audio thread · best on headphones</p>
              </div>
              <button
                type="button"
                onClick={() => applyStudioEffects({ enabled: true, spatial8d: !audioEffects.spatial8d })}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors ${
                  audioEffects.spatial8d
                    ? 'bg-[var(--accent)] text-white'
                    : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)]'
                }`}
              >
                {audioEffects.spatial8d ? 'Active' : 'Off'}
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-[var(--text-muted)]">Orbit speed</span>
                  <span className="font-mono-num text-[var(--text-primary)]">{(audioEffects.spatialSpeed ?? 0.16).toFixed(2)} Hz</span>
                </div>
                <input
                  type="range"
                  min={0.05}
                  max={0.8}
                  step={0.02}
                  value={audioEffects.spatialSpeed ?? 0.16}
                  aria-label="8D orbit speed"
                  onChange={(e) => updateAudioEffects({ spatialSpeed: Number(e.target.value) })}
                  className="cadence-range w-full"
                />
              </div>
              <div className="space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-[var(--text-muted)]">Orbit depth</span>
                  <span className="font-mono-num text-[var(--text-primary)]">{audioEffects.spatialDepth ?? 82}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={audioEffects.spatialDepth ?? 82}
                  aria-label="8D orbit depth"
                  onChange={(e) => updateAudioEffects({ spatialDepth: Number(e.target.value) })}
                  className="cadence-range w-full"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: MASTERING DYNAMICS, ANALOG WARMTH, SPEED & PITCH */}
      {tab === 'master' && (
        <div className="space-y-4">
          <div className="p-3 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-3.5">
            {[
              { label: 'Sub-bass harmonic punch', key: 'bassBoost' as const, min: 0, max: 100, suffix: '%', val: audioEffects.bassBoost },
              { label: 'Analog tube / tape warmth', key: 'tubeWarmth' as const, min: 0, max: 100, suffix: '%', val: audioEffects.tubeWarmth ?? 0 },
              { label: 'Studio compressor', key: 'compressor' as const, min: 0, max: 100, suffix: '%', val: audioEffects.compressor ?? 24 },
            ].map((ctrl) => (
              <div key={ctrl.key} className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">{ctrl.label}</span>
                  <span className="font-mono-num text-[var(--text-primary)]">{ctrl.val}{ctrl.suffix}</span>
                </div>
                <input
                  type="range"
                  min={ctrl.min}
                  max={ctrl.max}
                  value={ctrl.val}
                  aria-label={ctrl.label}
                  onChange={(e) => applyStudioEffects({ enabled: true, [ctrl.key]: Number(e.target.value) })}
                  className="cadence-range w-full"
                />
              </div>
            ))}

            <div className="space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-[var(--text-secondary)]">Output makeup gain</span>
                <span className="font-mono-num text-[var(--text-primary)]">
                  {(audioEffects.makeupGainDb ?? 0) > 0 ? `+${(audioEffects.makeupGainDb ?? 0).toFixed(1)}` : (audioEffects.makeupGainDb ?? 0).toFixed(1)} dB
                </span>
              </div>
              <input
                type="range"
                min={-6}
                max={6}
                step={0.5}
                value={audioEffects.makeupGainDb ?? 0}
                aria-label="Output makeup gain"
                onChange={(e) => applyStudioEffects({ enabled: true, makeupGainDb: Number(e.target.value) })}
                className="cadence-range w-full"
              />
            </div>

            {/* Live Gain Reduction Bar */}
            <div className="pt-1 space-y-1">
              <div className="flex justify-between text-[10px] font-mono-num text-[var(--text-muted)]">
                <span>COMPRESSOR GR</span>
                <span>{grDb > 0 ? `-${grDb.toFixed(1)} dB` : '0.0 dB'}</span>
              </div>
              <div className="h-1.5 rounded-full bg-[var(--bg-elevated)] overflow-hidden">
                <div
                  className="h-full rounded-full bg-amber-400 transition-[width] duration-100"
                  style={{ width: `${Math.min(100, (grDb / 14) * 100)}%` }}
                />
              </div>
            </div>

            <button
              type="button"
              onClick={() => updateAudioEffects({ loudnessNormalize: !audioEffects.loudnessNormalize })}
              className={`w-full px-3 py-2 text-xs font-medium rounded-lg border transition-colors text-left ${
                audioEffects.loudnessNormalize
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
              }`}
            >
              Auto loudness normalize: {audioEffects.loudnessNormalize ? 'On' : 'Off'}
            </button>
          </div>

          {/* Speed, Pitch & Crossfade */}
          <div className="p-3 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-3">
            <div className="flex items-center justify-between text-xs gap-2">
              <div className="flex items-center gap-1.5">
                <span className="font-medium text-[var(--text-primary)]">Speed & pitch lab</span>
                {isYouTube && (
                  <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 text-[10px] font-medium">
                    Active on YouTube
                  </span>
                )}
              </div>
              <span className="font-mono-num text-[var(--accent)]">{audioEffects.playbackRate.toFixed(2)}×</span>
            </div>
            <input
              type="range"
              min={0.5}
              max={2}
              step={0.05}
              value={audioEffects.playbackRate}
              aria-label="Playback speed"
              onChange={(e) => updateAudioEffects({ playbackRate: Number(e.target.value) })}
              className="cadence-range w-full"
            />
            <div className="flex flex-wrap gap-1.5">
              {SPEED_PRESETS.map((rate) => {
                const active = Math.abs(audioEffects.playbackRate - rate) < 0.025;
                return (
                  <button
                    key={rate}
                    type="button"
                    onClick={() => updateAudioEffects({ playbackRate: rate })}
                    className={`px-2.5 py-1 text-[11px] font-mono-num rounded-md transition-colors ${
                      active
                        ? 'bg-[var(--accent)] text-white'
                        : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {rate === 1 ? '1×' : `${rate}×`}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() => updateAudioEffects({ preservePitch: !audioEffects.preservePitch })}
              className={`w-full px-3 py-2 text-xs font-medium rounded-lg border transition-colors text-left ${
                !audioEffects.preservePitch
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
              }`}
            >
              Pitch mode: {audioEffects.preservePitch ? 'Keep original pitch' : 'Vinyl shift (Slowed+Reverb / Nightcore)'}
            </button>
            <div className="space-y-1 pt-1">
              <div className="flex justify-between text-xs">
                <span className="text-[var(--text-secondary)]">Crossfade envelope</span>
                <span className="font-mono-num text-[var(--text-primary)]">{audioEffects.crossfadeSec}s</span>
              </div>
              <input
                type="range"
                min={0}
                max={12}
                value={audioEffects.crossfadeSec}
                aria-label="Crossfade duration"
                onChange={(e) => updateAudioEffects({ crossfadeSec: Number(e.target.value) })}
                className="cadence-range w-full"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
