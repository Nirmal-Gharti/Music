import type {
  AccountProfile,
  DownloadEntry,
  EqualizerPreset,
  ListeningEvent,
  Playlist,
  Track,
  TrackComment,
} from '../types/media';

export const HERO_BANNER_URL =
  '/src/assets/images/hero_midnight_studio_1798615227575.jpg';

export const EQ_FREQUENCIES = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];

export const EQ_LABELS = ['32', '64', '125', '250', '500', '1K', '2K', '4K', '8K', '16K'];

export const DEFAULT_EQ_PRESETS: EqualizerPreset[] = [
  {
    id: 'flat',
    name: 'Flat Reference',
    category: 'genre',
    bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    fxPatch: { bassBoost: 0, reverb: 0, reverbRoom: 'studio', delay: 0, stereoWidth: 100, tubeWarmth: 0, compressor: 18, makeupGainDb: 0, spatial8d: false, playbackRate: 1, preservePitch: true },
  },
  {
    id: 'bass',
    name: 'Deep Sub Bass',
    category: 'genre',
    bands: [7, 5.5, 4, 2, 0, 0, 1, 2, 2.5, 1.5],
    fxPatch: { bassBoost: 55, reverb: 8, stereoWidth: 120, tubeWarmth: 18, compressor: 42, makeupGainDb: 1, spatial8d: false, playbackRate: 1, preservePitch: true },
  },
  {
    id: 'vocal',
    name: 'Vocal Air',
    category: 'genre',
    bands: [-2, -1, 0, 1, 3, 4.5, 4, 3, 2, 1.5],
    fxPatch: { bassBoost: 8, reverb: 14, reverbRoom: 'studio', stereoWidth: 118, tubeWarmth: 12, compressor: 35, playbackRate: 1, preservePitch: true },
  },
  {
    id: 'electronic',
    name: 'Club System',
    category: 'genre',
    bands: [5.5, 4, 1.5, 0, -1, 1, 3, 4.5, 4, 3.5],
    fxPatch: { bassBoost: 48, reverb: 18, reverbRoom: 'club', delay: 12, delayTimeMs: 260, stereoWidth: 138, tubeWarmth: 14, compressor: 55, makeupGainDb: 1.5, playbackRate: 1, preservePitch: true },
  },
  {
    id: 'late-night',
    name: 'Late Night',
    category: 'genre',
    bands: [3, 2.5, 1.5, 0.5, 0, -1, -1.5, -2.5, -3.5, -4.5],
    fxPatch: { bassBoost: 22, reverb: 22, reverbRoom: 'studio', stereoWidth: 110, tubeWarmth: 26, compressor: 60, playbackRate: 1, preservePitch: true },
  },
  {
    id: 'acoustic',
    name: 'Warm Analog',
    category: 'genre',
    bands: [1.5, 2.5, 2, 1, 0, 1, 2, 3, 2.5, 1],
    fxPatch: { bassBoost: 15, reverb: 16, reverbRoom: 'hall', stereoWidth: 122, tubeWarmth: 38, compressor: 28, playbackRate: 1, preservePitch: true },
  },
  {
    id: 'vibe-slowed',
    name: 'Slowed + Reverb',
    category: 'vibe',
    bands: [4.5, 3.5, 2, 0.5, -0.5, 0, 0.5, 1.5, 0, -1.5],
    fxPatch: { bassBoost: 35, reverb: 58, reverbRoom: 'cathedral', delay: 18, delayTimeMs: 380, delayFeedback: 34, stereoWidth: 148, tubeWarmth: 24, compressor: 30, spatial8d: false, playbackRate: 0.85, preservePitch: false },
  },
  {
    id: 'vibe-nightcore',
    name: 'Nightcore',
    category: 'vibe',
    bands: [2.5, 2, 0.5, -0.5, 0.5, 2, 3, 3.5, 3, 2.5],
    fxPatch: { bassBoost: 25, reverb: 15, reverbRoom: 'club', delay: 10, stereoWidth: 130, tubeWarmth: 10, compressor: 48, spatial8d: false, playbackRate: 1.25, preservePitch: false },
  },
  {
    id: 'vibe-8d',
    name: '8D Immersion',
    category: 'vibe',
    bands: [3, 2.5, 1, 0, 0.5, 1.5, 2, 3, 2.5, 2],
    fxPatch: { bassBoost: 28, reverb: 38, reverbRoom: 'hall', delay: 14, stereoWidth: 165, tubeWarmth: 12, compressor: 34, spatial8d: true, spatialSpeed: 0.16, spatialDepth: 88, playbackRate: 1, preservePitch: true },
  },
  {
    id: 'vibe-lofi',
    name: 'Lo-Fi Tape',
    category: 'vibe',
    bands: [2, 3, 3, 1.5, 0.5, -1, -2.5, -4, -5.5, -7],
    fxPatch: { bassBoost: 24, reverb: 28, reverbRoom: 'studio', delay: 20, delayTimeMs: 340, delayFeedback: 28, stereoWidth: 88, tubeWarmth: 58, compressor: 44, spatial8d: false, playbackRate: 0.96, preservePitch: false },
  },
  {
    id: 'vibe-hall',
    name: 'Concert Hall',
    category: 'vibe',
    bands: [2, 1.5, 1, 0, 0.5, 1, 2, 2.5, 2, 1.5],
    fxPatch: { bassBoost: 14, reverb: 52, reverbRoom: 'hall', delay: 10, delayTimeMs: 280, stereoWidth: 160, tubeWarmth: 8, compressor: 24, spatial8d: false, playbackRate: 1, preservePitch: true },
  },
  { id: 'hp-open', name: 'Open-Back Studio (HD 650)', category: 'headphone', bands: [3, 2, 1, 0, -0.5, 0, 1.5, 2.5, 2, 1.5] },
  { id: 'hp-iem', name: 'Harman In-Ear Monitor', category: 'headphone', bands: [4, 3, 0, -1, 0, 1, 2.5, 3, 2, 0] },
  { id: 'hp-anc', name: 'Over-Ear ANC Balanced', category: 'headphone', bands: [-2, -3, -1, 0, 1, 2, 2.5, 3, 3.5, 2] },
];

export const ACCOUNT_PROFILES: AccountProfile[] = [
  { id: 'guest', name: 'Guest (Device)', handle: '@this-device', mode: 'guest', accent: '#3b82f6' },
];

// All demo/synthetic preview tracks (Glass Harbor, etc.) have been removed so only real online music & user imports appear.
export const SEED_TRACKS: Track[] = [];
export const SEED_PLAYLISTS: Playlist[] = [];
export const SEED_DOWNLOADS: DownloadEntry[] = [];
export const SEED_COMMENTS: Record<string, TrackComment[]> = {};

export const DEFAULT_SYNTH_PRESET = {
  bpm: 96,
  rootMidi: 57,
  scale: [0, 2, 3, 5, 7, 10],
  chords: [[0, 3, 7]],
  waveform: 'sine' as OscillatorType,
  bassWaveform: 'triangle' as OscillatorType,
  padWarmth: 0.5,
  moodEnergy: 0.5,
};

export function createSeedListeningHistory(): ListeningEvent[] {
  return [];
}
