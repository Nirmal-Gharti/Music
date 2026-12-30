export interface ArchitectureLayer {
  id: string;
  number: string;
  title: string;
  tagline: string;
  accent: string;
  responsibilities: string[];
  inputs: string[];
  outputs: string[];
  fallbackContract: string;
}

export interface DataModelSpec {
  id: string;
  name: string;
  purpose: string;
  fields: Array<{ name: string; type: string; note: string }>;
}

export interface RoadmapPhase {
  id: string;
  phase: string;
  title: string;
  goal: string;
  milestones: Array<{ id: string; text: string }>;
}

export interface TradeOffItem {
  id: string;
  topic: string;
  decision: string;
  tradeOff: string;
  mitigation: string;
}

export interface FlowWalkthrough {
  id: string;
  title: string;
  summary: string;
  steps: Array<{ label: string; detail: string; stateTag: string }>;
}

export const ARCHITECTURE_LAYERS: ArchitectureLayer[] = [
  {
    id: 'layer-ui',
    number: '01',
    title: 'Presentation & Adaptive Shell',
    tagline: 'OLED-ready interface, responsive thumb ergonomics, switchable Now Playing styles',
    accent: '#4f86f7',
    responsibilities: [
      'Renders Home, Explore, Search, Library, Downloads, Insights, Rooms, and Settings views',
      'Maintains a persistent mini-player one tap away across every navigation route',
      'Applies dynamic artwork-extracted accent palettes and pure-black / dark / light themes',
      'Handles gestures, keyboard shortcuts, accessibility labels, and empty/loading/error states',
    ],
    inputs: ['Playback snapshot stream', 'Library & preference state', 'Active lyric line & word timings'],
    outputs: ['User transport commands', 'Queue mutations', 'Download/cache intents', 'EQ parameter updates'],
    fallbackContract: 'Zero-crash resilient media rendering with CSS artwork fallbacks and non-blocking error toasts.',
  },
  {
    id: 'layer-source',
    number: '02',
    title: 'Source & Provider Layer',
    tagline: 'Pluggable adapters for streaming catalogs, lyrics, charts, comments, and local storage',
    accent: '#35a682',
    responsibilities: [
      'Normalizes search results, metadata, recommendations, charts, and comments behind one contract',
      'Queries multiple lyric providers in priority order (LrcLib → Musixmatch → NetEase → Local)',
      'Scans user-chosen local device folders so offline files behave identically to cloud tracks',
      'Exposes segment skip rules (intros, sponsors, outros, silences, talking breaks)',
    ],
    inputs: ['Search queries & filters', 'Track identifiers', 'Provider priority & proxy config'],
    outputs: ['Normalized Track & Album records', 'Resolved stream descriptors', 'LyricsDocument payloads'],
    fallbackContract: 'Automatic retry with exponential backoff followed by seamless failover to the next healthy provider.',
  },
  {
    id: 'layer-engine',
    number: '03',
    title: 'Playback & Audio Engine',
    tagline: 'Unified audio/video state machine, DSP effects graph, and gapless queue controller',
    accent: '#8b5cf6',
    responsibilities: [
      'Coordinates play, pause, seek, shuffle, repeat, and radio auto-continuation',
      'Switches cleanly between Audio Mode and HD Video / PiP Mode without losing playback timestamp',
      'Processes audio through 10-band EQ, bass boost, reverb, delay, 8D spatial orbit, and loudness normalization',
      'Persists active queue, position, and playback speed for crash-safe session recovery',
    ],
    inputs: ['Resolved media source URI', 'AudioEffectsState parameters', 'SkipRules configuration'],
    outputs: ['Live timecode & buffering events', 'FFT frequency frames for visualizers', 'Completed play events'],
    fallbackContract: 'If a video stream drops or fails to decode, auto-demotes to audio-only stream at the same timestamp.',
  },
  {
    id: 'layer-cache',
    number: '04',
    title: 'Caching & Download Manager',
    tagline: 'Strict separation between ephemeral stream cache and permanent offline library',
    accent: '#d98a4a',
    responsibilities: [
      'Enforces source resolution order: Local File → Permanent Download → Temporary Cache → Live Stream',
      'Queues downloads with pause, resume, retry, quality tier selection, and Wi-Fi-only gating',
      'Evicts oldest temporary cache chunks when storage exceeds cacheLimitMb (never touching offline downloads)',
      'Tracks accurate storage usage breakdown across audio, video, cache, and local imports',
    ],
    inputs: ['Download requests & quality tier', 'Network connectivity status', 'Storage budget limits'],
    outputs: ['Download progress & status updates', 'Playable offline handles', 'Storage utilization metrics'],
    fallbackContract: 'Gracefully pauses queued downloads when connectivity drops or Wi-Fi-only policy triggers.',
  },
  {
    id: 'layer-library',
    number: '05',
    title: 'Personal Library, Sync & Preferences',
    tagline: 'Local-first privacy store, multi-account profiles, backups, and on-device insights',
    accent: '#c46a5c',
    responsibilities: [
      'Stores playlists, likes, pinned items, followed artists, history, and custom lyrics locally by default',
      'Computes Wrapped-style monthly and yearly analytics privately on-device with zero telemetry upload',
      'Exports and validates complete portable JSON backups for device transfer or restore',
      'Synchronizes Listen Together room playback state across connected peers in real time',
    ],
    inputs: ['User edits & playlist mutations', 'ListeningEvent logs', 'Backup JSON imports', 'Room sync messages'],
    outputs: ['Persistent state snapshots', 'Aggregated ListeningSummary', 'Exported portable backup files'],
    fallbackContract: 'Schema validation rejects malformed imports before mutating existing user library state.',
  },
];

