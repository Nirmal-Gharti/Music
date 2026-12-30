import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampLyricOffset,
  formatLrcTimestamp,
  getActiveLyricState,
  parseLrc,
  serializeLrc,
} from './lyricsEngine';
import {
  computeCrossfadeGains,
  estimateMediaSizeBytes,
  findSkippableSegment,
  getNextTrackId,
  getPreviousAction,
  planCacheEviction,
  reorderQueue,
  resolvePlaybackSource,
} from './playbackLogic';
import {
  aggregateListeningInsights,
  formatBytes,
  formatDuration,
  validateBackupPayload,
} from './analyticsLogic';
import {
  formatCompactCount,
  mapOnlineItemToTrack,
} from './onlineAdapter';
import {
  mergeSearchSuggestions,
  normalizeSongTitle,
  pickNextSimilarTrack,
  rankSimilarTracks,
} from './recommendations';
import {
  buildOfficialPlatformLinks,
  isTrackDownloadPermitted,
  isYouTubeEngineTrack,
} from '../sources/sourceRegistry';
import {
  parseId3v2Buffer,
  parseTrackFilename,
} from './localAudioTags';
import type { DownloadEntry, ListeningEvent, SkipRules, Track } from '../types/media';

const defaultSkipRules: SkipRules = {
  intro: 'skip',
  sponsor: 'skip',
  outro: 'notify',
  silence: 'skip',
  talking: 'ignore',
};

const sampleTrack: Track = {
  id: 't1',
  title: 'Night Signal',
  artist: 'Aria Patel',
  album: 'Nocturne',
  year: 2026,
  genre: 'Ambient',
  mood: 'Focus',
  kind: 'song',
  durationSec: 210,
  plays: 100,
  likes: 20,
  dislikes: 1,
  hasVideo: false,
  accentHex: '#3b82f6',
  accentRgb: '59, 130, 246',
  secondaryHex: '#0f172a',
  artPattern: 'rings',
  segments: [
    { id: 's1', category: 'intro', startSec: 0, endSec: 8, label: 'Intro' },
    { id: 's2', category: 'sponsor', startSec: 40, endSec: 58, label: 'Sponsor read' },
    { id: 's3', category: 'outro', startSec: 195, endSec: 210, label: 'Outro' },
  ],
  synth: {
    bpm: 84,
    rootMidi: 57,
    scale: [0, 2, 3, 7, 10],
    chords: [[0, 3, 7]],
    waveform: 'sine',
    bassWaveform: 'triangle',
    padWarmth: 0.6,
    moodEnergy: 0.4,
  },
};

test('parseLrc parses timestamps, sorts lines, and round-trips cleanly', () => {
  const raw = `
[00:12.50] Midnight lights drift slow
[00:05.00] Open window quiet breeze
[00:20.00] Hold the silence close
`;
  const parsed = parseLrc(raw);
  assert.equal(parsed.length, 3);
  assert.equal(parsed[0].timeMs, 5000);
  assert.equal(parsed[0].text, 'Open window quiet breeze');
  assert.ok(parsed[0].words && parsed[0].words.length === 4);

  const serialized = serializeLrc(parsed);
  assert.match(serialized, /\[00:05\.00\] Open window quiet breeze/);
  assert.equal(formatLrcTimestamp(65430), '[01:05.43]');
});

test('getActiveLyricState detects interlude breaks, active words, and applies offset', () => {
  const lines = parseLrc('[00:06.00] First line here\n[00:20.00] Second line later');
  const intro = getActiveLyricState(lines, 2, 0);
  assert.equal(intro.activeIndex, -1);
  assert.equal(intro.isInterlude, true);

  const singing = getActiveLyricState(lines, 7, 0);
  assert.equal(singing.activeIndex, 0);
  assert.equal(singing.isInterlude, false);

  const gap = getActiveLyricState(lines, 15, 0);
  assert.equal(gap.isInterlude, true);
  assert.ok(gap.interludeProgress > 0 && gap.interludeProgress < 1);

  const shifted = getActiveLyricState(lines, 4.5, 2000);
  assert.equal(shifted.activeIndex, 0);
  assert.equal(clampLyricOffset(25000), 10000);
});

