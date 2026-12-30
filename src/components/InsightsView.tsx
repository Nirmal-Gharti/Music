import { useMemo, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { aggregateListeningInsights } from '../utils/analyticsLogic';
import { Artwork } from './Artwork';

export function InsightsView() {
  const { listeningHistory, tracks, playTrack } = useApp();
  const [range, setRange] = useState<'month' | 'year'>('month');

  const summary = useMemo(
    () => aggregateListeningInsights(listeningHistory, tracks, range),
    [listeningHistory, tracks, range]
  );

  const maxHour = Math.max(1, ...summary.hourlyActivity.map((h) => h.minutes));

  return (
    <div className="space-y-8 pb-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-display font-bold tracking-tight text-[var(--text-primary)]">
            Listening insights
          </h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1 flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
            Calculated privately on this device. No personal listening stats are uploaded.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
          <button
            type="button"
            onClick={() => setRange('month')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
              range === 'month' ? 'bg-[var(--accent)] text-white' : 'text-[var(--text-secondary)]'
            }`}
          >
            Past 30 days
          </button>
          <button
            type="button"
            onClick={() => setRange('year')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
              range === 'year' ? 'bg-[var(--accent)] text-white' : 'text-[var(--text-secondary)]'
            }`}
          >
            Past year
          </button>
        </div>
      </div>

      {/* Primary KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Listening time', value: `${summary.totalMinutes} min` },
          { label: 'Total sessions', value: `${summary.totalPlays}` },
          { label: 'Unique tracks', value: `${summary.uniqueTracks}` },
          { label: 'Peak listening hour', value: `${String(summary.peakHour).padStart(2, '0')}:00` },
        ].map((stat) => (
          <div
            key={stat.label}
            className="p-5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-1.5"
          >
            <p className="text-xs text-[var(--text-muted)]">{stat.label}</p>
            <p className="text-2xl sm:text-3xl font-display font-bold font-mono-num text-[var(--text-primary)]">
              {stat.value}
            </p>
          </div>
        ))}
      </div>

      {/* Top Tracks & Top Artists */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="p-5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-4">
          <h2 className="text-lg font-display font-semibold text-[var(--text-primary)]">
            Top tracks
          </h2>
          <div className="space-y-2.5">
            {summary.topTracks.map((item, idx) => (
              <button
                key={item.track.id}
                type="button"
                onClick={() => playTrack(item.track.id)}
                className="w-full flex items-center gap-3 p-2 rounded-xl hover:bg-[var(--bg-elevated)] transition-colors text-left"
              >
                <span className="w-5 text-xs font-mono-num text-[var(--text-muted)]">{idx + 1}</span>
                <Artwork track={item.track} className="w-10 h-10" rounded="rounded-md" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-[var(--text-primary)] truncate">{item.track.title}</p>
                  <p className="text-xs text-[var(--text-muted)] truncate">{item.track.artist}</p>
                </div>
                <span className="text-xs font-mono-num text-[var(--text-secondary)] shrink-0">
                  {item.minutes} min · {item.plays}×
                </span>
              </button>
            ))}
          </div>
        </section>

        <section className="p-5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-4">
          <h2 className="text-lg font-display font-semibold text-[var(--text-primary)]">
            Genre distribution &amp; top artists
          </h2>
          <div className="space-y-3">
            {summary.genreBreakdown.map((g) => (
              <div key={g.genre} className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="font-medium text-[var(--text-primary)]">{g.genre}</span>
                  <span className="font-mono-num text-[var(--text-muted)]">
                    {g.percentage}% · {g.minutes} min
                  </span>
                </div>
                <div className="h-2 rounded-full bg-[var(--bg-elevated)] overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{ width: `${Math.max(4, g.percentage)}%`, backgroundColor: 'var(--accent)' }}
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="pt-4 border-t border-[var(--border-subtle)] grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-xs">
            {summary.topArtists.slice(0, 4).map((a) => (
              <div key={a.artist} className="flex items-center justify-between py-1">
                <span className="text-[var(--text-primary)] truncate pr-3">{a.artist}</span>
                <span className="font-mono-num text-[var(--text-muted)] shrink-0">{a.minutes}m</span>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* 24-Hour Listening Rhythm */}
      <section className="p-5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-display font-semibold text-[var(--text-primary)]">
            Listening rhythm by hour
          </h2>
          <span className="text-xs font-mono-num text-[var(--text-muted)]">00:00 – 23:00</span>
        </div>
        <div className="grid grid-cols-12 sm:grid-cols-[repeat(24,minmax(0,1fr))] gap-1.5 items-end h-32 pt-2">
          {summary.hourlyActivity.map((slot) => {
            const pct = Math.max(8, Math.round((slot.minutes / maxHour) * 100));
            const isPeak = slot.hour === summary.peakHour && slot.minutes > 0;
            return (
              <div key={slot.hour} className="flex flex-col items-center justify-end h-full gap-1.5" title={`${String(slot.hour).padStart(2, '0')}:00 · ${slot.minutes} min`}>
                <div
                  className="w-full rounded-t transition-all duration-300"
                  style={{
                    height: `${slot.minutes === 0 ? 5 : pct}%`,
                    backgroundColor: isPeak ? 'var(--accent)' : 'var(--border-strong)',
                  }}
                />
                <span className={`text-[9px] font-mono-num text-[var(--text-muted)] ${slot.hour % 4 === 0 ? 'opacity-100' : 'opacity-0'}`}>
                  {String(slot.hour).padStart(2, '0')}
                </span>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