export const ASCII_ARCHITECTURE_DIAGRAM = `┌────────────────────────────────────────────────────────────────────────────┐
│  01. PRESENTATION & ADAPTIVE SHELL                                         │
│      Home · Explore · Search · Library · Downloads · Insights · Rooms      │
│      Persistent Mini-Player  <->  Full Now Playing (4 Styles + PiP Video)  │
└──────────────────────────────────┬─────────────────────────────────────────┘
                                   │ commands / state snapshots
┌──────────────────────────────────▼─────────────────────────────────────────┐
│  02. EXTENSIBILITY & PREFERENCES LAYER                                     │
│      Themes (OLED/Dark/Light) · Quality · Provider Priority · Skip Rules   │
│      Proxy Routing · Multi-Account Profiles · Portable JSON Backup/Restore │
└───────┬──────────────────────────┬──────────────────────────┬──────────────┘
        │                          │                          │
┌───────▼───────────────┐  ┌───────▼──────────────┐  ┌────────▼──────────────┐
│ 03. SOURCE & PROVIDER │  │ 04. PLAYBACK & AUDIO │  │ 05. CACHE & DOWNLOAD  │
│  Unified Adapter API  │  │  Queue & Crossfade   │  │  Permanent Offline    │
│  Streams · Metadata   │◄─┤  Audio <-> HD Video  │◄─┤  Temporary Cache      │
│  Multi-Source Lyrics  │  │  10-Band EQ + 8D DSP │  │  LRU Eviction Policy  │
│  Local Folder Scanner │  │  Sponsor Auto-Skip   │  │  Wi-Fi Only + Retries │
└───────┬───────────────┘  └───────┬──────────────┘  └────────┬──────────────┘
        │                          │                          │
        └──────────────────────────▼──────────────────────────┘
           LOCAL-FIRST STORE (History · Likes · Playlists · On-Device Stats)
           + OPTIONAL SYNC (Listen Together Rooms · Linked Cloud Accounts)`;