test('resolvePlaybackSource prioritizes local > offline > cache > stream', () => {
  const localTrack: Track = { ...sampleTrack, localFileUrl: 'blob:local' };
  assert.equal(resolvePlaybackSource(localTrack, [], true).origin, 'local');

  const downloads: DownloadEntry[] = [
    {
      trackId: 't1',
      status: 'completed',
      progress: 100,
      quality: 'high',
      includeVideo: false,
      sizeBytes: 5_000_000,
      downloadedAt: 100,
      storageType: 'cache',
    },
  ];
  assert.equal(resolvePlaybackSource(sampleTrack, downloads, true).origin, 'cache');

  downloads.push({
    trackId: 't1',
    status: 'completed',
    progress: 100,
    quality: 'lossless',
    includeVideo: false,
    sizeBytes: 24_000_000,
    downloadedAt: 200,
    storageType: 'offline',
  });
  assert.equal(resolvePlaybackSource(sampleTrack, downloads, true).origin, 'offline');
  assert.equal(resolvePlaybackSource(sampleTrack, [], true).available, false);
  assert.equal(resolvePlaybackSource(sampleTrack, [], true, true).origin, 'offline');
  assert.equal(resolvePlaybackSource(sampleTrack, [], false).origin, 'stream');
});

test('findSkippableSegment respects category rules and ignored IDs', () => {
  const hit = findSkippableSegment(sampleTrack.segments, 45, defaultSkipRules);
  assert.equal(hit?.segment.id, 's2');
  assert.equal(hit?.action, 'skip');

  const notify = findSkippableSegment(sampleTrack.segments, 200, defaultSkipRules);
  assert.equal(notify?.action, 'notify');

  const skippedOnce = findSkippableSegment(
    sampleTrack.segments,
    45,
    defaultSkipRules,
    new Set(['s2'])
  );
  assert.equal(skippedOnce, null);
});

test('queue reordering, navigation, crossfade, and cache eviction behave correctly', () => {
  assert.deepEqual(reorderQueue(['a', 'b', 'c'], 0, 2), ['b', 'c', 'a']);
  assert.equal(getNextTrackId(['a', 'b', 'c'], 'b', 'off', false), 'c');
  assert.equal(getNextTrackId(['a', 'b', 'c'], 'c', 'off', false), null);
  assert.equal(getNextTrackId(['a', 'b', 'c'], 'c', 'all', false), 'a');
  assert.equal(getNextTrackId(['a', 'b', 'c'], 'b', 'one', true), 'b');
  assert.deepEqual(getPreviousAction(['a', 'b'], 'b', 10, 'off'), { type: 'restart' });
  assert.deepEqual(getPreviousAction(['a', 'b'], 'b', 1, 'off'), { type: 'track', trackId: 'a' });

  const mid = computeCrossfadeGains(0.5);
  assert.ok(Math.abs(mid.outgoing - mid.incoming) < 0.001);
  assert.ok(estimateMediaSizeBytes(200, 'lossless') > estimateMediaSizeBytes(200, 'low'));

  const cacheEntries: DownloadEntry[] = [
    {
      trackId: 'old',
      status: 'completed',
      progress: 100,
      quality: 'high',
      includeVideo: false,
      sizeBytes: 60 * 1024 * 1024,
      downloadedAt: 100,
      storageType: 'cache',
    },
    {
      trackId: 'new',
      status: 'completed',
      progress: 100,
      quality: 'high',
      includeVideo: false,
      sizeBytes: 60 * 1024 * 1024,
      downloadedAt: 200,
      storageType: 'cache',
    },
    {
      trackId: 'perm',
      status: 'completed',
      progress: 100,
      quality: 'high',
      includeVideo: false,
      sizeBytes: 80 * 1024 * 1024,
      downloadedAt: 50,
      storageType: 'offline',
    },
  ];
  const eviction = planCacheEviction(cacheEntries, 100);
  assert.deepEqual(eviction.evictedTrackIds, ['old']);
});

test('analytics aggregation, formatters, and backup validation work accurately', () => {
  const now = Date.now();
  const events: ListeningEvent[] = [
    { id: '1', trackId: 't1', artist: 'Aria Patel', genre: 'Ambient', durationListenedSec: 600, timestamp: now - 1000 },
    { id: '2', trackId: 't1', artist: 'Aria Patel', genre: 'Ambient', durationListenedSec: 1200, timestamp: now - 2000 },
  ];
  const summary = aggregateListeningInsights(events, [sampleTrack], 'month', now);
  assert.equal(summary.totalMinutes, 30);
  assert.equal(summary.totalPlays, 2);
  assert.equal(summary.topTracks[0].track.id, 't1');
  assert.equal(summary.genreBreakdown[0].percentage, 100);

  assert.equal(formatDuration(125), '2:05');
  assert.equal(formatDuration(3665), '1:01:05');
  assert.equal(formatBytes(1024 * 1024 * 5), '5.0 MB');

  assert.equal(validateBackupPayload(null).valid, false);
  assert.equal(validateBackupPayload({ app: 'other', version: 1 }).valid, false);
  assert.equal(
    validateBackupPayload({ app: 'cadence', version: 1, playlists: [], likedTrackIds: [] }).valid,
    true
  );
});

