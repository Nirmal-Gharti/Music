import type { SearchSuggestion, Track } from '../types/media';
import { mapOnlineItemToTrack, type RemoteSuggestionItem } from './onlineAdapter';

export function normalizeSongTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/\([^)]*(official|video|audio|lyric|lyrics|visualizer|mv|hd|4k|slowed|reverb|sped|nightcore|version|edit|radio|mix)[^)]*\)/gi, ' ')
    .replace(/\[[^\]]*(official|video|audio|lyric|lyrics|visualizer|mv|hd|4k|slowed|reverb|sped|nightcore|version|edit|radio|mix)[^\]]*\]/gi, ' ')
    .replace(/\b(ft|feat|featuring)\.?\s+[^-|()]+/gi, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function tokenize(value?: string): Set<string> {
  if (!value) return new Set();
  const parts = value
    .toLowerCase()
    .split(/[^a-z0-9]+/i)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2);
  return new Set(parts);
}

/**
 * Pure similarity scorer that ranks candidate tracks closest to a seed track
 * (matching genre overlap, mood overlap, artist vibe, BPM proximity, release year, and full-track preference)
 * while filtering out exact same songs, duplicate uploads/covers, and recently played tracks.
 */
export function rankSimilarTracks(
  seed: Track,
  candidates: Track[],
  limit = 10,
  excludeIds: Set<string> = new Set(),
  excludeNormalizedTitles: Set<string> = new Set()
): Track[] {
  const seedArtist = seed.artist.trim().toLowerCase();
  const seedNormTitle = normalizeSongTitle(seed.title);
  const seedGenreTokens = tokenize(seed.genre);
  const seedMoodTokens = tokenize(seed.mood);
  const seedTitleTokens = tokenize(seedNormTitle || seed.title);
  const seedBpm = seed.synth?.bpm ?? 0;

  const seenNormTitles = new Set<string>(
    [seedNormTitle, ...Array.from(excludeNormalizedTitles)].filter(Boolean)
  );
  const scored: Array<{ track: Track; score: number }> = [];

  for (const cand of candidates) {
    if (cand.id === seed.id || excludeIds.has(cand.id)) continue;
    if (cand.kind === 'podcast' && seed.kind !== 'podcast') continue;

    const candArtist = cand.artist.trim().toLowerCase();
    const candNormTitle = normalizeSongTitle(cand.title);
    if (candNormTitle && seenNormTitles.has(candNormTitle)) continue;
    if (candNormTitle) seenNormTitles.add(candNormTitle);

    let score = 0;

    // Genre similarity (primary driver of "similar type of song")
    const candGenreTokens = tokenize(cand.genre);
    if (cand.genre && seed.genre && cand.genre.toLowerCase() === seed.genre.toLowerCase()) {
      score += 38;
    } else {
      for (const tok of candGenreTokens) {
        if (seedGenreTokens.has(tok)) score += 18;
      }
    }

    // Mood similarity (energy & vibe continuity)
    const candMoodTokens = tokenize(cand.mood);
    if (cand.mood && seed.mood && cand.mood.toLowerCase() === seed.mood.toLowerCase()) {
      score += 28;
    } else {
      for (const tok of candMoodTokens) {
        if (seedMoodTokens.has(tok)) score += 12;
      }
    }

    // Artist affinity (boost related vibe without trapping listener on the same artist)
    if (candArtist && seedArtist) {
      if (candArtist === seedArtist) score += 20;
      else if (candArtist.includes(seedArtist) || seedArtist.includes(candArtist)) score += 12;
    }

    // Light vibe-word overlap (e.g. "lofi", "chill", "ambient", "jazz", "night")
    for (const tok of tokenize(candNormTitle)) {
      if (seedTitleTokens.has(tok) && tok.length >= 4) score += 5;
    }

    // BPM proximity when BPM metadata is available
    const candBpm = cand.synth?.bpm ?? 0;
    if (seedBpm > 0 && candBpm > 0 && !cand.onlineProvider && !seed.onlineProvider) {
      const bpmDiff = Math.abs(seedBpm - candBpm);
      if (bpmDiff <= 10) score += 16;
      else if (bpmDiff <= 22) score += 9;
      else if (bpmDiff <= 36) score += 4;
    }

    // Release year closeness
    if (seed.year > 1900 && cand.year > 1900) {
      const yearDiff = Math.abs(seed.year - cand.year);
      if (yearDiff <= 2) score += 6;
      else if (yearDiff <= 5) score += 3;
    }

    // Prefer full-length playable tracks over 30s previews
    if (cand.isFullTrack || cand.audiusTrackId || cand.archiveId || !cand.onlineProvider) {
      score += 8;
    }

    // Same-provider slight smoothness bonus for uninterrupted audio DSP continuity
    if (
      seed.onlineProvider &&
      seed.onlineProvider !== 'youtube' &&
      (cand.audiusTrackId || cand.archiveId)
    ) {
      score += 4;
    }

    // Light tie-breaker for popularity
    if (cand.plays > 0) {
      score += Math.min(4, Math.log10(cand.plays + 1) * 0.5);
    }

    scored.push({ track: cand, score });
  }

  const sorted = scored.sort((a, b) => b.score - a.score);
  const maxPerArtist = limit >= 4 ? 1 : 2;
  const picked: Track[] = [];
  const pickedIds = new Set<string>();
  const artistCounts = new Map<string, number>();

  for (const entry of sorted) {
    if (picked.length >= limit) break;
    const key = entry.track.artist.trim().toLowerCase() || entry.track.id;
    const count = artistCounts.get(key) ?? 0;
    if (count >= maxPerArtist) continue;
    picked.push(entry.track);
    pickedIds.add(entry.track.id);
    artistCounts.set(key, count + 1);
  }

  // Backfill if there weren't enough distinct artists to fill limit
  if (picked.length < limit) {
    for (const entry of sorted) {
      if (picked.length >= limit) break;
      if (pickedIds.has(entry.track.id)) continue;
      picked.push(entry.track);
      pickedIds.add(entry.track.id);
    }
  }

  return picked;
}