export const WIREFRAME_SCREENS = [
  {
    name: 'Home Feed',
    route: 'home',
    layout: 'Editorial hero banner -> Quick mood filters -> Continue Listening grid -> Daily Replay Mixes -> New Releases -> Dynamic Radio strip',
    mobileNote: 'Single-column scrollable feed with 44px+ touch rows and bottom mini-player pinned above tab bar.',
  },
  {
    name: 'Explore & Charts',
    route: 'explore',
    layout: 'Segmented filter (All / Charts / Videos / Moods / Podcasts) -> Ranked chart table with tabular plays -> Video showcase cards',
    mobileNote: 'Horizontal snap carousels for moods and videos; clean unboxed ranking numbers.',
  },
  {
    name: 'Universal Search',
    route: 'search',
    layout: 'Sticky search input + Ambient Mic Recognition button -> Category filter tabs -> Recent searches -> Unified results list',
    mobileNote: 'Keyboard-friendly top search input with one-tap mic launch for nearby song identification.',
  },
  {
    name: 'Now Playing Overlay',
    route: 'player',
    layout: 'Style switcher (Minimal / Dynamic / Lyric Focus / Waveform) -> Artwork or HD Video Stage -> Segment-marked seekbar -> Transport controls -> Integrated right drawer (Lyrics / Queue / EQ / Comments)',
    mobileNote: 'Full-screen sheet with swipe/close affordance and bottom tab switcher for Lyrics, Queue, and EQ.',
  },
  {
    name: 'Downloads & Cache',
    route: 'downloads',
    layout: 'Storage breakdown bar -> Segmented view (Offline Downloads / Stream Cache) -> Wi-Fi-only toggle & cache limit slider -> Actionable queue rows',
    mobileNote: 'Stacked storage summary with clear Pause / Resume / Retry / Delete controls.',
  },
  {
    name: 'Insights (Wrapped)',
    route: 'insights',
    layout: 'Month / Year switch -> 4 primary KPI counters -> Top Tracks & Top Artists columns -> Genre distribution & 24-hour activity chart',
    mobileNote: 'Compact 2x2 KPI grid followed by scrollable ranked lists; zero data leaves the device.',
  },
  {
    name: 'Listen Together',
    route: 'rooms',
    layout: 'Create / Join 6-char room code -> Active participant bar -> Real-time synced playback card -> Shared queue & room chat',
    mobileNote: 'Copyable room link, instant cross-tab broadcast sync, compact chat composer.',
  },
];