test('mapOnlineItemToTrack normalizes full-length Audius, YouTube Music, and iTunes preview tracks cleanly', () => {
  const audius = mapOnlineItemToTrack({
    id: 'au-ng9rl',
    provider: 'audius',
    title: 'Midnight Lofi',
    artist: 'LoFi Producer',
    album: 'Chill',
    year: 2026,
    genre: 'Lo-Fi',
    mood: 'Peaceful',
    kind: 'song',
    durationSec: 334,
    audiusTrackId: 'ng9rl',
    streamUrl: '/api/audio-stream/ng9rl',
    isFullTrack: true,
    views: 1500000,
    externalUrl: 'https://audius.co/test/midnight-lofi',
  });
  assert.equal(audius.onlineProvider, 'audius');
  assert.equal(audius.hasVideo, false);
  assert.equal(audius.isFullTrack, true);
  assert.equal(audius.audiusTrackId, 'ng9rl');
  assert.equal(audius.streamUrl, '/api/audio-stream/ng9rl');
  assert.equal(formatCompactCount(audius.plays), '1.5M');

  const yt = mapOnlineItemToTrack({
    id: 'yt-dQw4w9WgXcQ',
    provider: 'youtube',
    title: 'Official Song',
    artist: 'Test Artist',
    album: 'YouTube Music',
    year: 2026,
    genre: 'Pop',
    kind: 'song',
    durationSec: 213,
    youtubeVideoId: 'dQw4w9WgXcQ',
    isFullTrack: true,
    externalUrl: 'https://music.youtube.com/watch?v=dQw4w9WgXcQ',
  });
  assert.equal(yt.onlineProvider, 'youtube');
  assert.equal(yt.youtubeVideoId, 'dQw4w9WgXcQ');
  assert.equal(yt.isFullTrack, true);
  assert.equal(yt.durationSec, 213);
  assert.equal(yt.sourceLabel, 'YouTube Music · Official Video');

  const itunes = mapOnlineItemToTrack({
    id: 'it-12345',
    provider: 'itunes',
    title: 'Yellow',
    artist: 'Coldplay',
    album: 'Parachutes',
    year: 2000,
    genre: 'Alternative',
    kind: 'song',
    durationSec: 0,
    isFullTrack: false,
    audioPreviewUrl: 'https://audio-ssl.itunes.apple.com/preview.m4a',
  });
  assert.equal(itunes.onlineProvider, 'itunes');
  assert.equal(itunes.hasVideo, false);
  assert.equal(itunes.isFullTrack, false);
  assert.equal(itunes.durationSec, 30);
  assert.equal(itunes.sourceLabel, '30s preview');
  assert.equal(formatCompactCount(4200), '4.2K');

  const archive = mapOnlineItemToTrack({
    id: 'ar-012345abcdef',
    provider: 'archive',
    title: 'Swing Low',
    artist: 'Cocolixe',
    album: 'Another Day, Another Way',
    year: 2012,
    genre: 'Open Audio',
    kind: 'song',
    durationSec: 200,
    archiveId: 'NS050',
    archiveFile: '03-NS050-Cocolixe_Swing-Low.mp3',
    isFullTrack: true,
    views: 50000,
  });
  assert.equal(archive.onlineProvider, 'archive');
  assert.equal(archive.archiveId, 'NS050');
  assert.equal(archive.isFullTrack, true);
  assert.equal(archive.streamUrl, '/api/archive-stream/NS050/03-NS050-Cocolixe_Swing-Low.mp3');
  assert.equal(archive.sourceLabel, 'Internet Archive · Free MP3');
  assert.equal(archive.downloadAllowed, true);
});

test('rankSimilarTracks prioritizes same artist, genre, mood, and excludes seed', () => {
  const candidates: Track[] = [
    sampleTrack,
    {
      ...sampleTrack,
      id: 't-same-both',
      title: 'Signal Echo',
      artist: 'Aria Patel',
      genre: 'Ambient',
      mood: 'Focus',
      synth: { ...sampleTrack.synth, bpm: 86 },
    },
    {
      ...sampleTrack,
      id: 't-same-genre',
      title: 'Quiet Rain',
      artist: 'Other Artist',
      genre: 'Ambient',
      mood: 'Focus',
      synth: { ...sampleTrack.synth, bpm: 88 },
    },
    {
      ...sampleTrack,
      id: 't-unrelated',
      title: 'Heavy Drum',
      artist: 'Rock Band',
      genre: 'Metal',
      mood: 'Energy',
      year: 2012,
      synth: { ...sampleTrack.synth, bpm: 155 },
    },
    {
      ...sampleTrack,
      id: 't-podcast',
      title: 'Podcast Ep',
      kind: 'podcast',
    },
  ];

  const ranked = rankSimilarTracks(sampleTrack, candidates, 10);
  assert.equal(ranked.some((t) => t.id === sampleTrack.id), false);
  assert.equal(ranked.some((t) => t.id === 't-podcast'), false);
  assert.equal(ranked[0].id, 't-same-both');
  assert.equal(ranked[1].id, 't-same-genre');
  assert.equal(ranked[ranked.length - 1].id, 't-unrelated');
});