/**
 * Picks the single best "similar but NOT the same song" track to autoplay next.
 * Strongly avoids recently played IDs, exact/normalized duplicate titles, and back-to-back repeats
 * from the exact same artist whenever other strong matches exist.
 */
export function pickNextSimilarTrack(
  seed: Track,
  candidates: Track[],
  recentlyPlayedIds: string[] = [],
  recentlyPlayedTitles: string[] = [],
  options: { preferDifferentArtist?: boolean; offlineOnly?: boolean; availableIds?: Set<string> } = {}
): Track | null {
  const pool = options.offlineOnly && options.availableIds
    ? candidates.filter((t) => options.availableIds!.has(t.id) || Boolean(t.localFileUrl))
    : candidates;

  if (pool.length === 0) return null;

  const excludeIds = new Set<string>([seed.id, ...recentlyPlayedIds]);
  const excludeTitles = new Set<string>([
    normalizeSongTitle(seed.title),
    ...recentlyPlayedTitles.map(normalizeSongTitle),
  ].filter(Boolean));

  const rankedFresh = rankSimilarTracks(seed, pool, 8, excludeIds, excludeTitles);
  const seedArtist = seed.artist.trim().toLowerCase();

  if (rankedFresh.length > 0) {
    if (options.preferDifferentArtist !== false) {
      const seedGenre = seed.genre.trim().toLowerCase();
      const seedMood = seed.mood.trim().toLowerCase();
      const hasVibeMatch = (t: Track) =>
        (seedGenre && t.genre.trim().toLowerCase() === seedGenre) ||
        (seedMood && t.mood.trim().toLowerCase() === seedMood);
      const differentArtistSimilar = rankedFresh.find(
        (t) => t.artist.trim().toLowerCase() !== seedArtist && hasVibeMatch(t)
      );
      if (differentArtistSimilar) return differentArtistSimilar;
    }
    return rankedFresh[0];
  }

  // Relax recent-history filter (still strictly excluding seed itself & exact same normalized title)
  const relaxed = rankSimilarTracks(seed, pool, 6, new Set([seed.id]));
  if (relaxed.length > 0) {
    const seedGenre = seed.genre.trim().toLowerCase();
    const seedMood = seed.mood.trim().toLowerCase();
    const differentArtistSimilar = relaxed.find(
      (t) =>
        t.artist.trim().toLowerCase() !== seedArtist &&
        ((seedGenre && t.genre.trim().toLowerCase() === seedGenre) ||
          (seedMood && t.mood.trim().toLowerCase() === seedMood))
    );
    return differentArtistSimilar ?? relaxed[0];
  }

  return null;
}

/**
 * Merges recent history, local library matches, and remote live suggestions
 * into a crisp, deduplicated autocomplete list as the user types.
 */
export function mergeSearchSuggestions(
  rawQuery: string,
  localTracks: Track[],
  remoteItems: RemoteSuggestionItem[],
  searchHistory: string[],
  limit = 8
): SearchSuggestion[] {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return [];

  const out: SearchSuggestion[] = [];
  const seen = new Set<string>();

  const pushUnique = (s: SearchSuggestion) => {
    const key = `${s.type}:${s.label.trim().toLowerCase()}`;
    if (seen.has(key) || out.length >= limit) return;
    seen.add(key);
    out.push(s);
  };

  // 1. Matching recent searches (max 2)
  let histAdded = 0;
  for (const h of searchHistory) {
    if (h.toLowerCase().includes(q) && h.toLowerCase() !== q) {
      pushUnique({
        id: `hist-${h}`,
        type: 'query',
        label: h,
        subtitle: 'Recent search',
      });
      histAdded++;
      if (histAdded >= 2) break;
    }
  }

  // 2. Remote live songs/artists/genres (prioritize full-length songs & artists)
  for (const r of remoteItems) {
    if (out.length >= limit) break;
    pushUnique({
      id: r.id,
      type: r.type,
      label: r.label,
      subtitle: r.subtitle,
      coverUrl: r.coverUrl,
      track: r.item ? mapOnlineItemToTrack(r.item) : undefined,
    });
  }

  // 3. Matching local/library tracks
  for (const t of localTracks) {
    if (out.length >= limit) break;
    const hit =
      t.title.toLowerCase().includes(q) ||
      t.artist.toLowerCase().includes(q) ||
      t.genre.toLowerCase().includes(q);
    if (hit) {
      pushUnique({
        id: `loc-${t.id}`,
        type: 'song',
        label: t.title,
        subtitle: `${t.artist} · ${t.localFileUrl ? 'Local' : 'In library'}`,
        coverUrl: t.coverUrl,
        track: t,
      });
    }
  }

  return out;
}
