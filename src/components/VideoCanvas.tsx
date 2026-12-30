import { useEffect, useRef } from 'react';
import type { Track } from '../types/media';
import { audioEngine } from '../engine/audioEngine';
import { getActiveLyricState } from '../utils/lyricsEngine';

interface VideoCanvasProps {
  track: Track;
  isPlaying: boolean;
  currentTimeSec: number;
  showSubtitles: boolean;
  lyricOffsetMs: number;
  activeLyricLines: Array<{ timeMs: number; text: string }>;
  variant?: 'video' | 'waveform';
  className?: string;
}

/**
 * Low-overhead music video visualizer & FFT waveform renderer.
 * Draws once when paused and runs requestAnimationFrame only while actively playing.
 */
export function VideoCanvas({
  track,
  isPlaying,
  currentTimeSec,
  showSubtitles,
  lyricOffsetMs,
  activeLyricLines,
  variant = 'video',
  className = '',
}: VideoCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const phaseRef = useRef(0);
  const stateRef = useRef({
    track,
    isPlaying,
    currentTimeSec,
    showSubtitles,
    lyricOffsetMs,
    activeLyricLines,
    variant,
  });

  stateRef.current = {
    track,
    isPlaying,
    currentTimeSec,
    showSubtitles,
    lyricOffsetMs,
    activeLyricLines,
    variant,
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let active = true;
    let lastDrawMs = 0;
    const emptyFreq = new Uint8Array(32);

    const drawFrame = () => {
      const {
        track: t,
        isPlaying: playing,
        currentTimeSec: timeSec,
        showSubtitles: subs,
        lyricOffsetMs: offset,
        activeLyricLines: lines,
        variant: mode,
      } = stateRef.current;

      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const rect = canvas.getBoundingClientRect();
      const width = Math.max(240, Math.floor(rect.width));
      const height = Math.max(140, Math.floor(rect.height));

      const targetW = Math.floor(width * dpr);
      const targetH = Math.floor(height * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      ctx.save();
      ctx.scale(dpr, dpr);

      if (playing) phaseRef.current += 0.03;
      const phase = phaseRef.current;

      const freq = playing ? audioEngine.getFrequencyData() : emptyFreq;
      let avgEnergy = 0;
      if (playing) {
        for (let i = 0; i < Math.min(freq.length, 24); i++) {
          avgEnergy += freq[i];
        }
        avgEnergy = avgEnergy / Math.max(1, 24 * 255);
        if (avgEnergy < 0.02) {
          avgEnergy = 0.22 + 0.14 * Math.sin(phase * 3.1);
        }
      }

      // Base atmospheric backdrop
      const grad = ctx.createRadialGradient(
        width * (0.5 + 0.12 * Math.sin(phase * 0.7)),
        height * (0.45 + 0.1 * Math.cos(phase * 0.5)),
        width * 0.05,
        width * 0.5,
        height * 0.5,
        Math.max(width, height) * 0.75
      );
      grad.addColorStop(0, `${t.accentHex}55`);
      grad.addColorStop(0.55, `${t.secondaryHex}ee`);
      grad.addColorStop(1, '#050609');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);

      if (mode === 'waveform') {
        const bars = 40;
        const gap = Math.max(3, Math.floor((width * 0.8) / (bars * 3.2)));
        const usableW = width * 0.84;
        const barW = Math.max(3, (usableW - gap * (bars - 1)) / bars);
        const startX = (width - usableW) / 2;
        const centerY = height * 0.5;

        for (let i = 0; i < bars; i++) {
          const bin = Math.min(freq.length - 1, Math.floor((i / bars) * 32));
          const live = playing ? freq[bin] / 255 : 0;
          const synthetic = playing
            ? Math.abs(Math.sin(phase * 2.4 + i * 0.36)) * 0.45 +
              Math.abs(Math.cos(phase * 1.1 + i * 0.14)) * 0.22
            : Math.abs(Math.sin(i * 0.32)) * 0.16 + 0.08;
          const amp = Math.max(live, synthetic);
          const barH = Math.max(6, amp * height * 0.56);
          const x = startX + i * (barW + gap);

          ctx.fillStyle =
            i / bars <= timeSec / Math.max(1, t.durationSec)
              ? t.accentHex
              : 'rgba(255,255,255,0.28)';
          ctx.beginPath();
          ctx.roundRect(x, centerY - barH / 2, barW, barH, barW / 2);
          ctx.fill();
        }
      } else {
        const cx = width / 2;
        const cy = height * 0.46;
        const baseR = Math.min(width, height) * 0.24;

        for (let ring = 0; ring < 3; ring++) {
          ctx.beginPath();
          const steps = 48;
          for (let s = 0; s <= steps; s++) {
            const angle = (s / steps) * Math.PI * 2;
            const wave =
              Math.sin(angle * (3 + ring) + phase * (1.2 + ring * 0.35)) *
              (7 + avgEnergy * 24 + ring * 4);
            const r = baseR + ring * 24 + wave;
            const x = cx + Math.cos(angle) * r;
            const y = cy + Math.sin(angle) * r;
            if (s === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.closePath();
          ctx.strokeStyle =
            ring === 0
              ? `${t.accentHex}cc`
              : ring === 1
                ? 'rgba(255,255,255,0.34)'
                : `${t.accentHex}44`;
          ctx.lineWidth = ring === 0 ? 2.2 : 1.1;
          ctx.stroke();
        }

        ctx.fillStyle = 'rgba(255,255,255,0.72)';
        ctx.font = '500 11px "JetBrains Mono", monospace';
        ctx.textAlign = 'left';
        ctx.fillText(t.videoSubtitle ?? 'HD Visual Stream', 18, 26);

        if (subs && lines.length > 0) {
          const lyricState = getActiveLyricState(lines, timeSec, offset);
          const text = lyricState.activeIndex >= 0 ? lines[lyricState.activeIndex]?.text : '';
          if (text) {
            ctx.font = '600 17px "Plus Jakarta Sans", sans-serif';
            ctx.textAlign = 'center';
            const metrics = ctx.measureText(text);
            const boxW = Math.min(width - 40, metrics.width + 32);
            const boxH = 38;
            ctx.fillStyle = 'rgba(0,0,0,0.62)';
            ctx.beginPath();
            ctx.roundRect(cx - boxW / 2, height - 60, boxW, boxH, 10);
            ctx.fill();
            ctx.fillStyle = '#ffffff';
            ctx.fillText(text, cx, height - 35, width - 64);
          }
        }
      }

      ctx.restore();
    };

    const loop = (ts: number) => {
      if (!active) return;
      if (ts - lastDrawMs >= 33) {
        lastDrawMs = ts;
        drawFrame();
      }
      if (stateRef.current.isPlaying) {
        rafId = window.requestAnimationFrame(loop);
      }
    };

    if (isPlaying) {
      rafId = window.requestAnimationFrame(loop);
    } else {
      drawFrame();
    }

    return () => {
      active = false;
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [isPlaying, track.id, variant, showSubtitles, activeLyricLines.length]);

  return (
    <canvas
      ref={canvasRef}
      data-testid="video-visualizer-canvas"
      className={`w-full h-full block ${className}`}
    />
  );
}