test('mergeSearchSuggestions deduplicates and blends history, remote, and local matches', () => {
  const merged = mergeSearchSuggestions(
    'night',
    [sampleTrack],
    [
      {
        id: 'rem-1',
        type: 'song',
        label: 'Night Sky',
        subtitle: 'Artist A · Full track',
        item: {
          id: 'au-abc12',
          provider: 'audius',
          title: 'Night Sky',
          artist: 'Artist A',
          album: 'Night',
          year: 2026,
          genre: 'Ambient',
          kind: 'song',
          durationSec: 210,
          audiusTrackId: 'abc12',
          isFullTrack: true,
        },
      },
      {
        id: 'rem-dup',
        type: 'song',
        label: 'Night Signal',
        subtitle: 'Duplicate',
      },
    ],
    ['Night Signal remix', 'jazz'],
    6
  );

  assert.ok(merged.length >= 2);
  assert.equal(merged[0].type, 'query');
  assert.equal(merged[0].label, 'Night Signal remix');
  assert.ok(merged.some((s) => s.label === 'Night Sky' && s.track?.isFullTrack === true));
  const signalCount = merged.filter((s) => s.label.toLowerCase() === 'night signal').length;
  assert.equal(signalCount, 1);
});

test('normalizeSongTitle and pickNextSimilarTrack pick similar different songs without duplicates', () => {
  assert.equal(
    normalizeSongTitle('Night Signal (Official Video) [Lyrics]'),
    normalizeSongTitle('Night Signal (Slowed + Reverb)')
  );

  const candidates: Track[] = [
    sampleTrack,
    {
      ...sampleTrack,
      id: 't-dup-edition',
      title: 'Night Signal (Official Audio)',
      artist: 'Aria Patel',
    },
    {
      ...sampleTrack,
      id: 't-same-artist',
      title: 'Deep Horizon',
      artist: 'Aria Patel',
      genre: 'Ambient',
      mood: 'Focus',
    },
    {
      ...sampleTrack,
      id: 't-diff-artist-similar',
      title: 'Quiet Rain',
      artist: 'Different Producer',
      genre: 'Ambient',
      mood: 'Focus',
      synth: { ...sampleTrack.synth, bpm: 88 },
    },
    {
      ...sampleTrack,
      id: 't-metal',
      title: 'Thunder Smash',
      artist: 'Rock Band',
      genre: 'Metal',
      mood: 'Energy',
      synth: { ...sampleTrack.synth, bpm: 165 },
    },
  ];

  // Must skip seed, duplicate edition, and prefer different artist with matching vibe
  const pick1 = pickNextSimilarTrack(sampleTrack, candidates, [], [], {
    preferDifferentArtist: true,
  });
  assert.equal(pick1?.id, 't-diff-artist-similar');

  // Once t-diff-artist-similar was just played, must pick next non-duplicate similar track
  const pick2 = pickNextSimilarTrack(
    sampleTrack,
    candidates,
    ['t-diff-artist-similar'],
    ['Quiet Rain'],
    { preferDifferentArtist: true }
  );
  assert.equal(pick2?.id, 't-same-artist');
});