export const CONCEPTUAL_DATA_MODELS: DataModelSpec[] = [
  {
    id: 'dm-track',
    name: 'Track',
    purpose: 'Unified descriptor for streamed songs, official music videos, podcast episodes, and local device audio files.',
    fields: [
      { name: 'id, title, artist, album, year', type: 'identity', note: 'Stable cross-provider display metadata' },
      { name: 'kind, hasVideo, durationSec', type: 'media', note: 'Controls Audio/Video switching and seekbar bounds' },
      { name: 'accentHex, secondaryHex, coverUrl', type: 'visual', note: 'Drives live UI accent extraction and canvas backdrop' },
      { name: 'segments[]', type: 'skip', note: 'Start/end markers for intro, sponsor, outro, silence, talking' },
      { name: 'localFileUrl, sourceLabel', type: 'origin', note: 'Present when loaded directly from user device storage' },
      { name: 'plays, likes, dislikes', type: 'community', note: 'Engagement indicators including restored dislikes' },
    ],
  },
  {
    id: 'dm-playlist',
    name: 'Playlist',
    purpose: 'User-curated collection mixing cloud streams, videos, podcasts, and local tracks seamlessly.',
    fields: [
      { name: 'id, name, description', type: 'identity', note: 'Editable title and personal curation notes' },
      { name: 'trackIds[]', type: 'ordered list', note: 'Supports drag/button reordering without duplicating track payloads' },
      { name: 'pinned, coverAccent', type: 'ui', note: 'Surfaces favorites at the top of the Library' },
      { name: 'createdAt, updatedAt', type: 'timestamp', note: 'Used for sync conflict resolution and sorting' },
    ],
  },
  {
    id: 'dm-download',
    name: 'DownloadEntry',
    purpose: 'Tracks permanent offline downloads separately from ephemeral stream-while-playing cache entries.',
    fields: [
      { name: 'trackId, storageType', type: 'key', note: 'Distinguishes permanent offline from auto-evictable cache' },
      { name: 'status, progress, errorMessage', type: 'lifecycle', note: 'queued | downloading | paused | completed | failed' },
      { name: 'quality, includeVideo, sizeBytes', type: 'budget', note: 'Feeds accurate storage breakdown and LRU eviction' },
      { name: 'downloadedAt', type: 'timestamp', note: 'Determines eviction order for temporary stream cache' },
    ],
  },
  {
    id: 'dm-lyrics',
    name: 'LyricsDocument',
    purpose: 'Synchronized line-by-line and word-by-word lyrics with multi-source provenance and localization.',
    fields: [
      { name: 'trackId, provider, isCustom', type: 'source', note: 'lrclib | musixmatch | netease | local' },
      { name: 'synced, language', type: 'meta', note: 'Indicates timing support and source script' },
      { name: 'lines[].timeMs, text', type: 'sync', note: 'Primary LRC line anchor in milliseconds' },
      { name: 'lines[].words[]', type: 'karaoke', note: 'Per-word startMs/endMs for word-by-word progress' },
      { name: 'lines[].romanization, translation', type: 'locale', note: 'Optional phonetic script and translated text' },
    ],
  },
  {
    id: 'dm-queue',
    name: 'PlaybackQueue & State',
    purpose: 'Persisted listening session enabling crash recovery and smooth cross-device or room synchronization.',
    fields: [
      { name: 'queueIds[], currentTrackId', type: 'order', note: 'Active Up Next list and selected item' },
      { name: 'currentTimeSec, isPlaying, mode', type: 'transport', note: 'Preserves exact timestamp across Audio/Video toggle' },
      { name: 'shuffle, repeatMode', type: 'rules', note: 'off | all | one plus non-repeating shuffle selection' },
      { name: 'playbackOrigin', type: 'telemetry', note: 'local | offline | cache | stream' },
    ],
  },
  {
    id: 'dm-prefs',
    name: 'AppPreferences & AudioEffects',
    purpose: 'Centralized power-user configuration for appearance, audio DSP, routing, and privacy controls.',
    fields: [
      { name: 'theme, playerStyle', type: 'appearance', note: 'oled | dark | light | system and 4 player layouts' },
      { name: 'bands[10], bassBoost, reverb, delay', type: 'dsp', note: 'Real-time equalizer and spatial processing parameters' },
      { name: 'spatial8d, loudnessNormalize, crossfadeSec', type: 'dsp', note: 'Auto-pan orbit, compressor, and transition curve' },
      { name: 'skipRules, lyricProviderOrder, lyricOffsetMs', type: 'automation', note: 'Per-category skipping and lyric fallback chain' },
      { name: 'cacheLimitMb, wifiOnlyDownloads, proxyMode', type: 'network', note: 'Storage guardrails and routing preferences' },
    ],
  },
];

