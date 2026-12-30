import type { LyricLine, LyricWord } from '../types/media';

const TIMESTAMP_REGEX = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;

/**
 * Parses standard LRC formatted synchronized lyrics into sorted LyricLine entries.
 */
export function parseLrc(raw: string): LyricLine[] {
  if (!raw || !raw.trim()) return [];
  const lines: LyricLine[] = [];

  for (const rawLine of raw.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    const matches = [...trimmed.matchAll(TIMESTAMP_REGEX)];
    if (matches.length === 0) continue;

    const text = trimmed.replace(TIMESTAMP_REGEX, '').trim();
    if (!text) continue;

    for (const match of matches) {
      const minutes = Number(match[1]);
      const seconds = Number(match[2]);
      const fractionRaw = match[3] ?? '0';
      const millis =
        fractionRaw.length === 1
          ? Number(fractionRaw) * 100
          : fractionRaw.length === 2
            ? Number(fractionRaw) * 10
            : Number(fractionRaw.slice(0, 3));

      const timeMs = minutes * 60_000 + seconds * 1000 + millis;
      lines.push({ timeMs, text });
    }
  }

  lines.sort((a, b) => a.timeMs - b.timeMs);

  return lines.map((line, index) => {
    const nextTime = lines[index + 1]?.timeMs ?? line.timeMs + 4000;
    const spanMs = Math.max(800, Math.min(nextTime - line.timeMs, 6500));
    return {
      ...line,
      words: synthesizeWordTimings(line.text, line.timeMs, spanMs),
    };
  });
}

/**
 * Generates smooth proportional word-level timestamps when only line timestamps exist.
 */
export function synthesizeWordTimings(
  text: string,
  startMs: number,
  durationMs: number
): LyricWord[] {
  const parts = text.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return [];

  const totalChars = parts.reduce((sum, word) => sum + Math.max(1, word.length), 0);
  let cursor = startMs;

  return parts.map((word, idx) => {
    const weight = Math.max(1, word.length) / totalChars;
    const wordSpan =
      idx === parts.length - 1
        ? Math.max(120, startMs + durationMs - cursor)
        : Math.max(120, Math.round(durationMs * weight));
    const entry: LyricWord = {
      text: word,
      startMs: cursor,
      endMs: cursor + wordSpan,
    };
    cursor += wordSpan;
    return entry;
  });
}

/**
 * Formats a millisecond timestamp as [mm:ss.xx] for LRC export.
 */
export function formatLrcTimestamp(timeMs: number): string {
  const clamped = Math.max(0, Math.round(timeMs));
  const minutes = Math.floor(clamped / 60_000);
  const seconds = Math.floor((clamped % 60_000) / 1000);
  const centiseconds = Math.floor((clamped % 1000) / 10);
  return `[${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(centiseconds).padStart(2, '0')}]`;
}

/**
 * Serializes LyricLine array back into clean LRC text.
 */
export function serializeLrc(lines: LyricLine[]): string {
  return lines
    .slice()
    .sort((a, b) => a.timeMs - b.timeMs)
    .map((line) => `${formatLrcTimestamp(line.timeMs)} ${line.text}`)
    .join('\n');
}

export interface ActiveLyricState {
  activeIndex: number;
  activeWordIndex: number;
  wordProgress: number; // 0..1 within active word
  isInterlude: boolean;
  interludeProgress: number; // 0..1 until next vocal line
}

/**
 * Clamps manual lyric sync offset between -10s and +10s.
 */
export function clampLyricOffset(offsetMs: number): number {
  return Math.max(-10_000, Math.min(10_000, Math.round(offsetMs)));
}

/**
 * Calculates active line, word-by-word highlight index, and instrumental interlude state.
 */
export function getActiveLyricState(
  lines: LyricLine[],
  currentTimeSec: number,
  offsetMs = 0
): ActiveLyricState {
  if (lines.length === 0) {
    return {
      activeIndex: -1,
      activeWordIndex: -1,
      wordProgress: 0,
      isInterlude: false,
      interludeProgress: 0,
    };
  }

  const effectiveMs = currentTimeSec * 1000 + clampLyricOffset(offsetMs);

  // Before the first vocal line -> intro interlude if > 2.5s away or before line 0
  if (effectiveMs < lines[0].timeMs) {
    const firstMs = Math.max(1, lines[0].timeMs);
    return {
      activeIndex: -1,
      activeWordIndex: -1,
      wordProgress: 0,
      isInterlude: firstMs >= 2500,
      interludeProgress: Math.max(0, Math.min(1, effectiveMs / firstMs)),
    };
  }

  let activeIndex = 0;
  for (let i = 0; i < lines.length; i++) {
    if (effectiveMs >= lines[i].timeMs) {
      activeIndex = i;
    } else {
      break;
    }
  }

  const line = lines[activeIndex];
  const nextLine = lines[activeIndex + 1];
  const words = line.words ?? synthesizeWordTimings(line.text, line.timeMs, 3500);
  const lastWordEnd = words[words.length - 1]?.endMs ?? line.timeMs + 3500;

  // Detect instrumental gap >= 5s between end of current vocal and start of next line
  if (
    nextLine &&
    effectiveMs > lastWordEnd &&
    nextLine.timeMs - lastWordEnd >= 5000
  ) {
    const gap = nextLine.timeMs - lastWordEnd;
    return {
      activeIndex,
      activeWordIndex: words.length - 1,
      wordProgress: 1,
      isInterlude: true,
      interludeProgress: Math.max(0, Math.min(1, (effectiveMs - lastWordEnd) / gap)),
    };
  }

  let activeWordIndex = 0;
  let wordProgress = 0;
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (effectiveMs >= w.startMs) {
      activeWordIndex = i;
      const span = Math.max(1, w.endMs - w.startMs);
      wordProgress = Math.max(0, Math.min(1, (effectiveMs - w.startMs) / span));
    } else {
      break;
    }
  }

  return {
    activeIndex,
    activeWordIndex,
    wordProgress,
    isInterlude: false,
    interludeProgress: 0,
  };
}