test('isTrackDownloadPermitted strictly honors Jamendo, Audius, Archive, YouTube, and local licenses', () => {
  assert.equal(isTrackDownloadPermitted({ onlineProvider: 'youtube' }), false);
  assert.equal(isTrackDownloadPermitted({ onlineProvider: 'itunes', audioPreviewUrl: 'https://a.mzstatic.com/x.m4a' }), false);
  assert.equal(isTrackDownloadPermitted({ onlineProvider: 'audius', audiusTrackId: 'abc', downloadAllowed: false }), false);
  assert.equal(isTrackDownloadPermitted({ onlineProvider: 'audius', audiusTrackId: 'abc', downloadAllowed: true }), true);
  assert.equal(isTrackDownloadPermitted({ onlineProvider: 'jamendo', jamendoTrackId: '1234', downloadAllowed: false }), false);
  assert.equal(isTrackDownloadPermitted({ onlineProvider: 'jamendo', jamendoTrackId: '1234', downloadAllowed: true }), true);
  assert.equal(isTrackDownloadPermitted({ onlineProvider: 'soundcloud', soundcloudTrackId: '567', downloadAllowed: false }), false);
  assert.equal(isTrackDownloadPermitted({ onlineProvider: 'soundcloud', soundcloudTrackId: '567', downloadAllowed: true }), true);
  assert.equal(isTrackDownloadPermitted({ onlineProvider: 'archive', archiveId: 'NS050' }), true);
  assert.equal(isTrackDownloadPermitted({ localFileUrl: 'blob:local-1' }), true);

  const links = buildOfficialPlatformLinks({
    title: 'Resonance',
    artist: 'Home',
    onlineProvider: 'audius',
    externalUrl: 'https://audius.co/home/resonance',
  });
  assert.match(links.youtubeUrl, /^https:\/\/music\.youtube\.com\/search\?q=/);
  assert.match(links.spotifyUrl, /^https:\/\/open\.spotify\.com\/search\//);
  assert.match(links.appleMusicUrl, /^https:\/\/music\.apple\.com\/search\?term=/);
});

test('parseTrackFilename and parseId3v2Buffer extract metadata cleanly', () => {
  assert.deepEqual(parseTrackFilename('03 - Aria Patel - Midnight Horizon.mp3'), {
    artist: 'Aria Patel',
    title: 'Midnight Horizon',
  });

  const makeTextFrame = (id: string, text: string): number[] => {
    const payload = [0, ...Array.from(Buffer.from(text, 'utf8'))];
    const size = payload.length;
    return [
      id.charCodeAt(0),
      id.charCodeAt(1),
      id.charCodeAt(2),
      id.charCodeAt(3),
      (size >>> 24) & 0xff,
      (size >>> 16) & 0xff,
      (size >>> 8) & 0xff,
      size & 0xff,
      0,
      0,
      ...payload,
    ];
  };

  const frames = [
    ...makeTextFrame('TIT2', 'Mountain Echo'),
    ...makeTextFrame('TPE1', 'Kiran'),
    ...makeTextFrame('TALB', 'Himalaya Sessions'),
    ...makeTextFrame('TYER', '2025'),
    ...makeTextFrame('TCON', 'Acoustic'),
  ];
  const s = frames.length;
  const header = [
    0x49, 0x44, 0x33, 3, 0, 0,
    (s >>> 21) & 0x7f,
    (s >>> 14) & 0x7f,
    (s >>> 7) & 0x7f,
    s & 0x7f,
  ];
  const parsed = parseId3v2Buffer(new Uint8Array([...header, ...frames]));
  assert.equal(parsed.title, 'Mountain Echo');
  assert.equal(parsed.artist, 'Kiran');
  assert.equal(parsed.album, 'Himalaya Sessions');
  assert.equal(parsed.year, 2025);
  assert.equal(parsed.genre, 'Acoustic');
});

test('Google Search tracks resolve playback engine and license rules cleanly', () => {
  const ggYoutube = mapOnlineItemToTrack({
    id: 'gg-1',
    provider: 'google',
    title: 'Chitthi Bhitra',
    artist: 'Sajjan Raj Vaidya',
    album: 'Google Web Search',
    year: 2018,
    genre: 'Indie',
    kind: 'song',
    durationSec: 260,
    youtubeVideoId: 'GrlAuo7W28A',
    googleSourceUrl: 'https://www.youtube.com/watch?v=GrlAuo7W28A',
    googleResolvedVia: 'youtube',
    downloadAllowed: false,
  });
  assert.equal(isYouTubeEngineTrack(ggYoutube), true);
  assert.equal(isTrackDownloadPermitted(ggYoutube), false);
  assert.equal(ggYoutube.sourceLabel, 'Google Search · YouTube Play');

  const ggAudius = mapOnlineItemToTrack({
    id: 'gg-2',
    provider: 'google',
    title: 'Open Horizon',
    artist: 'Libre Artist',
    album: 'Commons',
    year: 2025,
    genre: 'Ambient',
    kind: 'song',
    durationSec: 210,
    audiusTrackId: 'abc99',
    googleSourceUrl: 'https://audius.co/libre/open-horizon',
    googleResolvedVia: 'audius',
    downloadAllowed: true,
  });
  assert.equal(isYouTubeEngineTrack(ggAudius), false);
  assert.equal(isTrackDownloadPermitted(ggAudius), true);
  assert.equal(ggAudius.streamUrl, '/api/audio-stream/abc99');
});