export const ROADMAP_PHASES: RoadmapPhase[] = [
  {
    id: 'phase-1',
    phase: 'Phase 1 · MVP',
    title: 'Core Playback & Local-First Library',
    goal: 'Ship a calm, ad-free listening core that runs offline-first with zero forced login.',
    milestones: [
      { id: 'm1', text: 'Unified Track model + Source Adapter contract with automatic fallback' },
      { id: 'm2', text: 'Queue management, shuffle, repeat, and crash-safe state persistence' },
      { id: 'm3', text: 'Guest-first onboarding, custom playlists, likes, and persistent mini-player' },
      { id: 'm4', text: 'OLED pure-black, dark, and light themes with responsive mobile tab bar' },
    ],
  },
  {
    id: 'phase-2',
    phase: 'Phase 2 · Core Experience',
    title: 'Video Mode, Lyrics & Offline Manager',
    goal: 'Elevate listening into a seamless multi-format media experience.',
    milestones: [
      { id: 'm5', text: 'One-tap Audio ↔ Video switching preserving exact playback timestamp' },
      { id: 'm6', text: 'Multi-source synced lyrics with word-by-word highlight and offset tuner' },
      { id: 'm7', text: 'Separate Temporary Stream Cache (LRU) and Permanent Offline Downloads' },
      { id: 'm8', text: 'Local file/folder importer unified inside library and playlists' },
    ],
  },
  {
    id: 'phase-3',
    phase: 'Phase 3 · Advanced Audio & Insights',
    title: 'Studio DSP, Sponsor Skipping & Private Analytics',
    goal: 'Deliver power-user customization without cluttering everyday listening.',
    milestones: [
      { id: 'm9', text: '10-band equalizer with headphone acoustic profiles and custom presets' },
      { id: 'm10', text: 'Spatial 8D audio, reverb, delay, loudness normalization, and crossfade' },
      { id: 'm11', text: 'Per-category non-music segment skipping with one-tap Undo toast' },
      { id: 'm12', text: 'On-device monthly/yearly Wrapped analytics and JSON backup/restore' },
    ],
  },
  {
    id: 'phase-4',
    phase: 'Phase 4 · Social & Polish',
    title: 'Listen Together Rooms & Storytelling',
    goal: 'Connect listeners while preserving privacy, speed, and design restraint.',
    milestones: [
      { id: 'm13', text: 'Real-time Listen Together rooms with synchronized transport and chat' },
      { id: 'm14', text: 'Shareable lyric quote card generator with album-matched PNG export' },
      { id: 'm15', text: 'Ambient microphone song recognition and multi-account profile switching' },
      { id: 'm16', text: '4 switchable Now Playing visual styles and floating PiP video window' },
    ],
  },
];

export const DESIGN_TRADEOFFS: TradeOffItem[] = [
  {
    id: 'to-1',
    topic: 'Local-First Storage vs. Cloud Sync',
    decision: 'Default every feature (history, stats, playlists, lyrics, backups) to local device storage.',
    tradeOff: 'Cross-device sync is not automatic out of the box without user action.',
    mitigation: 'Provide portable JSON backup/restore and optional account linking later with zero lock-in.',
  },
  {
    id: 'to-2',
    topic: 'Permanent Downloads vs. Stream Cache',
    decision: 'Maintain two strictly isolated buckets sharing one resolution interface.',
    tradeOff: 'Slightly more bookkeeping metadata and storage UI complexity.',
    mitigation: 'LRU eviction only ever touches temporary cache; offline downloads stay guaranteed playable on flights.',
  },
  {
    id: 'to-3',
    topic: 'Multiple Lyric Providers vs. Single Source',
    decision: 'Query LrcLib → Musixmatch → NetEase → Local custom LRC sequentially with per-track override.',
    tradeOff: 'Occasional timing drift between providers for the same track.',
    mitigation: 'Expose a live -200ms / +200ms sync offset adjuster persisted per user session plus custom LRC editing.',
  },
  {
    id: 'to-4',
    topic: 'Audio Effects DSP Complexity vs. Battery',
    decision: 'Route Web Audio graph cleanly with an instant Bypass toggle on the 10-band EQ & effects rack.',
    tradeOff: 'Convolver reverb and live FFT visualizers increase CPU/GPU draw on older devices.',
    mitigation: 'Respect prefers-reduced-motion, pause canvas animations when hidden, and keep DSP bypass one tap away.',
  },
  {
    id: 'to-5',
    topic: 'Automatic Sponsor Skipping Accuracy',
    decision: 'Offer per-category rules (Skip / Notify / Ignore) rather than a blunt global toggle.',
    tradeOff: 'Community segment timestamps can occasionally trim an artistic intro or outro.',
    mitigation: 'Show colored markers directly on the seekbar and present an immediate non-intrusive Undo toast after every skip.',
  },
];

