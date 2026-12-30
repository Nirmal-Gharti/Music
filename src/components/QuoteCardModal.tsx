import { useState } from 'react';
import { Download, X } from 'lucide-react';
import { useApp } from '../context/AppContext';

export function QuoteCardModal() {
  const { quoteModalData, setQuoteModalData, pushToast } = useApp();
  const [styleVariant, setStyleVariant] = useState<'accent' | 'obsidian' | 'editorial'>('accent');

  if (!quoteModalData) return null;
  const { track, lines } = quoteModalData;

  const palette =
    styleVariant === 'obsidian'
      ? { bg: '#09090b', fg: '#f8fafc', muted: '#94a3b8' }
      : styleVariant === 'editorial'
        ? { bg: '#f4f1ea', fg: '#171717', muted: '#57534e' }
        : { bg: track.secondaryHex, fg: '#ffffff', muted: 'rgba(255,255,255,0.72)' };

  const exportAsPng = () => {
    const canvas = document.createElement('canvas');
    canvas.width = 1080;
    canvas.height = 1080;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Background gradient
    const grad = ctx.createLinearGradient(0, 0, 1080, 1080);
    if (styleVariant === 'accent') {
      grad.addColorStop(0, track.accentHex);
      grad.addColorStop(1, track.secondaryHex);
      ctx.fillStyle = grad;
    } else {
      ctx.fillStyle = palette.bg;
    }
    ctx.fillRect(0, 0, 1080, 1080);

    // Inner subtle frame
    ctx.strokeStyle = styleVariant === 'editorial' ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 2;
    ctx.strokeRect(72, 72, 936, 936);

    // Lyric lines wrapped cleanly
    ctx.fillStyle = palette.fg;
    ctx.font = '700 54px "Plus Jakarta Sans", sans-serif';
    ctx.textBaseline = 'top';
    let y = 260;

    for (const rawLine of lines) {
      const words = rawLine.split(' ');
      let lineBuf = '';
      for (const word of words) {
        const test = lineBuf ? `${lineBuf} ${word}` : word;
        if (ctx.measureText(test).width > 820) {
          ctx.fillText(lineBuf, 120, y);
          y += 72;
          lineBuf = word;
        } else {
          lineBuf = test;
        }
      }
      if (lineBuf) {
        ctx.fillText(lineBuf, 120, y);
        y += 88;
      }
    }

    // Track footer
    ctx.fillStyle = palette.fg;
    ctx.font = '600 34px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(track.title, 120, 860);

    ctx.fillStyle = palette.muted;
    ctx.font = '400 26px "DM Sans", sans-serif';
    ctx.fillText(`${track.artist} · ${track.album}`, 120, 912);

    ctx.textAlign = 'right';
    ctx.font = '600 24px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('Cadence', 960, 912);

    const url = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `${track.title.toLowerCase().replace(/\s+/g, '-')}-lyric-card.png`;
    a.click();
    pushToast({ text: 'Lyric quote card exported as PNG', tone: 'success' });
  };

  return (
    <div className="fixed inset-0 z-[80] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-6 space-y-5">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-display font-semibold text-[var(--text-primary)]">
            Lyric quote card
          </h3>
          <button
            type="button"
            onClick={() => setQuoteModalData(null)}
            aria-label="Close quote card modal"
            className="p-2 rounded-lg hover:bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Live Card Preview */}
        <div
          className="rounded-xl p-7 min-h-[280px] flex flex-col justify-between transition-colors"
          style={{
            background:
              styleVariant === 'accent'
                ? `linear-gradient(145deg, ${track.accentHex}, ${track.secondaryHex})`
                : palette.bg,
            color: palette.fg,
          }}
        >
          <div className="space-y-3">
            {lines.map((line, i) => (
              <p key={i} className="text-xl font-display font-bold leading-snug">
                {line}
              </p>
            ))}
          </div>
          <div className="flex items-end justify-between pt-8 text-xs">
            <div>
              <p className="font-semibold text-sm">{track.title}</p>
              <p style={{ color: palette.muted }}>{track.artist} · {track.album}</p>
            </div>
            <span className="font-display font-semibold opacity-80">Cadence</span>
          </div>
        </div>

        {/* Theme Switcher */}
        <div className="flex items-center gap-1.5 p-1 rounded-lg bg-[var(--bg-canvas)]">
          {([
            { id: 'accent', label: 'Album color' },
            { id: 'obsidian', label: 'Obsidian' },
            { id: 'editorial', label: 'Paper' },
          ] as const).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setStyleVariant(opt.id)}
              className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors ${
                styleVariant === opt.id
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                  : 'text-[var(--text-muted)]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={exportAsPng}
          className="w-full py-2.5 rounded-xl bg-[var(--accent)] text-white text-sm font-medium flex items-center justify-center gap-2 hover:opacity-95"
        >
          <Download className="w-4 h-4" />
          Download PNG card
        </button>
      </div>
    </div>
  );
}