export const FLOW_WALKTHROUGHS: FlowWalkthrough[] = [
  {
    id: 'flow-search-video-dl',
    title: 'Search → Filter → Play → Video → Download',
    summary: 'Core end-to-end discovery workflow preserving timestamp across mode switches.',
    steps: [
      { label: '01. Universal Search', detail: 'User types a track or artist; live suggestions appear instantly with category tabs.', stateTag: 'Ready' },
      { label: '02. Filter & Preview', detail: 'Filtering to Videos narrows results without losing query text; one tap starts instant audio playback.', stateTag: 'Playing' },
      { label: '03. Audio ↔ Video Switch', detail: 'Tapping Video mode switches the visual stage to HD video + subtitles at the exact current second.', stateTag: 'Synced' },
      { label: '04. Queue Download', detail: 'User saves track at Lossless/High tier; Offline Manager queues and moves it to Permanent Downloads.', stateTag: 'Offline' },
    ],
  },
  {
    id: 'flow-offline-drop',
    title: 'Offline Drop Mid-Song & Launch',
    summary: 'How playback remains uninterrupted when internet connectivity disappears.',
    steps: [
      { label: '01. Active Network Stream', detail: 'Track is playing from live network while buffered chunks populate the temporary stream cache.', stateTag: 'Stream' },
      { label: '02. Connectivity Lost', detail: 'App detects offline state without intrusive popups; buffered playback finishes smoothly.', stateTag: 'Degraded' },
      { label: '03. Next-Track Resolution', detail: 'Resolver checks Local → Offline → Cache. Uncached cloud tracks are clearly marked unavailable offline.', stateTag: 'Fallback' },
      { label: '04. Auto-Advance Option', detail: 'User can keep playing cached/downloaded tracks seamlessly or retry automatically when back online.', stateTag: 'Recovered' },
    ],
  },
  {
    id: 'flow-source-failure',
    title: 'Source Failure & Automatic Recovery',
    summary: 'Graceful failover across audio and lyric adapters with zero abrupt silence.',
    steps: [
      { label: '01. Primary Request Fails', detail: 'Primary stream or lyric adapter returns timeout/404; error is captured inside the Source Layer.', stateTag: 'Retry' },
      { label: '02. Provider Failover', detail: 'Engine automatically invokes the secondary provider in the configured priority chain.', stateTag: 'Failover' },
      { label: '03. Stream Demotion Safety', detail: 'If high-bitrate video fails, playback drops cleanly to audio-only while retaining timestamp.', stateTag: 'Protected' },
      { label: '04. Quiet Notification', detail: 'A subtle inline status message notes the fallback source with a one-tap manual override.', stateTag: 'Resolved' },
    ],
  },
  {
    id: 'flow-first-run',
    title: 'First-Run Guest Onboarding',
    summary: 'Zero forced login, immediate value, optional personalization later.',
    steps: [
      { label: '01. Instant Entry', detail: 'App opens directly into Home as Guest Listener with curated mixes ready to play on tap one.', stateTag: 'Guest' },
      { label: '02. Local State Seed', detail: 'Playlists, EQ presets, and skip rules persist locally in device storage with zero account required.', stateTag: 'Private' },
      { label: '03. Optional Import', detail: 'User may import local audio folders or a JSON backup from Settings whenever ready.', stateTag: 'Flexible' },
      { label: '04. Profile Upgrade', detail: 'Switching to Personal or Studio profile keeps local preferences cleanly separated per account.', stateTag: 'Optional' },
    ],
  },
];
