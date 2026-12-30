import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import crypto from 'crypto';
import path from 'path';
import fs from 'fs';
import { Readable } from 'stream';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI } from '@google/genai';

const PORT = Number(process.env.PORT) || 3000;
const app = express();
app.use(express.json());

// Load Firebase projectId for server-side ID token verification on downloads
let FIREBASE_PROJECT_ID = '';
try {
  const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  if (fs.existsSync(cfgPath)) {
    const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { projectId?: string };
    FIREBASE_PROJECT_ID = String(parsed.projectId ?? '').trim();
  }
} catch {
  FIREBASE_PROJECT_ID = '';
}

function readRealEnvSecret(name: string): string {
  const v = (process.env[name] || '').trim();
  if (!v) return '';
  if (/^(undefined|null|none|empty|your_|my_|demo|test|placeholder|xxx|<)/i.test(v)) return '';
  return v;
}

const YOUTUBE_API_KEY = readRealEnvSecret('YOUTUBE_API_KEY');
const AUDIUS_API_KEY = readRealEnvSecret('AUDIUS_API_KEY');
const AUDIUS_BEARER_TOKEN = readRealEnvSecret('AUDIUS_BEARER_TOKEN');
const JAMENDO_CLIENT_ID = readRealEnvSecret('JAMENDO_CLIENT_ID');
const SOUNDCLOUD_ACCESS_TOKEN = readRealEnvSecret('SOUNDCLOUD_ACCESS_TOKEN');
const GEMINI_API_KEY = readRealEnvSecret('GEMINI_API_KEY');
const geminiAi = GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: GEMINI_API_KEY,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    })
  : null;
let jamendoKeyRejected = false;
let soundcloudKeyRejected = false;

// Strictly allowlisted upstream music APIs (zero SSRF)
const AUDIUS_API_BASE = 'https://api.audius.co/v1';
const AUDIUS_APP_NAME = 'CadenceMusic';
const YOUTUBE_API_BASE = 'https://www.googleapis.com/youtube/v3';
const ITUNES_API_BASE = 'https://itunes.apple.com';
const LRCLIB_API_BASE = 'https://lrclib.net/api';
const JAMENDO_API_BASE = 'https://api.jamendo.com/v3.0';
const SOUNDCLOUD_API_BASE = 'https://api.soundcloud.com';

const AUDIUS_ID_RE = /^[A-Za-z0-9]{2,24}$/;
const JAMENDO_ID_RE = /^\d{2,16}$/;
const SOUNDCLOUD_ID_RE = /^\d{2,18}$/;
const YT_VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const ARCHIVE_ID_RE = /^[A-Za-z0-9._-]{2,120}$/;
const ARCHIVE_FILE_RE = /^[A-Za-z0-9._ ()'&,+\-]{1,180}\.mp3$/i;
const MAX_AUDIO_BYTES = 45 * 1024 * 1024; // 45 MB cap for full-length MP3 downloads
const ARCHIVE_API_BASE = 'https://archive.org';

// Short-lived in-memory caches to eliminate multi-hop redirect latency & repeat query lag
const resolvedAudiusStreamCache = new Map<string, { url: string; expiresAt: number }>();
const trendingCache = new Map<string, { data: unknown; expiresAt: number }>();
const searchCache = new Map<string, { data: unknown; expiresAt: number }>();
const STREAM_CACHE_TTL_MS = 10 * 60 * 1000;
const TRENDING_CACHE_TTL_MS = 3 * 60 * 1000;
const SEARCH_CACHE_TTL_MS = 2 * 60 * 1000;

function setBoundedCache<T>(map: Map<string, { data: T; expiresAt: number }>, key: string, data: T, ttlMs: number, maxEntries = 80): void {
  if (map.size >= maxEntries) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
  map.set(key, { data, expiresAt: Date.now() + ttlMs });
}

const resolvedArchiveStreamCache = new Map<string, { url: string; expiresAt: number }>();

function isAllowedJamendoHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return lower === 'jamendo.com' || lower.endsWith('.jamendo.com');
}

function isAllowedSoundCloudHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return (
    lower === 'soundcloud.com' ||
    lower.endsWith('.soundcloud.com') ||
    lower.endsWith('.sndcdn.com')
  );
}

function isAllowedArchiveHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return lower === 'archive.org' || /^[a-z0-9.-]+\.archive\.org$/.test(lower);
}

function isSafeArchiveFile(filename: string): boolean {
  if (!ARCHIVE_FILE_RE.test(filename)) return false;
  if (filename.includes('..') || filename.includes('/') || filename.includes('\\')) return false;
  return true;
}

// Cached Google public certs for Firebase ID token RS256 signature verification
let cachedCerts: Record<string, string> = {};
let certsExpiresAt = 0;

async function getFirebasePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (now < certsExpiresAt && Object.keys(cachedCerts).length > 0) {
    return cachedCerts;
  }
  const res = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com',
    { signal: AbortSignal.timeout(6000) }
  );
  if (!res.ok) {
    throw new Error('Could not fetch Firebase signing certificates.');
  }
  const cc = res.headers.get('cache-control') || '';
  const maxAgeMatch = /max-age=(\d+)/i.exec(cc);
  const maxAgeSec = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;
  cachedCerts = (await res.json()) as Record<string, string>;
  certsExpiresAt = now + Math.max(300, Math.min(21600, maxAgeSec)) * 1000;
  return cachedCerts;
}

function base64UrlDecode(str: string): Buffer {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64');
}

async function verifyFirebaseIdToken(token: string): Promise<{ uid: string; email?: string } | null> {
  if (!FIREBASE_PROJECT_ID || !token) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  try {
    const header = JSON.parse(base64UrlDecode(parts[0]).toString('utf8')) as {
      alg?: string;
      kid?: string;
    };
    const payload = JSON.parse(base64UrlDecode(parts[1]).toString('utf8')) as {
      aud?: string;
      iss?: string;
      sub?: string;
      exp?: number;
      iat?: number;
      email?: string;
    };

    if (header.alg !== 'RS256' || !header.kid) return null;
    const nowSec = Math.floor(Date.now() / 1000);
    if (!payload.exp || payload.exp <= nowSec) return null;
    if (payload.iat && payload.iat > nowSec + 300) return null;
    if (payload.aud !== FIREBASE_PROJECT_ID) return null;
    if (payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) return null;
    if (!payload.sub || typeof payload.sub !== 'string' || payload.sub.length > 128) return null;

    const certs = await getFirebasePublicCerts();
    const cert = certs[header.kid];
    if (!cert) return null;

    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${parts[0]}.${parts[1]}`);
    verifier.end();
    const valid = verifier.verify(cert, base64UrlDecode(parts[2]));
    if (!valid) return null;

    return { uid: payload.sub, email: payload.email };
  } catch {
    return null;
  }
}

function isAllowedItunesAudioHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (lower === 'audio-ssl.itunes.apple.com') return true;
  if (/^[a-z0-9-]+\.mzstatic\.com$/.test(lower)) return true;
  return false;
}

function isAllowedAudiusHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (lower === 'api.audius.co' || lower.endsWith('.audius.co')) return true;
  if (lower.endsWith('.audiuscontent.com')) return true;
  if (lower.endsWith('.audius.org')) return true;
  if (/^creatornode[0-9a-z-]*\.audius\.co$/.test(lower)) return true;
  if (/^[a-z0-9-]+\.(?:monophonic\.digital|figment\.io|blockdaemon\.com|tiki\.studio|staked\.cloud|creatornode\.[a-z]+|audius-node\.[a-z]+)$/.test(lower)) {
    return true;
  }
  return false;
}

function getAudiusHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const headers: Record<string, string> = {
    'User-Agent': 'CadenceMusic/2.0',
    ...extra,
  };
  if (AUDIUS_API_KEY) {
    headers['x-api-key'] = AUDIUS_API_KEY;
  }
  if (AUDIUS_BEARER_TOKEN) {
    headers.Authorization = `Bearer ${AUDIUS_BEARER_TOKEN}`;
  }
  return headers;
}

function isBlockedRedirectHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '::' ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    host.startsWith('169.254.') ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    /^f[cd][0-9a-f]{2}:/i.test(host) ||
    /^fe80:/i.test(host) ||
    host.endsWith('.internal') ||
    host.endsWith('.local')
  ) {
    return true;
  }
  return false;
}

async function fetchAudiusJson(
  url: string,
  timeoutMs = 7000
): Promise<{ ok: boolean; status: number; data: unknown }> {
  const res = await fetchJsonWithTimeout(url, { headers: getAudiusHeaders() }, timeoutMs);
  // Gracefully fall back to public unauthenticated read if a configured key is rejected.
  if (!res.ok && (res.status === 401 || res.status === 403) && (AUDIUS_API_KEY || AUDIUS_BEARER_TOKEN)) {
    return fetchJsonWithTimeout(url, { headers: { 'User-Agent': 'CadenceMusic/2.0' } }, timeoutMs);
  }
  return res;
}

async function fetchJsonWithTimeout(
  url: string,
  options: RequestInit = {},
  timeoutMs = 8000
): Promise<{ ok: boolean; status: number; data: unknown }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      ...options,
      signal: controller.signal,
    });
    const text = await res.text();
    let data: unknown = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    return { ok: res.ok, status: res.status, data };
  } catch {
    return { ok: false, status: 504, data: null };
  } finally {
    clearTimeout(timer);
  }
}

function parseIsoDurationToSec(iso?: string): number {
  if (!iso || typeof iso !== 'string') return 0;
  const match = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i.exec(iso);
  if (!match) return 0;
  const h = Number(match[1] ?? 0);
  const m = Number(match[2] ?? 0);
  const s = Number(match[3] ?? 0);
  return h * 3600 + m * 60 + s;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

interface NormalizedOnlineTrack {
  id: string;
  provider: 'audius' | 'youtube' | 'itunes' | 'archive' | 'jamendo' | 'soundcloud' | 'google';
  title: string;
  artist: string;
  album: string;
  year: number;
  genre: string;
  mood?: string;
  kind: 'song' | 'podcast';
  durationSec: number;
  coverUrl?: string;
  audiusTrackId?: string;
  youtubeVideoId?: string;
  archiveId?: string;
  archiveFile?: string;
  jamendoTrackId?: string;
  soundcloudTrackId?: string;
  streamUrl?: string;
  isFullTrack: boolean;
  downloadAllowed: boolean;
  licenseLabel?: string;
  licenseUrl?: string;
  audioPreviewUrl?: string;
  externalUrl?: string;
  googleSourceUrl?: string;
  googleResolvedVia?: 'youtube' | 'audius' | 'archive' | 'itunes';
  views?: number;
  likes?: number;
  description?: string;
}

function mapAudiusTrack(raw: Record<string, unknown>): NormalizedOnlineTrack | null {
  if (raw.is_streamable === false) return null;
  const id = String(raw.id ?? '');
  if (!AUDIUS_ID_RE.test(id)) return null;
  const title = String(raw.title ?? '').trim();
  if (!title) return null;

  const user = (raw.user as Record<string, unknown> | undefined) ?? {};
  const artist = String(user.name ?? user.handle ?? 'Audius Artist').trim() || 'Audius Artist';
  const artwork = (raw.artwork as Record<string, string | undefined> | undefined) ?? {};
  const coverUrl =
    artwork['480x480'] ||
    artwork['1000x1000'] ||
    artwork['150x150'] ||
    undefined;

  const releaseDate = String(raw.release_date ?? raw.created_at ?? '');
  const year = releaseDate.length >= 4 ? Number(releaseDate.slice(0, 4)) : new Date().getFullYear();
  const durationSec = Math.round(Number(raw.duration ?? 0));
  if (!Number.isFinite(durationSec) || durationSec < 45) return null;

  const permalink = typeof raw.permalink === 'string' ? raw.permalink : '';
  const genre = String(raw.genre ?? 'Music').trim() || 'Music';
  const mood = typeof raw.mood === 'string' && raw.mood.trim() ? raw.mood.trim() : undefined;
  const rawLicense = typeof raw.license === 'string' ? raw.license.trim() : '';
  const hasCcLicense = Boolean(rawLicense) && !/all rights reserved/i.test(rawLicense);
  const downloadAllowed = raw.is_downloadable === true || hasCcLicense;
  const licenseLabel =
    raw.is_downloadable === true
      ? hasCcLicense
        ? `${rawLicense} · Downloadable`
        : 'Artist Download Permitted'
      : hasCcLicense
        ? `${rawLicense} · Downloadable`
        : 'All rights reserved · Stream only';

  return {
    id: `au-${id}`,
    provider: 'audius',
    title,
    artist,
    album: mood || genre,
    year: Number.isFinite(year) && year > 1900 ? year : new Date().getFullYear(),
    genre,
    mood,
    kind: 'song',
    durationSec,
    coverUrl: coverUrl && coverUrl.startsWith('https://') ? coverUrl : undefined,
    audiusTrackId: id,
    streamUrl: `/api/audio-stream/${encodeURIComponent(id)}`,
    isFullTrack: true,
    downloadAllowed,
    licenseLabel,
    externalUrl: permalink ? `https://audius.co${permalink}` : undefined,
    views: Number(raw.play_count ?? 0) || 0,
    likes: Number(raw.favorite_count ?? 0) || 0,
    description: typeof raw.description === 'string' ? raw.description.slice(0, 300) : undefined,
  };
}

async function searchAudiusTracks(query: string, limit = 16): Promise<NormalizedOnlineTrack[]> {
  const url = `${AUDIUS_API_BASE}/tracks/search?query=${encodeURIComponent(query)}&app_name=${AUDIUS_APP_NAME}&limit=${Math.min(25, limit)}`;
  const res = await fetchAudiusJson(url, 7000);
  if (!res.ok || !res.data) return [];
  const data = (res.data as { data?: Array<Record<string, unknown>> }).data;
  if (!Array.isArray(data)) return [];
  return data
    .map(mapAudiusTrack)
    .filter((t): t is NormalizedOnlineTrack => t !== null)
    .sort((a, b) => {
      const aFull = a.durationSec >= 75 && a.durationSec <= 900 ? 1 : 0;
      const bFull = b.durationSec >= 75 && b.durationSec <= 900 ? 1 : 0;
      if (aFull !== bFull) return bFull - aFull;
      return (b.views ?? 0) - (a.views ?? 0);
    });
}

async function fetchAudiusTrending(genre?: string, limit = 16): Promise<NormalizedOnlineTrack[]> {
  const validGenre = genre && !['all', 'music', 'full track'].includes(genre.toLowerCase()) ? genre : '';
  const genreParam = validGenre ? `&genre=${encodeURIComponent(validGenre)}` : '';
  const url = `${AUDIUS_API_BASE}/tracks/trending?app_name=${AUDIUS_APP_NAME}&time=week${genreParam}&limit=${Math.min(25, limit)}`;
  const res = await fetchAudiusJson(url, 7000);
  if (!res.ok || !res.data) return [];
  const data = (res.data as { data?: Array<Record<string, unknown>> }).data;
  if (!Array.isArray(data)) return [];
  return data
    .map(mapAudiusTrack)
    .filter((t): t is NormalizedOnlineTrack => t !== null && t.durationSec >= 60 && t.durationSec <= 900);
}

async function fetchAudiusTrackById(trackId: string): Promise<NormalizedOnlineTrack | null> {
  if (!AUDIUS_ID_RE.test(trackId)) return null;
  const url = `${AUDIUS_API_BASE}/tracks/${encodeURIComponent(trackId)}?app_name=${AUDIUS_APP_NAME}`;
  const res = await fetchAudiusJson(url, 7000);
  if (!res.ok || !res.data) return null;
  const raw = (res.data as { data?: Record<string, unknown> }).data;
  if (!raw || typeof raw !== 'object') return null;
  return mapAudiusTrack(raw);
}

/**
 * Official YouTube Data API v3 search (works with YOUTUBE_API_KEY env var OR user's OAuth token).
 * Never scrapes or extracts raw MP3 streams from YouTube.
 */
async function searchYouTubeMusic(
  query: string,
  options: { limit?: number; accessToken?: string; chart?: boolean } = {}
): Promise<{ tracks: NormalizedOnlineTrack[]; configured: boolean; error: string | null }> {
  const accessToken = options.accessToken?.trim() || '';
  const apiKey = YOUTUBE_API_KEY;
  if (!apiKey && !accessToken) {
    return { tracks: [], configured: false, error: null };
  }

  const limit = Math.min(20, options.limit ?? 14);
  const authHeaders: Record<string, string> = accessToken
    ? { Authorization: `Bearer ${accessToken}` }
    : {};
  const keyParam = !accessToken && apiKey ? `&key=${encodeURIComponent(apiKey)}` : '';

  let videoIds: string[] = [];
  if (options.chart) {
    const chartUrl = `${YOUTUBE_API_BASE}/videos?part=snippet,contentDetails,statistics&chart=mostPopular&videoCategoryId=10&maxResults=${limit}${keyParam}`;
    const chartRes = await fetchJsonWithTimeout(chartUrl, { headers: authHeaders }, 7000);
    if (!chartRes.ok || !chartRes.data) {
      const apiErr = (chartRes.data as { error?: { message?: string; errors?: Array<{ reason?: string }> } } | null)?.error;
      const reason = apiErr?.errors?.[0]?.reason || '';
      const friendly =
        reason === 'accessNotConfigured' || (apiErr?.message || '').toLowerCase().includes('not been used')
          ? 'YouTube Data API v3 is not enabled yet for this Google Cloud project.'
          : apiErr?.message || 'Could not reach YouTube Music right now.';
      return { tracks: [], configured: true, error: friendly };
    }
    const items = ((chartRes.data as { items?: Array<Record<string, unknown>> }).items ?? []);
    return {
      tracks: mapYouTubeVideoItems(items),
      configured: true,
      error: null,
    };
  }

  const searchUrl = `${YOUTUBE_API_BASE}/search?part=snippet&type=video&videoCategoryId=10&videoEmbeddable=true&maxResults=${limit}&q=${encodeURIComponent(query)}${keyParam}`;
  const searchRes = await fetchJsonWithTimeout(searchUrl, { headers: authHeaders }, 7000);
  if (!searchRes.ok || !searchRes.data) {
    const apiErr = (searchRes.data as { error?: { message?: string; errors?: Array<{ reason?: string }> } } | null)?.error;
    const reason = apiErr?.errors?.[0]?.reason || '';
    const friendly =
      reason === 'accessNotConfigured' || (apiErr?.message || '').toLowerCase().includes('not been used')
        ? 'YouTube Data API v3 is not enabled yet for this Google Cloud project.'
        : reason === 'quotaExceeded'
          ? 'YouTube Data API daily quota reached.'
          : apiErr?.message || 'Could not reach YouTube Music right now.';
    return { tracks: [], configured: true, error: friendly };
  }

  const searchItems = (searchRes.data as { items?: Array<{ id?: { videoId?: string } }> }).items ?? [];
  videoIds = searchItems
    .map((it) => String(it.id?.videoId ?? ''))
    .filter((id) => YT_VIDEO_ID_RE.test(id));

  if (videoIds.length === 0) {
    return { tracks: [], configured: true, error: null };
  }

  const detailsUrl = `${YOUTUBE_API_BASE}/videos?part=snippet,contentDetails,statistics&id=${encodeURIComponent(videoIds.join(','))}${keyParam}`;
  const detailsRes = await fetchJsonWithTimeout(detailsUrl, { headers: authHeaders }, 7000);
  if (!detailsRes.ok || !detailsRes.data) {
    return { tracks: [], configured: true, error: null };
  }

  const items = ((detailsRes.data as { items?: Array<Record<string, unknown>> }).items ?? []);
  return {
    tracks: mapYouTubeVideoItems(items),
    configured: true,
    error: null,
  };
}

function mapYouTubeVideoItems(items: Array<Record<string, unknown>>): NormalizedOnlineTrack[] {
  const out: NormalizedOnlineTrack[] = [];
  for (const item of items) {
    const id = String(item.id ?? '');
    if (!YT_VIDEO_ID_RE.test(id)) continue;
    const snippet = (item.snippet as Record<string, unknown> | undefined) ?? {};
    const details = (item.contentDetails as Record<string, unknown> | undefined) ?? {};
    const stats = (item.statistics as Record<string, unknown> | undefined) ?? {};
    const thumbs = (snippet.thumbnails as Record<string, { url?: string } | undefined> | undefined) ?? {};
    const coverUrl =
      thumbs.high?.url ||
      thumbs.medium?.url ||
      thumbs.default?.url ||
      `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
    const durationSec = parseIsoDurationToSec(String(details.duration ?? ''));
    if (durationSec < 45) continue;

    const rawTitle = decodeHtmlEntities(String(snippet.title ?? 'Untitled').trim());
    const channel = decodeHtmlEntities(String(snippet.channelTitle ?? 'YouTube Music').trim())
      .replace(/\s*-\s*Topic$/i, '')
      .trim();
    const pub = String(snippet.publishedAt ?? '');
    const year = pub.length >= 4 ? Number(pub.slice(0, 4)) : new Date().getFullYear();

    out.push({
      id: `yt-${id}`,
      provider: 'youtube',
      title: rawTitle,
      artist: channel || 'Artist',
      album: 'YouTube Music',
      year: Number.isFinite(year) && year > 1900 ? year : new Date().getFullYear(),
      genre: 'Music',
      mood: 'Full Track',
      kind: 'song',
      durationSec,
      coverUrl,
      youtubeVideoId: id,
      isFullTrack: true,
      downloadAllowed: false,
      licenseLabel: 'YouTube Official Embed · Stream only',
      externalUrl: `https://music.youtube.com/watch?v=${id}`,
      views: Number(stats.viewCount ?? 0) || 0,
      likes: Number(stats.likeCount ?? 0) || 0,
      description: typeof snippet.description === 'string' ? snippet.description.slice(0, 300) : undefined,
    });
  }
  return out;
}

async function searchItunesItems(
  query: string,
  type: 'music' | 'podcast' = 'music',
  limit = 12
): Promise<NormalizedOnlineTrack[]> {
  const entity = type === 'podcast' ? 'podcastEpisode' : 'song';
  const url = `${ITUNES_API_BASE}/search?term=${encodeURIComponent(query)}&media=${type}&entity=${entity}&limit=${Math.min(20, limit)}`;
  const res = await fetchJsonWithTimeout(url, {}, 6500);
  if (!res.ok || !res.data) return [];
  const data = res.data as { results?: Array<Record<string, unknown>> };
  const out: NormalizedOnlineTrack[] = [];
  for (const item of data.results ?? []) {
    const trackId = item.trackId ?? item.collectionId;
    if (!trackId) continue;
    const art = typeof item.artworkUrl100 === 'string'
      ? item.artworkUrl100.replace('100x100bb', '600x600bb')
      : undefined;
    const relDate = String(item.releaseDate ?? '');
    const year = relDate.length >= 4 ? Number(relDate.slice(0, 4)) : new Date().getFullYear();
    const durationSec = Math.round(Number(item.trackTimeMillis ?? 180000) / 1000);
    const previewUrl =
      typeof item.previewUrl === 'string' && item.previewUrl.startsWith('https://')
        ? item.previewUrl
        : undefined;

    out.push({
      id: `it-${String(trackId)}`,
      provider: 'itunes',
      title: String(item.trackName ?? item.collectionName ?? 'Untitled'),
      artist: String(item.artistName ?? 'Artist'),
      album: String(item.collectionName ?? 'Single'),
      year: Number.isFinite(year) ? year : new Date().getFullYear(),
      genre: String(item.primaryGenreName ?? 'Music'),
      kind: type === 'podcast' ? 'podcast' : 'song',
      durationSec: durationSec || 180,
      coverUrl: art,
      isFullTrack: false,
      downloadAllowed: false,
      licenseLabel: 'Official 30s Preview · Stream only',
      audioPreviewUrl: previewUrl,
      externalUrl: typeof item.trackViewUrl === 'string' ? item.trackViewUrl : undefined,
    });
  }
  return out;
}

/**
 * Official Jamendo v3 API Adapter (checks audiodownload_allowed flag strictly).
 */
async function searchJamendoTracks(query: string, limit = 12): Promise<NormalizedOnlineTrack[]> {
  if (!JAMENDO_CLIENT_ID || jamendoKeyRejected) return [];
  const safeQ = query.trim();
  if (!safeQ) return [];
  const url =
    `${JAMENDO_API_BASE}/tracks/?client_id=${encodeURIComponent(JAMENDO_CLIENT_ID)}` +
    `&format=json&limit=${Math.min(20, limit)}&audioformat=mp32&imagesize=400&include=musicinfo&search=${encodeURIComponent(safeQ)}`;
  const res = await fetchJsonWithTimeout(url, { headers: { 'User-Agent': 'CadenceMusic/2.0' } }, 6500);
  if (!res.ok || !res.data) return [];
  const headers = (res.data as { headers?: { status?: string; code?: number } }).headers;
  if (headers?.status === 'failed' && headers?.code === 5) {
    jamendoKeyRejected = true;
    return [];
  }
  const rows = (res.data as { results?: Array<Record<string, unknown>> }).results;
  if (!Array.isArray(rows)) return [];

  const out: NormalizedOnlineTrack[] = [];
  for (const item of rows) {
    const id = String(item.id ?? '').trim();
    if (!JAMENDO_ID_RE.test(id)) continue;
    const title = String(item.name ?? '').trim();
    if (!title) continue;
    const durationSec = Math.round(Number(item.duration ?? 0));
    if (!Number.isFinite(durationSec) || durationSec < 45) continue;

    const artist = String(item.artist_name ?? 'Jamendo Artist').trim() || 'Jamendo Artist';
    const album = String(item.album_name ?? 'Jamendo Release').trim() || 'Jamendo Release';
    const rel = String(item.releasedate ?? '');
    const year = rel.length >= 4 ? Number(rel.slice(0, 4)) : new Date().getFullYear();
    const cover = typeof item.image === 'string' && item.image.startsWith('https://') ? item.image : undefined;
    const shareUrl = typeof item.shareurl === 'string' && item.shareurl.startsWith('https://') ? item.shareurl : undefined;
    const licenseUrl = typeof item.license_ccurl === 'string' && item.license_ccurl.startsWith('https://') ? item.license_ccurl : undefined;
    const downloadAllowed = item.audiodownload_allowed === true;
    const musicinfo = (item.musicinfo as { tags?: { genres?: string[]; moods?: string[] } } | undefined)?.tags;
    const genre = musicinfo?.genres?.[0] || 'Indie CC';
    const mood = musicinfo?.moods?.[0];

    out.push({
      id: `jm-${id}`,
      provider: 'jamendo',
      title,
      artist,
      album,
      year: Number.isFinite(year) && year > 1900 ? year : new Date().getFullYear(),
      genre,
      mood,
      kind: 'song',
      durationSec,
      coverUrl: cover,
      jamendoTrackId: id,
      streamUrl: `/api/jamendo-stream/${encodeURIComponent(id)}`,
      isFullTrack: true,
      downloadAllowed,
      licenseLabel: downloadAllowed ? 'Jamendo CC · Downloadable' : 'Jamendo · Stream only',
      licenseUrl,
      externalUrl: shareUrl || `https://www.jamendo.com/track/${id}`,
      views: 0,
      likes: 0,
    });
  }
  return out;
}

/**
 * Official SoundCloud API Adapter (checks streamable & downloadable flags strictly).
 */
async function searchSoundCloudTracks(query: string, limit = 10): Promise<NormalizedOnlineTrack[]> {
  if (!SOUNDCLOUD_ACCESS_TOKEN || soundcloudKeyRejected) return [];
  const safeQ = query.trim();
  if (!safeQ) return [];
  const url = `${SOUNDCLOUD_API_BASE}/tracks?q=${encodeURIComponent(safeQ)}&limit=${Math.min(18, limit)}&access=playable`;
  const res = await fetchJsonWithTimeout(
    url,
    {
      headers: {
        'User-Agent': 'CadenceMusic/2.0',
        Authorization: `OAuth ${SOUNDCLOUD_ACCESS_TOKEN}`,
      },
    },
    6500
  );
  if (res.status === 401 || res.status === 403) {
    soundcloudKeyRejected = true;
    return [];
  }
  if (!res.ok || !Array.isArray(res.data)) return [];

  const out: NormalizedOnlineTrack[] = [];
  for (const raw of res.data as Array<Record<string, unknown>>) {
    if (raw.streamable === false || raw.access === 'blocked') continue;
    const id = String(raw.id ?? '').trim();
    if (!SOUNDCLOUD_ID_RE.test(id)) continue;
    const title = String(raw.title ?? '').trim();
    if (!title) continue;
    const durationSec = Math.round(Number(raw.duration ?? 0) / 1000);
    if (!Number.isFinite(durationSec) || durationSec < 45) continue;

    const user = (raw.user as Record<string, unknown> | undefined) ?? {};
    const artist = String(user.username ?? 'SoundCloud Artist').trim() || 'SoundCloud Artist';
    const artRaw = typeof raw.artwork_url === 'string' ? raw.artwork_url.replace('-large.', '-t500x500.') : '';
    const coverUrl = artRaw.startsWith('https://') ? artRaw : undefined;
    const createdAt = String(raw.created_at ?? '');
    const year = createdAt.length >= 4 ? Number(createdAt.slice(0, 4)) : new Date().getFullYear();
    const downloadAllowed = raw.downloadable === true;
    const scLicense = typeof raw.license === 'string' ? raw.license : '';

    out.push({
      id: `sc-${id}`,
      provider: 'soundcloud',
      title,
      artist,
      album: String(raw.genre ?? 'SoundCloud').trim() || 'SoundCloud',
      year: Number.isFinite(year) && year > 1900 ? year : new Date().getFullYear(),
      genre: String(raw.genre ?? 'Electronic').trim() || 'Electronic',
      kind: 'song',
      durationSec,
      coverUrl,
      soundcloudTrackId: id,
      streamUrl: `/api/soundcloud-stream/${encodeURIComponent(id)}`,
      isFullTrack: true,
      downloadAllowed,
      licenseLabel: downloadAllowed
        ? `SoundCloud ${scLicense || 'CC'} · Downloadable`
        : 'SoundCloud · Stream only',
      externalUrl: typeof raw.permalink_url === 'string' && raw.permalink_url.startsWith('https://') ? raw.permalink_url : undefined,
      views: Number(raw.playback_count ?? 0) || 0,
      likes: Number(raw.favoritings_count ?? raw.likes_count ?? 0) || 0,
    });
  }
  return out;
}

/**
 * Internet Archive Audio Adapter (public domain, Creative Commons, netlabels, etree concerts & Archive Jamendo CC).
 */
async function searchArchiveTracks(
  query: string,
  limit = 10,
  collectionFilter = 'collection:(jamendo-albums OR netlabels OR etree OR opensource_audio)'
): Promise<NormalizedOnlineTrack[]> {
  const safeQ = query.replace(/["'()\\/:]/g, ' ').trim();
  if (!safeQ) return [];
  const lucene = `mediatype:audio AND format:"VBR MP3" AND ${collectionFilter} AND (${safeQ})`;
  const searchUrl = `${ARCHIVE_API_BASE}/advancedsearch.php?q=${encodeURIComponent(lucene)}&fl[]=identifier,title,creator,downloads,year,licenseurl&sort[]=downloads+desc&rows=4&output=json`;
  const searchRes = await fetchJsonWithTimeout(searchUrl, { headers: { 'User-Agent': 'CadenceMusic/2.0' } }, 5000);
  if (!searchRes.ok || !searchRes.data) return [];

  const docs = ((searchRes.data as { response?: { docs?: Array<Record<string, unknown>> } }).response?.docs ?? [])
    .filter((d) => typeof d.identifier === 'string' && ARCHIVE_ID_RE.test(d.identifier));

  if (docs.length === 0) return [];

  const metaLists = await Promise.all(
    docs.map(async (doc) => {
      const identifier = String(doc.identifier);
      const metaUrl = `${ARCHIVE_API_BASE}/metadata/${encodeURIComponent(identifier)}/files`;
      const metaRes = await fetchJsonWithTimeout(metaUrl, { headers: { 'User-Agent': 'CadenceMusic/2.0' } }, 4500);
      if (!metaRes.ok || !metaRes.data) return [];
      const files = (metaRes.data as { result?: Array<Record<string, unknown>> }).result ?? [];
      const albumTitle = String(doc.title ?? identifier).trim();
      const docArtist = Array.isArray(doc.creator) ? String(doc.creator[0] ?? '') : String(doc.creator ?? '');
      const year = Number(doc.year ?? new Date().getFullYear()) || new Date().getFullYear();
      const views = Number(doc.downloads ?? 0) || 0;
      const licenseUrl = typeof doc.licenseurl === 'string' && doc.licenseurl.startsWith('http')
        ? doc.licenseurl.replace(/^http:/, 'https:')
        : undefined;

      const tracks: NormalizedOnlineTrack[] = [];
      for (const f of files) {
        const name = String(f.name ?? '');
        if (!isSafeArchiveFile(name)) continue;
        const durationSec = Math.round(Number(f.length ?? 0));
        const sizeBytes = Number(f.size ?? 0);
        if (!Number.isFinite(durationSec) || durationSec < 60 || durationSec > 900) continue;
        if (sizeBytes > MAX_AUDIO_BYTES) continue;

        const cleanTitle =
          String(f.title ?? '').trim() ||
          name.replace(/\.mp3$/i, '').replace(/^\d+[-_.\s]+/, '').replace(/[_]+/g, ' ').trim();
        const artist =
          String(f.creator ?? f.artist ?? docArtist ?? 'Open Audio Artist').trim() || 'Open Audio Artist';
        const idHash = crypto.createHash('sha1').update(`${identifier}/${name}`).digest('hex').slice(0, 12);

        tracks.push({
          id: `ar-${idHash}`,
          provider: 'archive',
          title: cleanTitle,
          artist,
          album: albumTitle,
          year: year > 1900 ? year : new Date().getFullYear(),
          genre: 'Open Audio',
          mood: 'Downloadable MP3',
          kind: 'song',
          durationSec,
          coverUrl: `${ARCHIVE_API_BASE}/services/img/${encodeURIComponent(identifier)}`,
          archiveId: identifier,
          archiveFile: name,
          streamUrl: `/api/archive-stream/${encodeURIComponent(identifier)}/${encodeURIComponent(name)}`,
          isFullTrack: true,
          downloadAllowed: true,
          licenseLabel: 'Creative Commons / Public Domain',
          licenseUrl,
          externalUrl: `${ARCHIVE_API_BASE}/details/${encodeURIComponent(identifier)}`,
          views,
          likes: 0,
        });
        if (tracks.length >= 3) break;
      }
      return tracks;
    })
  );

  return metaLists.flat().slice(0, limit);
}

interface GoogleCitationItem {
  title?: string;
  url: string;
}

const googleSearchCache = new Map<
  string,
  {
    expiresAt: number;
    data: {
      tracks: NormalizedOnlineTrack[];
      citations: GoogleCitationItem[];
      configured: boolean;
      error: string | null;
    };
  }
>();

function extractYouTubeVideoIdFromUrl(rawUrl?: string): string | undefined {
  if (!rawUrl || typeof rawUrl !== 'string') return undefined;
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase();
    if (host === 'youtu.be') {
      const candidate = parsed.pathname.replace(/^\/+/, '').split('/')[0];
      if (YT_VIDEO_ID_RE.test(candidate)) return candidate;
    }
    if (host.includes('youtube.com')) {
      const v = parsed.searchParams.get('v') || '';
      if (YT_VIDEO_ID_RE.test(v)) return v;
      const parts = parsed.pathname.split('/').filter(Boolean);
      const last = parts[parts.length - 1] || '';
      if ((parts[0] === 'embed' || parts[0] === 'shorts') && YT_VIDEO_ID_RE.test(last)) return last;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function normalizeCandidateText(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function scoreMatchCandidate(targetTitle: string, targetArtist: string, candTitle: string, candArtist: string): number {
  const t1 = normalizeCandidateText(targetTitle);
  const a1 = normalizeCandidateText(targetArtist);
  const t2 = normalizeCandidateText(candTitle);
  const a2 = normalizeCandidateText(candArtist);
  if (!t1 || !t2) return 0;
  let score = 0;
  if (t2 === t1) score += 6;
  else if (t2.includes(t1) || t1.includes(t2)) score += 4;
  else {
    const words = t1.split(' ').filter((w) => w.length > 2);
    const hits = words.filter((w) => t2.includes(w)).length;
    if (words.length > 0 && hits / words.length >= 0.5) score += 2;
  }
  if (a1 && a2) {
    if (a2 === a1 || a2.includes(a1) || a1.includes(a2)) score += 4;
    else {
      const awords = a1.split(' ').filter((w) => w.length > 2);
      const ahits = awords.filter((w) => a2.includes(w)).length;
      if (awords.length > 0 && ahits > 0) score += 2;
    }
  }
  return score;
}

/**
 * Live Google Search Grounding + Direct In-App Playback Resolution.
 * Searches Google via @google/genai Interactions API (`google_search` tool) and pairs every
 * discovered song with real direct in-app playback (Audius/Archive MP3 or visible YouTube embed).
 */
async function searchGoogleMusicTracks(
  query: string,
  opts: { accessToken?: string; limit?: number } = {}
): Promise<{
  tracks: NormalizedOnlineTrack[];
  citations: GoogleCitationItem[];
  configured: boolean;
  error: string | null;
}> {
  const clean = query.trim();
  if (!clean) {
    return { tracks: [], citations: [], configured: Boolean(geminiAi), error: null };
  }
  if (!geminiAi) {
    return {
      tracks: [],
      citations: [],
      configured: false,
      error: 'Google Web Search requires GEMINI_API_KEY configured on the server.',
    };
  }

  const limit = Math.max(3, Math.min(8, opts.limit ?? 6));
  const cacheKey = `${clean.toLowerCase()}:${opts.accessToken ? 'yt' : YOUTUBE_API_KEY ? 'srv' : 'pub'}`;
  const cached = googleSearchCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  try {
    const prompt =
      `Search Google for real songs/music matching: "${clean}".\n` +
      `Respond ONLY with valid JSON matching {"songs":[{"title":"...","artist":"...","album":"...","genre":"...","year":2024,"sourceUrl":"https://..."}]} containing up to ${limit} released songs.`;

    const interaction = await Promise.race([
      geminiAi.interactions.create({
        model: 'gemini-helium',
        input: prompt,
        tools: [{ type: 'google_search' }],
        store: false,
      }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Google Search timed out (or quota rate-limited) — please try again or use All Full.')), 8500)
      ),
    ]);

    const citations: GoogleCitationItem[] = [];
    const seenUrls = new Set<string>();
    for (const step of interaction.steps ?? []) {
      if (step.type === 'model_output') {
        for (const block of step.content ?? []) {
          if (block.type === 'text') {
            for (const ann of block.annotations ?? []) {
              if (ann.type === 'url_citation' && ann.url && !seenUrls.has(ann.url)) {
                seenUrls.add(ann.url);
                citations.push({ url: ann.url, title: ann.title });
              }
            }
          }
        }
      }
    }

    type CandidateSong = {
      title: string;
      artist: string;
      album?: string;
      genre?: string;
      year?: number;
      sourceUrl?: string;
    };

    let candidates: CandidateSong[] = [];
    const rawText = (interaction.output_text ?? '').trim();
    if (rawText) {
      try {
        const cleanedJson = rawText.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
        const jsonMatch = /\{[\s\S]*\}/.exec(cleanedJson);
        const parsed = JSON.parse(jsonMatch ? jsonMatch[0] : cleanedJson) as { songs?: CandidateSong[] };
        if (Array.isArray(parsed.songs)) {
          candidates = parsed.songs.filter((s) => s && typeof s.title === 'string' && s.title.trim());
        }
      } catch {
        candidates = [];
      }
    }

    if (candidates.length === 0) {
      candidates = [{ title: clean, artist: '' }];
    }

    const resolved = await Promise.all(
      candidates.slice(0, limit).map(async (cand, idx): Promise<NormalizedOnlineTrack | null> => {
        const title = cand.title.trim();
        const artist = (cand.artist || '').trim();
        const searchPhrase = artist ? `${title} ${artist}` : title;

        const matchingCitation =
          citations.find((c) => {
            const ct = (c.title || '').toLowerCase();
            return ct.includes(title.toLowerCase()) || (artist && ct.includes(artist.toLowerCase()));
          }) ?? citations[idx];

        const citationUrl =
          (cand.sourceUrl && cand.sourceUrl.startsWith('https://') ? cand.sourceUrl : undefined) ||
          matchingCitation?.url ||
          `https://www.google.com/search?q=${encodeURIComponent(searchPhrase)}`;

        const directYtIdFromCitation = extractYouTubeVideoIdFromUrl(citationUrl);

        const [audiusCands, archiveCands, ytRes, itunesCands] = await Promise.all([
          searchAudiusTracks(searchPhrase, 3),
          searchArchiveTracks(searchPhrase, 2),
          directYtIdFromCitation
            ? Promise.resolve({ tracks: [] as NormalizedOnlineTrack[], configured: true, error: null })
            : YOUTUBE_API_KEY || opts.accessToken
              ? searchYouTubeMusic(searchPhrase, { limit: 3, accessToken: opts.accessToken })
              : Promise.resolve({ tracks: [] as NormalizedOnlineTrack[], configured: false, error: null }),
          searchItunesItems(searchPhrase, 'music', 2),
        ]);

        const bestAudius = audiusCands
          .map((t) => ({ t, score: scoreMatchCandidate(title, artist, t.title, t.artist) }))
          .sort((a, b) => b.score - a.score)[0];
        const bestArchive = archiveCands
          .map((t) => ({ t, score: scoreMatchCandidate(title, artist, t.title, t.artist) }))
          .sort((a, b) => b.score - a.score)[0];
        const bestYt = ytRes.tracks[0];
        const bestItunes = itunesCands[0];

        const idHash = crypto.createHash('sha1').update(`gg:${title}:${artist}:${idx}`).digest('hex').slice(0, 10);

        if (bestAudius && bestAudius.score >= 5) {
          const t = bestAudius.t;
          return {
            ...t,
            id: `gg-${idHash}`,
            provider: 'google',
            title: title || t.title,
            artist: artist || t.artist,
            album: cand.album || t.album,
            genre: cand.genre || t.genre,
            year: cand.year && cand.year > 1900 ? cand.year : t.year,
            coverUrl: t.coverUrl || bestItunes?.coverUrl,
            googleSourceUrl: citationUrl,
            googleResolvedVia: 'audius',
            licenseLabel: t.downloadAllowed
              ? 'Google Search · CC MP3 Downloadable'
              : 'Google Search · Audius Full Stream',
            description: `Found via Google Search (${citationUrl})`,
          };
        }

        if (directYtIdFromCitation || bestYt) {
          const ytId = directYtIdFromCitation || bestYt!.youtubeVideoId!;
          return {
            id: `gg-${idHash}`,
            provider: 'google',
            title: title || bestYt?.title || clean,
            artist: artist || bestYt?.artist || 'YouTube Music',
            album: cand.album || 'Google Web Search',
            year: cand.year && cand.year > 1900 ? cand.year : bestYt?.year || new Date().getFullYear(),
            genre: cand.genre || bestYt?.genre || 'Music',
            mood: 'Full Track',
            kind: 'song',
            durationSec: bestYt?.durationSec || bestItunes?.durationSec || 210,
            coverUrl: bestItunes?.coverUrl || bestYt?.coverUrl || `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`,
            youtubeVideoId: ytId,
            isFullTrack: true,
            downloadAllowed: false,
            licenseLabel: 'Google Search · Official YouTube Play (Stream only)',
            externalUrl: `https://music.youtube.com/watch?v=${ytId}`,
            googleSourceUrl: citationUrl,
            googleResolvedVia: 'youtube',
            views: bestYt?.views || 0,
            likes: bestYt?.likes || 0,
            description: `Found via Google Search (${citationUrl})`,
          };
        }

        if (bestArchive && bestArchive.score >= 3) {
          const t = bestArchive.t;
          return {
            ...t,
            id: `gg-${idHash}`,
            provider: 'google',
            title: title || t.title,
            artist: artist || t.artist,
            album: cand.album || t.album,
            genre: cand.genre || t.genre,
            googleSourceUrl: citationUrl,
            googleResolvedVia: 'archive',
            licenseLabel: 'Google Search · Open Audio Downloadable',
            description: `Found via Google Search (${citationUrl})`,
          };
        }

        if (bestItunes?.audioPreviewUrl) {
          return {
            ...bestItunes,
            id: `gg-${idHash}`,
            provider: 'google',
            title: title || bestItunes.title,
            artist: artist || bestItunes.artist,
            album: cand.album || bestItunes.album,
            genre: cand.genre || bestItunes.genre,
            year: cand.year && cand.year > 1900 ? cand.year : bestItunes.year,
            isFullTrack: false,
            downloadAllowed: false,
            googleSourceUrl: citationUrl,
            googleResolvedVia: 'itunes',
            licenseLabel: 'Google Search · 30s Official Preview',
            description: `Found via Google Search (${citationUrl})`,
          };
        }

        return null;
      })
    );

    const tracks = resolved.filter((t): t is NormalizedOnlineTrack => Boolean(t));
    const result = {
      tracks,
      citations: citations.slice(0, 8),
      configured: true,
      error: null,
    };
    if (tracks.length > 0) {
      googleSearchCache.set(cacheKey, {
        expiresAt: Date.now() + SEARCH_CACHE_TTL_MS,
        data: result,
      });
    }
    return result;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Google Search failed.';
    const lower = msg.toLowerCase();
    const friendlyError =
      msg.includes('403') || msg.includes('API_KEY_INVALID')
        ? 'Check GEMINI_API_KEY in Settings > Secrets to use live Google Search grounding.'
        : msg.includes('429') || lower.includes('quota') || lower.includes('resource_exhausted') || lower.includes('timed out')
          ? 'Google Search quota limit reached on GEMINI_API_KEY — check billing/quota in Settings > Secrets, or click Play via All Full.'
          : msg;
    return {
      tracks: [],
      citations: [],
      configured: true,
      error: friendlyError,
    };
  }
}

async function fetchArchiveStreamResponse(
  identifier: string,
  filename: string,
  rangeHeader?: string,
  timeoutMs = 20000
): Promise<{ response: globalThis.Response; cleanup: () => void }> {
  const cacheKey = `${identifier}/${filename}`;
  const cached = resolvedArchiveStreamCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const headers: Record<string, string> = { 'User-Agent': 'CadenceMusic/2.0' };
      if (rangeHeader) headers.Range = rangeHeader;
      const direct = await fetch(cached.url, {
        headers,
        redirect: 'manual',
        signal: controller.signal,
      });
      if (direct.ok || direct.status === 206) {
        return { response: direct, cleanup: () => clearTimeout(timer) };
      }
      void direct.body?.cancel().catch(() => {});
      resolvedArchiveStreamCache.delete(cacheKey);
    } catch {
      resolvedArchiveStreamCache.delete(cacheKey);
    } finally {
      if (!resolvedArchiveStreamCache.has(cacheKey)) clearTimeout(timer);
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let currentUrl = `${ARCHIVE_API_BASE}/download/${encodeURIComponent(identifier)}/${encodeURIComponent(filename)}`;

  try {
    for (let hop = 0; hop < 3; hop++) {
      const headers: Record<string, string> = { 'User-Agent': 'CadenceMusic/2.0' };
      if (rangeHeader) headers.Range = rangeHeader;

      const upstream = await fetch(currentUrl, {
        headers,
        redirect: 'manual',
        signal: controller.signal,
      });

      if (upstream.status >= 300 && upstream.status < 400) {
        const location = upstream.headers.get('location');
        void upstream.body?.cancel().catch(() => {});
        if (!location) throw new Error('Archive redirect missing Location header.');
        const nextUrl = new URL(location, currentUrl);
        if (nextUrl.protocol !== 'https:' || nextUrl.username || nextUrl.password) {
          throw new Error('Blocked unsafe Archive redirect protocol.');
        }
        if (isBlockedRedirectHost(nextUrl.hostname) || !isAllowedArchiveHost(nextUrl.hostname)) {
          throw new Error('Archive redirect host rejected.');
        }
        currentUrl = nextUrl.toString();
        continue;
      }

      if ((upstream.ok || upstream.status === 206) && currentUrl !== `${ARCHIVE_API_BASE}/download/${encodeURIComponent(identifier)}/${encodeURIComponent(filename)}`) {
        if (resolvedArchiveStreamCache.size >= 120) {
          const oldest = resolvedArchiveStreamCache.keys().next().value;
          if (oldest !== undefined) resolvedArchiveStreamCache.delete(oldest);
        }
        resolvedArchiveStreamCache.set(cacheKey, {
          url: currentUrl,
          expiresAt: Date.now() + STREAM_CACHE_TTL_MS,
        });
      }

      return { response: upstream, cleanup: () => clearTimeout(timer) };
    }
    throw new Error('Too many redirects from Archive stream.');
  } catch (err) {
    clearTimeout(timer);
    throw err;
  }
}

/**
 * Resolves an Audius track stream URL following redirects strictly over HTTPS
 * with an in-memory resolved CDN URL cache so seeks & downloads skip extra hops!
 */
async function fetchAudiusStreamResponse(
  trackId: string,
  rangeHeader?: string,
  timeoutMs = 20000
): Promise<{ response: globalThis.Response; cleanup: () => void }> {
  const cached = resolvedAudiusStreamCache.get(trackId);
  if (cached && cached.expiresAt > Date.now()) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const headers: Record<string, string> = { 'User-Agent': 'CadenceMusic/2.0' };
      if (rangeHeader) headers.Range = rangeHeader;
      const direct = await fetch(cached.url, {
        headers,
        redirect: 'manual',
        signal: controller.signal,
      });
      if (direct.ok || direct.status === 206) {
        return { response: direct, cleanup: () => clearTimeout(timer) };
      }
      void direct.body?.cancel().catch(() => {});
      resolvedAudiusStreamCache.delete(trackId);
    } catch {
      resolvedAudiusStreamCache.delete(trackId);
    } finally {
      // Only clear timer when falling through; successful return transfers cleanup ownership.
      if (!resolvedAudiusStreamCache.has(trackId)) clearTimeout(timer);
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let currentUrl = `${AUDIUS_API_BASE}/tracks/${encodeURIComponent(trackId)}/stream?app_name=${AUDIUS_APP_NAME}`;

  try {
    for (let hop = 0; hop < 4; hop++) {
      // Only attach Audius API credentials on the initial hop to api.audius.co,
      // never forward them to decentralized content-node redirect targets.
      const baseHeaders: Record<string, string> =
        hop === 0 ? getAudiusHeaders() : { 'User-Agent': 'CadenceMusic/2.0' };
      if (rangeHeader) baseHeaders.Range = rangeHeader;

      let upstream = await fetch(currentUrl, {
        headers: baseHeaders,
        redirect: 'manual',
        signal: controller.signal,
      });

      // If api.audius.co rejects an invalid/expired API key on a public stream, retry once unauthenticated.
      if (
        hop === 0 &&
        (upstream.status === 401 || upstream.status === 403) &&
        (AUDIUS_API_KEY || AUDIUS_BEARER_TOKEN)
      ) {
        void upstream.body?.cancel().catch(() => {});
        const publicHeaders: Record<string, string> = { 'User-Agent': 'CadenceMusic/2.0' };
        if (rangeHeader) publicHeaders.Range = rangeHeader;
        upstream = await fetch(currentUrl, {
          headers: publicHeaders,
          redirect: 'manual',
          signal: controller.signal,
        });
      }

      if (upstream.status >= 300 && upstream.status < 400) {
        const location = upstream.headers.get('location');
        void upstream.body?.cancel().catch(() => {});
        if (!location) throw new Error('Upstream redirect missing Location header.');
        const nextUrl = new URL(location, currentUrl);
        if (nextUrl.protocol !== 'https:' || nextUrl.username || nextUrl.password) {
          throw new Error('Blocked unsafe redirect protocol.');
        }
        const host = nextUrl.hostname.toLowerCase();
        if (isBlockedRedirectHost(host)) {
          throw new Error('Blocked private network redirect target.');
        }
        if (hop === 0 || isAllowedAudiusHost(host) || /\.[a-z]{2,}$/i.test(host)) {
          currentUrl = nextUrl.toString();
          continue;
        }
        throw new Error('Redirect host rejected.');
      }

      if ((upstream.ok || upstream.status === 206) && currentUrl !== `${AUDIUS_API_BASE}/tracks/${encodeURIComponent(trackId)}/stream?app_name=${AUDIUS_APP_NAME}`) {
        if (resolvedAudiusStreamCache.size >= 120) {
          const oldest = resolvedAudiusStreamCache.keys().next().value;
          if (oldest !== undefined) resolvedAudiusStreamCache.delete(oldest);
        }
        resolvedAudiusStreamCache.set(trackId, {
          url: currentUrl,
          expiresAt: Date.now() + STREAM_CACHE_TTL_MS,
        });
      }

      return { response: upstream, cleanup: () => clearTimeout(timer) };
    }
    throw new Error('Too many redirects from audio stream.');
  } catch (err) {
    clearTimeout(timer);
    throw err;
  }
}

function getYouTubeTokenHeader(req: Request): string {
  const token = req.headers['x-youtube-token'];
  return typeof token === 'string' && token.length > 20 && token.length < 4096 ? token.trim() : '';
}

/**
 * Unified modular source status registry endpoint
 */
app.get('/api/sources/status', (req: Request, res: Response) => {
  const userToken = getYouTubeTokenHeader(req);
  const ytConfigured = Boolean(YOUTUBE_API_KEY) || Boolean(userToken);
  res.json({
    google: {
      configured: Boolean(geminiAi),
    },
    youtube: {
      configured: ytConfigured,
      mode: YOUTUBE_API_KEY ? 'api-key' : userToken ? 'oauth' : 'unconfigured',
    },
    audius: {
      configured: Boolean(AUDIUS_API_KEY || AUDIUS_BEARER_TOKEN),
      mode: AUDIUS_API_KEY || AUDIUS_BEARER_TOKEN ? 'authenticated' : 'public',
    },
    jamendo: {
      configured: Boolean(JAMENDO_CLIENT_ID) && !jamendoKeyRejected,
      archiveMirrorActive: true,
    },
    archive: {
      configured: true,
      collections: ['jamendo-albums', 'netlabels', 'etree', 'opensource_audio'],
    },
    soundcloud: {
      configured: Boolean(SOUNDCLOUD_ACCESS_TOKEN) && !soundcloudKeyRejected,
    },
    lrclib: {
      configured: true,
    },
  });
});

/**
 * Reports whether official YouTube Music search is ready via server key or client OAuth token.
 */
app.get('/api/youtube-status', (req: Request, res: Response) => {
  const userToken = getYouTubeTokenHeader(req);
  const serverKeyConfigured = Boolean(YOUTUBE_API_KEY);
  const available = serverKeyConfigured || Boolean(userToken);
  res.json({
    serverKeyConfigured,
    available,
    reason: available
      ? undefined
      : 'Connect your Google account with YouTube access (or set YOUTUBE_API_KEY on the server) to search and play all YouTube Music songs in full.',
  });
});

/**
 * Reports whether a server-side Audius API key is configured (never exposes secret values).
 */
app.get('/api/audius-status', (_req: Request, res: Response) => {
  const apiKeyConfigured = Boolean(AUDIUS_API_KEY);
  const bearerConfigured = Boolean(AUDIUS_BEARER_TOKEN);
  const configured = apiKeyConfigured || bearerConfigured;
  res.json({
    configured,
    mode: configured ? 'authenticated' : 'public',
  });
});

/**
 * Fetches normalized full-length metadata for a single Audius track by ID.
 */
app.get('/api/audius/tracks/:trackId', async (req: Request, res: Response) => {
  const trackId = String(req.params.trackId ?? '').trim();
  if (!AUDIUS_ID_RE.test(trackId)) {
    res.status(400).json({ error: 'Invalid Audius track ID.' });
    return;
  }
  const track = await fetchAudiusTrackById(trackId);
  if (!track) {
    res.status(404).json({ error: 'Audius track not found.' });
    return;
  }
  res.json({ track });
});

/**
 * Real Live Trending Full-Length Music Feed (powers Home & Explore with zero fake demo songs!)
 */
app.get('/api/trending', async (req: Request, res: Response) => {
  const genre = typeof req.query.genre === 'string' ? req.query.genre.trim() : '';
  const limit = Math.max(6, Math.min(25, Number(req.query.limit ?? 18) || 18));
  const ytToken = getYouTubeTokenHeader(req);
  const cacheKey = `${genre.toLowerCase() || 'all'}:${limit}:${ytToken ? 'user' : YOUTUBE_API_KEY ? 'srv' : 'none'}`;
  const hit = trendingCache.get(cacheKey);
  if (hit && hit.expiresAt > Date.now()) {
    res.json(hit.data);
    return;
  }

  const [audius, yt] = await Promise.all([
    fetchAudiusTrending(genre || undefined, limit),
    !genre || genre.toLowerCase() === 'all'
      ? searchYouTubeMusic('', { limit: 10, accessToken: ytToken, chart: true })
      : Promise.resolve({ tracks: [], configured: Boolean(YOUTUBE_API_KEY || ytToken), error: null }),
  ]);

  const seen = new Set<string>();
  const results: NormalizedOnlineTrack[] = [];
  for (const item of [...audius, ...yt.tracks]) {
    const key = `${item.title.toLowerCase()}::${item.artist.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    results.push(item);
    if (results.length >= limit) break;
  }

  const payload = {
    genre: genre || 'All',
    youtubeConfigured: yt.configured,
    youtubeError: yt.error,
    count: results.length,
    results,
  };
  if (results.length > 0) setBoundedCache(trendingCache, cacheKey, payload, TRENDING_CACHE_TTL_MS, 24);
  res.json(payload);
});

/**
 * Unified Modular Music Search Endpoint
 * Scopes: all (YouTube first, then Jamendo, Audius, Internet Archive, SoundCloud), full, downloadable, youtube, jamendo, audius, archive, soundcloud, preview, podcast
 */
app.get('/api/search', async (req: Request, res: Response) => {
  const rawQuery = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const type = typeof req.query.type === 'string' ? req.query.type : 'all';
  const ytToken = getYouTubeTokenHeader(req);

  if (!rawQuery || rawQuery.length > 160) {
    res.status(400).json({ error: 'Please provide a search query (1–160 characters).' });
    return;
  }

  const cacheKey = `${type}:${rawQuery.toLowerCase()}:${ytToken ? 'user' : YOUTUBE_API_KEY ? 'srv' : 'none'}:${JAMENDO_CLIENT_ID ? 'jm' : 'no'}:${SOUNDCLOUD_ACCESS_TOKEN ? 'sc' : 'no'}`;
  const hit = searchCache.get(cacheKey);
  if (hit && hit.expiresAt > Date.now()) {
    res.json(hit.data);
    return;
  }

  if (type === 'google') {
    const googleRes = await searchGoogleMusicTracks(rawQuery, { accessToken: ytToken, limit: 6 });
    const payload = {
      query: rawQuery,
      youtubeCount: 0,
      jamendoCount: 0,
      audiusCount: 0,
      archiveCount: 0,
      soundcloudCount: 0,
      googleCount: googleRes.tracks.length,
      downloadableCount: googleRes.tracks.filter((t) => t.downloadAllowed).length,
      itunesCount: 0,
      youtubeConfigured: Boolean(YOUTUBE_API_KEY || ytToken),
      youtubeError: null,
      jamendoConfigured: Boolean(JAMENDO_CLIENT_ID) && !jamendoKeyRejected,
      soundcloudConfigured: Boolean(SOUNDCLOUD_ACCESS_TOKEN) && !soundcloudKeyRejected,
      googleConfigured: googleRes.configured,
      googleError: googleRes.error,
      googleCitations: googleRes.citations,
      count: googleRes.tracks.length,
      results: googleRes.tracks,
    };
    if (!googleRes.error && googleRes.tracks.length > 0) {
      setBoundedCache(searchCache, cacheKey, payload, SEARCH_CACHE_TTL_MS, 80);
    }
    res.json(payload);
    return;
  }

  const wantYouTube = type === 'all' || type === 'full' || type === 'youtube';
  const wantJamendo = type === 'all' || type === 'full' || type === 'downloadable' || type === 'jamendo';
  const wantAudius = type === 'all' || type === 'full' || type === 'downloadable' || type === 'audius';
  const wantArchive = type === 'all' || type === 'full' || type === 'downloadable' || type === 'archive' || type === 'jamendo';
  const wantSoundCloud = type === 'all' || type === 'full' || type === 'downloadable' || type === 'soundcloud';
  const wantPreview = type === 'preview';
  const wantPodcast = type === 'podcast';

  const [ytRes, jamendoResults, audiusResults, archiveResults, soundcloudResults, itunesResults] = await Promise.all([
    wantYouTube
      ? searchYouTubeMusic(rawQuery, { limit: 12, accessToken: ytToken })
      : Promise.resolve({ tracks: [], configured: Boolean(YOUTUBE_API_KEY || ytToken), error: null }),
    wantJamendo ? searchJamendoTracks(rawQuery, type === 'jamendo' ? 16 : 8) : Promise.resolve([]),
    wantAudius ? searchAudiusTracks(rawQuery, 16) : Promise.resolve([]),
    wantArchive
      ? searchArchiveTracks(
          rawQuery,
          type === 'archive' || type === 'jamendo' ? 12 : 6,
          type === 'jamendo' ? 'collection:jamendo-albums' : undefined
        )
      : Promise.resolve([]),
    wantSoundCloud ? searchSoundCloudTracks(rawQuery, 10) : Promise.resolve([]),
    wantPreview || wantPodcast
      ? searchItunesItems(rawQuery, wantPodcast ? 'podcast' : 'music', 14)
      : Promise.resolve([]),
  ]);

  const seen = new Set<string>();
  const results: NormalizedOnlineTrack[] = [];
  const ordered =
    type === 'youtube'
      ? [...ytRes.tracks]
      : type === 'jamendo'
        ? [...jamendoResults, ...archiveResults]
        : type === 'downloadable'
          ? [...jamendoResults, ...archiveResults, ...audiusResults, ...soundcloudResults].filter((t) => t.downloadAllowed)
          : type === 'audius'
            ? [...audiusResults]
            : type === 'archive'
              ? [...archiveResults]
              : type === 'soundcloud'
                ? [...soundcloudResults]
                : type === 'preview' || type === 'podcast'
                  ? [...itunesResults]
                  : [...ytRes.tracks, ...jamendoResults, ...audiusResults, ...archiveResults, ...soundcloudResults];

  for (const item of ordered) {
    const key = `${item.provider}:${item.title.toLowerCase()}::${item.artist.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    results.push(item);
  }

  const downloadableCount = results.filter((t) => t.downloadAllowed).length;
  const payload = {
    query: rawQuery,
    youtubeCount: ytRes.tracks.length,
    jamendoCount: jamendoResults.length,
    audiusCount: audiusResults.length,
    archiveCount: archiveResults.length,
    soundcloudCount: soundcloudResults.length,
    googleCount: 0,
    downloadableCount,
    itunesCount: itunesResults.length,
    youtubeConfigured: ytRes.configured,
    youtubeError: ytRes.error,
    jamendoConfigured: Boolean(JAMENDO_CLIENT_ID) && !jamendoKeyRejected,
    soundcloudConfigured: Boolean(SOUNDCLOUD_ACCESS_TOKEN) && !soundcloudKeyRejected,
    googleConfigured: Boolean(geminiAi),
    count: results.length,
    results,
  };
  if (results.length > 0) setBoundedCache(searchCache, cacheKey, payload, SEARCH_CACHE_TTL_MS, 80);
  res.json(payload);
});

app.get('/api/google-search', async (req: Request, res: Response) => {
  const rawQuery = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const ytToken = getYouTubeTokenHeader(req);
  if (!rawQuery || rawQuery.length > 160) {
    res.status(400).json({ error: 'Please provide a search query (1–160 characters).' });
    return;
  }
  const googleRes = await searchGoogleMusicTracks(rawQuery, { accessToken: ytToken, limit: 6 });
  if (!googleRes.configured) {
    res.status(503).json({
      query: rawQuery,
      googleConfigured: false,
      error: googleRes.error,
      citations: [],
      count: 0,
      results: [],
    });
    return;
  }
  res.json({
    query: rawQuery,
    googleConfigured: true,
    googleError: googleRes.error,
    citations: googleRes.citations,
    count: googleRes.tracks.length,
    results: googleRes.tracks,
  });
});

/**
 * Fast Live Search-As-You-Type Autocomplete Endpoint
 * Prioritizes FULL-LENGTH songs (YouTube Music + Audius) and artists as you type.
 */
app.get('/api/suggest', async (req: Request, res: Response) => {
  const rawQuery = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const ytToken = getYouTubeTokenHeader(req);
  if (!rawQuery || rawQuery.length > 120) {
    res.json({ query: rawQuery, suggestions: [] });
    return;
  }

  const [ytRes, audius] = await Promise.all([
    YOUTUBE_API_KEY || ytToken
      ? searchYouTubeMusic(rawQuery, { limit: 4, accessToken: ytToken })
      : Promise.resolve({ tracks: [], configured: false, error: null }),
    searchAudiusTracks(rawQuery, 6),
  ]);

  type SuggestItem = {
    id: string;
    type: 'song' | 'artist' | 'genre';
    label: string;
    subtitle?: string;
    coverUrl?: string;
    item?: NormalizedOnlineTrack;
  };

  const suggestions: SuggestItem[] = [];
  const seen = new Set<string>();
  const add = (s: SuggestItem) => {
    const k = `${s.type}:${s.label.toLowerCase()}`;
    if (seen.has(k) || suggestions.length >= 8) return;
    seen.add(k);
    suggestions.push(s);
  };

  for (const track of [...ytRes.tracks, ...audius].slice(0, 6)) {
    if (track.artist.toLowerCase().includes(rawQuery.toLowerCase())) {
      add({
        id: `art-${track.artist.toLowerCase()}`,
        type: 'artist',
        label: track.artist,
        subtitle: `Artist · ${track.provider === 'youtube' ? 'YouTube Music' : track.genre}`,
        coverUrl: track.coverUrl,
      });
    }
  }

  for (const track of ytRes.tracks.slice(0, 4)) {
    add({
      id: `sug-${track.id}`,
      type: 'song',
      label: track.title,
      subtitle: `${track.artist} · YouTube Music · Full`,
      coverUrl: track.coverUrl,
      item: track,
    });
  }

  for (const track of audius.slice(0, 6)) {
    add({
      id: `sug-${track.id}`,
      type: 'song',
      label: track.title,
      subtitle: `${track.artist} · Full track`,
      coverUrl: track.coverUrl,
      item: track,
    });
  }

  res.json({ query: rawQuery, suggestions });
});

/**
 * Similar Music Recommendations Endpoint (full-length tracks only!)
 */
const recommendationsCache = new Map<string, { expiresAt: number; payload: unknown }>();
const RECS_CACHE_TTL_MS = 5 * 60 * 1000;

function normalizeTitleKey(title: string): string {
  return title
    .toLowerCase()
    .replace(/\([^)]*(official|video|audio|lyric|lyrics|visualizer|mv|hd|4k|slowed|reverb|sped|nightcore|version|edit|radio|mix)[^)]*\)/gi, ' ')
    .replace(/\[[^\]]*(official|video|audio|lyric|lyrics|visualizer|mv|hd|4k|slowed|reverb|sped|nightcore|version|edit|radio|mix)[^\]]*\]/gi, ' ')
    .replace(/\b(ft|feat|featuring)\.?\s+[^-|()]+/gi, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

app.get('/api/recommendations', async (req: Request, res: Response) => {
  const title = typeof req.query.title === 'string' ? req.query.title.trim() : '';
  const artist = typeof req.query.artist === 'string' ? req.query.artist.trim() : '';
  const genre = typeof req.query.genre === 'string' ? req.query.genre.trim() : '';
  const mood = typeof req.query.mood === 'string' ? req.query.mood.trim() : '';
  const excludeId = typeof req.query.excludeId === 'string' ? req.query.excludeId.trim() : '';
  const limit = Math.max(4, Math.min(20, Number(req.query.limit ?? 14) || 14));
  const ytToken = getYouTubeTokenHeader(req);

  const querySeed =
    [genre, mood].filter((s) => s && !['music', 'full track', 'preview', 'local'].includes(s.toLowerCase())).join(' ') ||
    genre ||
    mood ||
    artist ||
    title ||
    'electronic chill';

  const cacheKey = `${normalizeTitleKey(title)}|${artist.toLowerCase()}|${querySeed.toLowerCase()}|${limit}|${ytToken ? 'yt' : 'pub'}`;
  const cached = recommendationsCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    res.json(cached.payload);
    return;
  }

  const [byGenre, byArtist, archiveSimilar, jamendoSimilar, trending, ytRes] = await Promise.all([
    searchAudiusTracks(querySeed, limit),
    artist && artist.toLowerCase() !== 'local device file' ? searchAudiusTracks(artist, 5) : Promise.resolve([]),
    searchArchiveTracks(querySeed, 5),
    searchJamendoTracks(querySeed, 5),
    fetchAudiusTrending(genre || undefined, limit),
    YOUTUBE_API_KEY || ytToken
      ? searchYouTubeMusic(`${querySeed} music`, { limit: 6, accessToken: ytToken })
      : Promise.resolve({ tracks: [], configured: false, error: null }),
  ]);

  const seedNorm = normalizeTitleKey(title);
  const seedArtistLower = artist.toLowerCase();
  const seenNorm = new Set<string>(seedNorm ? [seedNorm] : []);
  const results: NormalizedOnlineTrack[] = [];

  // Interleave genre/mood matches first so it plays "similar type of song" rather than just same artist
  const interleaved = [
    ...byGenre,
    ...jamendoSimilar,
    ...archiveSimilar,
    ...trending,
    ...ytRes.tracks,
    ...byArtist,
  ];

  // Pass 1: prefer different artists with matching vibe/genre
  for (const item of interleaved) {
    if (excludeId && item.id === excludeId) continue;
    const norm = normalizeTitleKey(item.title);
    if (norm && seenNorm.has(norm)) continue;
    if (seedArtistLower && item.artist.toLowerCase() === seedArtistLower) continue;
    if (norm) seenNorm.add(norm);
    results.push(item);
    if (results.length >= limit) break;
  }

  // Pass 2: backfill with same-artist different songs if needed
  if (results.length < limit) {
    for (const item of interleaved) {
      if (excludeId && item.id === excludeId) continue;
      const norm = normalizeTitleKey(item.title);
      if (norm && seenNorm.has(norm)) continue;
      if (norm) seenNorm.add(norm);
      results.push(item);
      if (results.length >= limit) break;
    }
  }

  const payload = {
    seedTitle: title,
    seedGenre: genre || mood || 'Music',
    count: results.length,
    results,
  };

  if (recommendationsCache.size > 80) {
    const firstKey = recommendationsCache.keys().next().value;
    if (firstKey) recommendationsCache.delete(firstKey);
  }
  recommendationsCache.set(cacheKey, { expiresAt: Date.now() + RECS_CACHE_TTL_MS, payload });

  res.json(payload);
});

/**
 * Studio DSP MP3 Resolver
 * Finds playable Web Audio-compatible full MP3 matches (Audius / Open Audio)
 * for a YouTube Music song so 10-band EQ, 8D Orbit, Reverb & Bass Boost can run seamlessly.
 */
const dspAlternativesCache = new Map<string, { data: unknown; expiresAt: number }>();

function cleanForDspSearch(raw: string): string {
  return raw
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\b(ft|feat|featuring)\.?\s+[^-|()]+/gi, ' ')
    .replace(/\b(19|20)\d{2}\b/g, ' ')
    .replace(/\b(best of|top hits|full album|playlist|mixtape|official|hd|4k|lyrics?)\b/gi, ' ')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function extractCleanTrackQuery(rawTitle: string, rawArtist: string): { cleanTitle: string; cleanArtist: string } {
  let titlePart = rawTitle;
  let artistPart = rawArtist.replace(/\s*-\s*Topic$/i, '').replace(/VEVO$/i, '').trim();

  // If YouTube video title embeds "Artist - Song", split cleanly
  const dashIdx = titlePart.indexOf(' - ');
  if (dashIdx > 1 && dashIdx < titlePart.length - 3) {
    const left = titlePart.slice(0, dashIdx).trim();
    const right = titlePart.slice(dashIdx + 3).trim();
    if (right.length >= 2) {
      if (!artistPart || left.toLowerCase().includes(artistPart.toLowerCase().slice(0, 4))) {
        artistPart = left;
      }
      titlePart = right;
    }
  }

  const cleanTitle = cleanForDspSearch(titlePart) || normalizeTitleKey(rawTitle) || rawTitle.trim();
  const cleanArtist = cleanForDspSearch(artistPart) || artistPart.toLowerCase();
  return { cleanTitle, cleanArtist };
}

function tokenOverlapScore(a: string, b: string): number {
  const ta = new Set(a.split(/\s+/).filter((w) => w.length >= 2));
  const tb = new Set(b.split(/\s+/).filter((w) => w.length >= 2));
  if (ta.size === 0 || tb.size === 0) return 0;
  let matches = 0;
  for (const w of ta) {
    if (tb.has(w)) matches++;
  }
  return matches / Math.max(ta.size, tb.size);
}

app.get('/api/dsp-alternatives', async (req: Request, res: Response) => {
  const rawTitle = typeof req.query.title === 'string' ? req.query.title.trim() : '';
  const rawArtist = typeof req.query.artist === 'string' ? req.query.artist.trim() : '';
  const targetDuration = Number(req.query.duration ?? 0) || 0;

  if (!rawTitle) {
    res.status(400).json({ error: 'Missing track title.' });
    return;
  }

  const { cleanTitle, cleanArtist } = extractCleanTrackQuery(rawTitle, rawArtist);
  const cacheKey = `v2|${cleanTitle}|${cleanArtist}|${Math.round(targetDuration / 15)}`;
  const cached = dspAlternativesCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    res.json(cached.data);
    return;
  }

  const titleWords = cleanTitle.split(/\s+/).filter((w) => w.length >= 2);
  const shortTitle = titleWords.slice(0, 4).join(' ') || cleanTitle;
  const coreKeywords = titleWords.slice(0, 2).join(' ') || shortTitle;
  const combinedQuery = cleanArtist ? `${shortTitle} ${cleanArtist}`.split(/\s+/).slice(0, 6).join(' ') : shortTitle;

  const [audiusPrimary, audiusShort, audiusArtist, jamendoMatches, archiveMatches] = await Promise.all([
    searchAudiusTracks(combinedQuery, 8),
    shortTitle && shortTitle !== combinedQuery ? searchAudiusTracks(shortTitle, 8) : Promise.resolve([]),
    cleanArtist && cleanArtist.length >= 3 ? searchAudiusTracks(cleanArtist, 6) : Promise.resolve([]),
    searchJamendoTracks(shortTitle, 6),
    searchArchiveTracks(shortTitle, 5),
  ]);

  let pool = [...audiusPrimary, ...audiusShort, ...audiusArtist, ...jamendoMatches, ...archiveMatches];
  if (pool.length < 2 && coreKeywords && coreKeywords !== shortTitle) {
    const fallback = await searchAudiusTracks(coreKeywords, 6);
    pool = [...pool, ...fallback];
  }

  const seenIds = new Set<string>();
  const scored: Array<{
    track: NormalizedOnlineTrack;
    confidence: 'exact' | 'close';
    matchLabel: string;
    score: number;
  }> = [];

  for (const cand of pool) {
    if (seenIds.has(cand.id)) continue;
    seenIds.add(cand.id);
    if (cand.durationSec < 45) continue;

    const candTitle = normalizeTitleKey(cand.title);
    const candArtist = normalizeTitleKey(cand.artist);
    const titleScore = tokenOverlapScore(cleanTitle, candTitle);
    const artistScore = cleanArtist ? tokenOverlapScore(cleanArtist, candArtist) : 0;
    const durationBonus =
      targetDuration > 45 && Math.abs(cand.durationSec - targetDuration) <= 18 ? 0.16 : 0;
    const exactTitleEq = Boolean(cleanTitle && candTitle && candTitle === cleanTitle);

    const totalScore = titleScore * 0.65 + artistScore * 0.35 + durationBonus + (exactTitleEq ? 0.2 : 0);
    const isExact = (exactTitleEq && artistScore >= 0.4) || (titleScore >= 0.72 && artistScore >= 0.5);

    scored.push({
      track: cand,
      confidence: isExact ? 'exact' : 'close',
      matchLabel: isExact
        ? 'Exact Studio MP3'
        : cand.provider === 'archive'
          ? 'Open Audio MP3'
          : cand.provider === 'jamendo'
            ? 'Jamendo CC MP3'
            : 'Audius Studio MP3',
      score: totalScore,
    });
  }

  scored.sort((a, b) => b.score - a.score);
  const top = scored.slice(0, 4).map(({ track, confidence, matchLabel }) => ({
    track,
    confidence,
    matchLabel,
  }));

  const exactItem = top.find((x) => x.confidence === 'exact')?.track ?? null;
  const payload = {
    queryTitle: cleanTitle,
    queryArtist: cleanArtist,
    exactMatch: exactItem,
    alternatives: top,
  };

  setBoundedCache(dspAlternativesCache, cacheKey, payload, RECS_CACHE_TTL_MS, 80);
  res.json(payload);
});

/**
 * Same-origin full-length audio streaming proxy for Audius MP3 tracks (supports HTTP Range 206 seeking & Web Audio 10-band EQ!)
 */
app.get('/api/audio-stream/:trackId', async (req: Request, res: Response) => {
  const trackId = String(req.params.trackId ?? '');
  if (!AUDIUS_ID_RE.test(trackId)) {
    res.status(400).json({ error: 'Invalid Audius track ID.' });
    return;
  }

  const rangeHeader = typeof req.headers.range === 'string' ? req.headers.range : undefined;
  let handle: { response: globalThis.Response; cleanup: () => void } | null = null;
  try {
    handle = await fetchAudiusStreamResponse(trackId, rangeHeader, 20000);
    const upstream = handle.response;
    if (!upstream.ok && upstream.status !== 206) {
      handle.cleanup();
      res.status(upstream.status || 502).json({ error: 'Could not stream track audio.' });
      return;
    }

    res.status(upstream.status === 206 ? 206 : 200);
    res.setHeader('Content-Type', upstream.headers.get('content-type') || 'audio/mpeg');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'private, max-age=1800');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    const contentLength = upstream.headers.get('content-length');
    if (contentLength) res.setHeader('Content-Length', contentLength);
    const contentRange = upstream.headers.get('content-range');
    if (contentRange) res.setHeader('Content-Range', contentRange);

    if (!upstream.body) {
      handle.cleanup();
      res.end();
      return;
    }

    const nodeStream = Readable.fromWeb(upstream.body as unknown as Parameters<typeof Readable.fromWeb>[0]);
    const done = () => handle?.cleanup();
    nodeStream.on('end', done);
    nodeStream.on('error', done);
    res.on('close', () => {
      nodeStream.destroy();
      done();
    });
    nodeStream.pipe(res);
  } catch {
    handle?.cleanup();
    if (!res.headersSent) {
      res.status(504).json({ error: 'Audio stream timed out.' });
    }
  }
});

/**
 * Same-origin full-length audio streaming proxy for open-licensed Internet Archive MP3 tracks
 */
app.get('/api/archive-stream/:identifier/:file', async (req: Request, res: Response) => {
  const identifier = String(req.params.identifier ?? '').trim();
  const file = String(req.params.file ?? '').trim();
  if (!ARCHIVE_ID_RE.test(identifier) || !isSafeArchiveFile(file)) {
    res.status(400).json({ error: 'Invalid Open Audio track identifier or filename.' });
    return;
  }

  const rangeHeader = typeof req.headers.range === 'string' ? req.headers.range : undefined;
  let handle: { response: globalThis.Response; cleanup: () => void } | null = null;
  try {
    handle = await fetchArchiveStreamResponse(identifier, file, rangeHeader, 20000);
    const upstream = handle.response;
    if (!upstream.ok && upstream.status !== 206) {
      handle.cleanup();
      res.status(upstream.status || 502).json({ error: 'Could not stream Open Audio track.' });
      return;
    }

    res.status(upstream.status === 206 ? 206 : 200);
    res.setHeader('Content-Type', upstream.headers.get('content-type') || 'audio/mpeg');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    const contentLength = upstream.headers.get('content-length');
    if (contentLength) res.setHeader('Content-Length', contentLength);
    const contentRange = upstream.headers.get('content-range');
    if (contentRange) res.setHeader('Content-Range', contentRange);

    if (!upstream.body) {
      handle.cleanup();
      res.end();
      return;
    }

    const nodeStream = Readable.fromWeb(upstream.body as unknown as Parameters<typeof Readable.fromWeb>[0]);
    const done = () => handle?.cleanup();
    nodeStream.on('end', done);
    nodeStream.on('error', done);
    res.on('close', () => {
      nodeStream.destroy();
      done();
    });
    nodeStream.pipe(res);
  } catch {
    handle?.cleanup();
    if (!res.headersSent) {
      res.status(504).json({ error: 'Open Audio stream timed out.' });
    }
  }
});

/**
 * Same-origin streaming proxy for Jamendo tracks (requires JAMENDO_CLIENT_ID)
 */
async function fetchJamendoTrackDetails(trackId: string): Promise<{ streamUrl?: string; downloadUrl?: string; downloadAllowed: boolean } | null> {
  if (!JAMENDO_CLIENT_ID || !JAMENDO_ID_RE.test(trackId)) return null;
  const metaUrl = `${JAMENDO_API_BASE}/tracks/?client_id=${encodeURIComponent(JAMENDO_CLIENT_ID)}&format=json&id=${encodeURIComponent(trackId)}&audioformat=mp32`;
  const res = await fetchJsonWithTimeout(metaUrl, { headers: { 'User-Agent': 'CadenceMusic/2.0' } }, 6500);
  if (!res.ok || !res.data) return null;
  const row = (res.data as { results?: Array<Record<string, unknown>> }).results?.[0];
  if (!row) return null;
  const streamUrl = typeof row.audio === 'string' && row.audio.startsWith('https://') ? row.audio : undefined;
  const downloadUrl = typeof row.audiodownload === 'string' && row.audiodownload.startsWith('https://') ? row.audiodownload : streamUrl;
  return {
    streamUrl,
    downloadUrl,
    downloadAllowed: row.audiodownload_allowed === true,
  };
}

async function fetchAllowlistedAudioUrl(
  initialUrl: string,
  hostCheck: (host: string) => boolean,
  rangeHeader?: string,
  extraHeaders: Record<string, string> = {},
  timeoutMs = 20000
): Promise<{ response: globalThis.Response; cleanup: () => void }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let currentUrl = initialUrl;

  try {
    for (let hop = 0; hop < 3; hop++) {
      const parsed = new URL(currentUrl);
      if (parsed.protocol !== 'https:' || isBlockedRedirectHost(parsed.hostname) || !hostCheck(parsed.hostname)) {
        throw new Error('Disallowed upstream host.');
      }
      const headers: Record<string, string> = {
        'User-Agent': 'CadenceMusic/2.0',
        ...(hop === 0 ? extraHeaders : {}),
      };
      if (rangeHeader) headers.Range = rangeHeader;

      const upstream = await fetch(currentUrl, {
        headers,
        redirect: 'manual',
        signal: controller.signal,
      });

      if (upstream.status >= 300 && upstream.status < 400) {
        const location = upstream.headers.get('location');
        void upstream.body?.cancel().catch(() => {});
        if (!location) throw new Error('Redirect missing Location header.');
        const next = new URL(location, currentUrl);
        if (next.protocol !== 'https:' || isBlockedRedirectHost(next.hostname) || !hostCheck(next.hostname)) {
          throw new Error('Blocked unsafe redirect host.');
        }
        currentUrl = next.toString();
        continue;
      }
      return { response: upstream, cleanup: () => clearTimeout(timer) };
    }
    throw new Error('Too many upstream redirects.');
  } catch (err) {
    clearTimeout(timer);
    throw err;
  }
}

app.get('/api/jamendo-stream/:trackId', async (req: Request, res: Response) => {
  const trackId = String(req.params.trackId ?? '').trim();
  if (!JAMENDO_CLIENT_ID || !JAMENDO_ID_RE.test(trackId)) {
    res.status(404).json({ error: 'Jamendo track unavailable.' });
    return;
  }
  const details = await fetchJamendoTrackDetails(trackId);
  if (!details?.streamUrl) {
    res.status(404).json({ error: 'Jamendo stream not found.' });
    return;
  }
  const rangeHeader = typeof req.headers.range === 'string' ? req.headers.range : undefined;
  let handle: { response: globalThis.Response; cleanup: () => void } | null = null;
  try {
    handle = await fetchAllowlistedAudioUrl(details.streamUrl, isAllowedJamendoHost, rangeHeader, {}, 20000);
    const upstream = handle.response;
    if (!upstream.ok && upstream.status !== 206) {
      handle.cleanup();
      res.status(upstream.status || 502).json({ error: 'Could not stream Jamendo track.' });
      return;
    }
    res.status(upstream.status === 206 ? 206 : 200);
    res.setHeader('Content-Type', upstream.headers.get('content-type') || 'audio/mpeg');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'private, max-age=1800');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const contentLength = upstream.headers.get('content-length');
    if (contentLength) res.setHeader('Content-Length', contentLength);
    const contentRange = upstream.headers.get('content-range');
    if (contentRange) res.setHeader('Content-Range', contentRange);
    if (!upstream.body) {
      handle.cleanup();
      res.end();
      return;
    }
    const nodeStream = Readable.fromWeb(upstream.body as unknown as Parameters<typeof Readable.fromWeb>[0]);
    const done = () => handle?.cleanup();
    nodeStream.on('end', done);
    nodeStream.on('error', done);
    res.on('close', () => {
      nodeStream.destroy();
      done();
    });
    nodeStream.pipe(res);
  } catch {
    handle?.cleanup();
    if (!res.headersSent) res.status(504).json({ error: 'Jamendo stream timed out.' });
  }
});

/**
 * Same-origin streaming proxy for registered SoundCloud API tracks (requires SOUNDCLOUD_ACCESS_TOKEN)
 */
app.get('/api/soundcloud-stream/:trackId', async (req: Request, res: Response) => {
  const trackId = String(req.params.trackId ?? '').trim();
  if (!SOUNDCLOUD_ACCESS_TOKEN || !SOUNDCLOUD_ID_RE.test(trackId)) {
    res.status(404).json({ error: 'SoundCloud stream unavailable.' });
    return;
  }
  const rangeHeader = typeof req.headers.range === 'string' ? req.headers.range : undefined;
  let handle: { response: globalThis.Response; cleanup: () => void } | null = null;
  try {
    handle = await fetchAllowlistedAudioUrl(
      `${SOUNDCLOUD_API_BASE}/tracks/${encodeURIComponent(trackId)}/stream`,
      isAllowedSoundCloudHost,
      rangeHeader,
      { Authorization: `OAuth ${SOUNDCLOUD_ACCESS_TOKEN}` },
      20000
    );
    const upstream = handle.response;
    if (!upstream.ok && upstream.status !== 206) {
      handle.cleanup();
      res.status(upstream.status || 502).json({ error: 'Could not stream SoundCloud track.' });
      return;
    }
    res.status(upstream.status === 206 ? 206 : 200);
    res.setHeader('Content-Type', upstream.headers.get('content-type') || 'audio/mpeg');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'private, max-age=1800');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const contentLength = upstream.headers.get('content-length');
    if (contentLength) res.setHeader('Content-Length', contentLength);
    const contentRange = upstream.headers.get('content-range');
    if (contentRange) res.setHeader('Content-Range', contentRange);
    if (!upstream.body) {
      handle.cleanup();
      res.end();
      return;
    }
    const nodeStream = Readable.fromWeb(upstream.body as unknown as Parameters<typeof Readable.fromWeb>[0]);
    const done = () => handle?.cleanup();
    nodeStream.on('end', done);
    nodeStream.on('error', done);
    res.on('close', () => {
      nodeStream.destroy();
      done();
    });
    nodeStream.pipe(res);
  } catch {
    handle?.cleanup();
    if (!res.headersSent) res.status(504).json({ error: 'SoundCloud stream timed out.' });
  }
});

/**
 * Helper to stream an upstream audio response directly to the client with a hard byte cap
 * (eliminates buffering 10–45 MB files in server RAM and enables real browser progress bars).
 */
function streamDownloadWithCap(
  upstream: globalThis.Response,
  res: Response,
  cleanup: () => void,
  fallbackMime = 'audio/mpeg'
): void {
  const declaredLen = Number(upstream.headers.get('content-length') ?? 0);
  if (declaredLen > MAX_AUDIO_BYTES) {
    void upstream.body?.cancel().catch(() => {});
    cleanup();
    res.status(413).json({ error: 'Audio file exceeds maximum offline download size (45 MB).' });
    return;
  }

  const mime = (upstream.headers.get('content-type') || fallbackMime).split(';')[0].trim() || fallbackMime;
  res.setHeader('Content-Type', mime);
  if (declaredLen > 0) res.setHeader('Content-Length', String(declaredLen));
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (!upstream.body) {
    cleanup();
    res.end();
    return;
  }

  const nodeStream = Readable.fromWeb(upstream.body as unknown as Parameters<typeof Readable.fromWeb>[0]);
  let sentBytes = 0;
  let aborted = false;

  nodeStream.on('data', (chunk: Buffer) => {
    sentBytes += chunk.byteLength;
    if (sentBytes > MAX_AUDIO_BYTES) {
      aborted = true;
      nodeStream.destroy();
      cleanup();
      if (!res.headersSent) {
        res.status(413).json({ error: 'Downloaded audio file exceeds 45 MB limit.' });
      } else {
        res.destroy();
      }
      return;
    }
    if (!aborted && !res.write(chunk)) {
      nodeStream.pause();
      res.once('drain', () => nodeStream.resume());
    }
  });

  nodeStream.on('end', () => {
    cleanup();
    if (!aborted && !res.writableEnded) res.end();
  });

  nodeStream.on('error', () => {
    cleanup();
    if (!res.headersSent) {
      res.status(502).json({ error: 'Upstream download interrupted.' });
    } else if (!res.writableEnded) {
      res.destroy();
    }
  });

  res.on('close', () => {
    if (!res.writableEnded) nodeStream.destroy();
    cleanup();
  });
}

/**
 * Full-Length Offline Audio Download Proxy
 * STRICTLY REQUIRES A VERIFIED FIREBASE AUTH ID TOKEN (no sign-in = no download allowed!).
 * Streams chunk-by-chunk for instant time-to-first-byte and smooth client progress bars.
 */
app.get('/api/download-audio', async (req: Request, res: Response) => {
  const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization : '';
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const verifiedUser = await verifyFirebaseIdToken(bearerToken);

  if (!verifiedUser) {
    res.status(401).json({
      error: 'Sign in with Google to download full songs for offline listening.',
    });
    return;
  }

  const audiusId = typeof req.query.audiusId === 'string' ? req.query.audiusId.trim() : '';

  if (audiusId) {
    if (!AUDIUS_ID_RE.test(audiusId)) {
      res.status(400).json({ error: 'Invalid Audius track ID.' });
      return;
    }
    // Enforce track license & is_downloadable check server-side
    const meta = await fetchAudiusTrackById(audiusId);
    if (!meta || !meta.downloadAllowed) {
      res.status(403).json({
        error: 'This track is stream-only under its artist license and cannot be downloaded.',
      });
      return;
    }
    let handle: { response: globalThis.Response; cleanup: () => void } | null = null;
    try {
      handle = await fetchAudiusStreamResponse(audiusId, undefined, 45000);
      const upstream = handle.response;
      if (!upstream.ok) {
        handle.cleanup();
        res.status(upstream.status || 502).json({ error: 'Could not download full track audio.' });
        return;
      }
      streamDownloadWithCap(upstream, res, handle.cleanup, 'audio/mpeg');
      return;
    } catch {
      handle?.cleanup();
      if (!res.headersSent) res.status(504).json({ error: 'Full-track download timed out.' });
      return;
    }
  }

  const jamendoId = typeof req.query.jamendoId === 'string' ? req.query.jamendoId.trim() : '';
  if (jamendoId) {
    if (!JAMENDO_CLIENT_ID || !JAMENDO_ID_RE.test(jamendoId)) {
      res.status(400).json({ error: 'Invalid or unconfigured Jamendo track ID.' });
      return;
    }
    const details = await fetchJamendoTrackDetails(jamendoId);
    if (!details || !details.downloadAllowed || !details.downloadUrl) {
      res.status(403).json({
        error: 'Jamendo track does not have audiodownload_allowed enabled by the artist.',
      });
      return;
    }
    let handle: { response: globalThis.Response; cleanup: () => void } | null = null;
    try {
      handle = await fetchAllowlistedAudioUrl(details.downloadUrl, isAllowedJamendoHost, undefined, {}, 45000);
      const upstream = handle.response;
      if (!upstream.ok) {
        handle.cleanup();
        res.status(upstream.status || 502).json({ error: 'Could not download Jamendo MP3.' });
        return;
      }
      streamDownloadWithCap(upstream, res, handle.cleanup, 'audio/mpeg');
      return;
    } catch {
      handle?.cleanup();
      if (!res.headersSent) res.status(504).json({ error: 'Jamendo download timed out.' });
      return;
    }
  }

  const soundcloudId = typeof req.query.soundcloudId === 'string' ? req.query.soundcloudId.trim() : '';
  if (soundcloudId) {
    if (!SOUNDCLOUD_ACCESS_TOKEN || !SOUNDCLOUD_ID_RE.test(soundcloudId)) {
      res.status(400).json({ error: 'Invalid or unconfigured SoundCloud track ID.' });
      return;
    }
    const metaRes = await fetchJsonWithTimeout(
      `${SOUNDCLOUD_API_BASE}/tracks/${encodeURIComponent(soundcloudId)}`,
      { headers: { Authorization: `OAuth ${SOUNDCLOUD_ACCESS_TOKEN}` } },
      6500
    );
    const meta = (metaRes.data as { downloadable?: boolean } | null) ?? null;
    if (!metaRes.ok || !meta || meta.downloadable !== true) {
      res.status(403).json({ error: 'SoundCloud track is stream-only (downloadable=false).' });
      return;
    }
    let handle: { response: globalThis.Response; cleanup: () => void } | null = null;
    try {
      handle = await fetchAllowlistedAudioUrl(
        `${SOUNDCLOUD_API_BASE}/tracks/${encodeURIComponent(soundcloudId)}/download`,
        isAllowedSoundCloudHost,
        undefined,
        { Authorization: `OAuth ${SOUNDCLOUD_ACCESS_TOKEN}` },
        45000
      );
      const upstream = handle.response;
      if (!upstream.ok) {
        handle.cleanup();
        res.status(upstream.status || 502).json({ error: 'Could not download SoundCloud audio.' });
        return;
      }
      streamDownloadWithCap(upstream, res, handle.cleanup, 'audio/mpeg');
      return;
    } catch {
      handle?.cleanup();
      if (!res.headersSent) res.status(504).json({ error: 'SoundCloud download timed out.' });
      return;
    }
  }

  const archiveId = typeof req.query.archiveId === 'string' ? req.query.archiveId.trim() : '';
  const archiveFile = typeof req.query.file === 'string' ? req.query.file.trim() : '';
  if (archiveId || archiveFile) {
    if (!ARCHIVE_ID_RE.test(archiveId) || !isSafeArchiveFile(archiveFile)) {
      res.status(400).json({ error: 'Invalid Open Audio identifier or filename.' });
      return;
    }
    let handle: { response: globalThis.Response; cleanup: () => void } | null = null;
    try {
      handle = await fetchArchiveStreamResponse(archiveId, archiveFile, undefined, 45000);
      const upstream = handle.response;
      if (!upstream.ok) {
        handle.cleanup();
        res.status(upstream.status || 502).json({ error: 'Could not download Open Audio MP3.' });
        return;
      }
      streamDownloadWithCap(upstream, res, handle.cleanup, 'audio/mpeg');
      return;
    } catch {
      handle?.cleanup();
      if (!res.headersSent) res.status(504).json({ error: 'Open Audio download timed out.' });
      return;
    }
  }

  // Secondary strictly allowlisted host check for iTunes preview URLs
  const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
  if (!rawUrl || rawUrl.length > 1000) {
    res.status(400).json({ error: 'Provide a valid downloadable track ID or audio URL.' });
    return;
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    res.status(400).json({ error: 'Invalid audio URL format.' });
    return;
  }

  if (parsed.protocol !== 'https:' || !isAllowedItunesAudioHost(parsed.hostname)) {
    res.status(403).json({ error: 'Audio host is not permitted for offline download proxy.' });
    return;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const upstream = await fetch(parsed.toString(), {
      signal: controller.signal,
      redirect: 'manual',
    });

    if (upstream.status >= 300 && upstream.status < 400) {
      res.status(403).json({ error: 'Redirected audio URLs are blocked.' });
      return;
    }
    if (!upstream.ok) {
      res.status(upstream.status || 502).json({ error: 'Could not download audio from upstream CDN.' });
      return;
    }

    const contentLength = Number(upstream.headers.get('content-length') ?? 0);
    if (contentLength > MAX_AUDIO_BYTES) {
      res.status(413).json({ error: 'Audio file exceeds maximum allowed size.' });
      return;
    }

    const contentType = upstream.headers.get('content-type') ?? 'audio/mp4';
    if (!/^(audio\/|video\/mp4|application\/octet-stream)/i.test(contentType)) {
      res.status(415).json({ error: 'Upstream resource is not a supported audio file.' });
      return;
    }

    const buf = Buffer.from(await upstream.arrayBuffer());
    if (buf.byteLength === 0 || buf.byteLength > MAX_AUDIO_BYTES) {
      res.status(413).json({ error: 'Audio payload size out of bounds.' });
      return;
    }

    res.setHeader('Content-Type', contentType.split(';')[0].trim() || 'audio/mp4');
    res.setHeader('Content-Length', String(buf.byteLength));
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(buf);
  } catch {
    res.status(504).json({ error: 'Audio download timed out.' });
  } finally {
    clearTimeout(timer);
  }
});

function cleanSongTitleForLyrics(rawTitle: string, rawArtist: string): {
  title: string;
  artist: string;
  shortTitle: string;
} {
  let artist = rawArtist
    .replace(/\s*-\s*topic$/i, '')
    .replace(/\b(?:vevo|official|records|music|entertainment)\b/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  let title = rawTitle
    .replace(/\|.*$/, '')
    .replace(/\/\/.*$/, '')
    .replace(/\((?:official|full|lyrical|lyric|music|audio|hd|4k|live|feat\.?|ft\.?|remix|version)[^)]*\)/gi, '')
    .replace(/\[(?:official|full|lyrical|lyric|music|audio|hd|4k|live|feat\.?|ft\.?|remix|version)[^\]]*\]/gi, '')
    .replace(/\b(?:ft|feat)\.?\s+[^-|•]+/gi, '')
    .replace(/["""'']/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  const dashSplit = title.split(/\s+[-–—]\s+/);
  if (dashSplit.length >= 2) {
    const left = dashSplit[0].trim();
    const right = dashSplit.slice(1).join(' ').trim();
    if (!artist || left.toLowerCase() === artist.toLowerCase() || left.toLowerCase().includes(artist.toLowerCase())) {
      if (!artist) artist = left;
      title = right;
    } else if (right.toLowerCase().includes(artist.toLowerCase())) {
      title = left;
    }
  }

  title = title.replace(/^[-–—:\s]+|[-–—:\s]+$/g, '').trim();
  const words = title.split(/\s+/).filter(Boolean);
  const shortTitle = words.slice(0, 3).join(' ');

  return { title: title || rawTitle.trim(), artist, shortTitle };
}

/**
 * Real Live Synchronized Lyrics Lookup via LRCLIB
 */
app.get('/api/lyrics', async (req: Request, res: Response) => {
  const rawTitle = typeof req.query.title === 'string' ? req.query.title.trim() : '';
  const rawArtist = typeof req.query.artist === 'string' ? req.query.artist.trim() : '';
  const manualQuery = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const duration = Number(req.query.duration ?? 0);

  if (!rawTitle && !manualQuery) {
    res.status(400).json({ error: 'Track title or search query is required.' });
    return;
  }

  const lrcHeaders = { 'User-Agent': 'CadenceMusicApp/2.0' };
  const cleaned = cleanSongTitleForLyrics(rawTitle, rawArtist);

  type LrcItem = {
    syncedLyrics?: string;
    plainLyrics?: string;
    trackName?: string;
    artistName?: string;
    duration?: number;
  };

  const pickBest = (items: LrcItem[]): LrcItem | null => {
    if (items.length === 0) return null;
    const synced = items.filter((x) => Boolean(x.syncedLyrics));
    const pool = synced.length > 0 ? synced : items.filter((x) => Boolean(x.plainLyrics));
    if (pool.length === 0) return null;
    if (duration > 30) {
      pool.sort((a, b) => Math.abs((a.duration ?? duration) - duration) - Math.abs((b.duration ?? duration) - duration));
    }
    return pool[0];
  };

  if (manualQuery) {
    const manualRes = await fetchJsonWithTimeout(
      `${LRCLIB_API_BASE}/search?q=${encodeURIComponent(manualQuery)}`,
      { headers: lrcHeaders },
      6000
    );
    if (manualRes.ok && Array.isArray(manualRes.data)) {
      const best = pickBest(manualRes.data as LrcItem[]);
      if (best) {
        res.json({
          found: true,
          provider: 'lrclib',
          syncedLyrics: best.syncedLyrics ?? null,
          plainLyrics: best.plainLyrics ?? null,
          matchedTitle: best.trackName ?? rawTitle,
          matchedArtist: best.artistName ?? rawArtist,
        });
        return;
      }
    }
    res.json({ found: false, provider: 'lrclib', syncedLyrics: null, plainLyrics: null });
    return;
  }

  if (cleaned.title && cleaned.artist) {
    const exactUrl = `${LRCLIB_API_BASE}/get?track_name=${encodeURIComponent(cleaned.title)}&artist_name=${encodeURIComponent(cleaned.artist)}${duration > 30 ? `&duration=${Math.round(duration)}` : ''}`;
    const exactRes = await fetchJsonWithTimeout(exactUrl, { headers: lrcHeaders }, 5000);
    if (exactRes.ok && exactRes.data) {
      const body = exactRes.data as LrcItem;
      if (body.syncedLyrics || body.plainLyrics) {
        res.json({
          found: true,
          provider: 'lrclib',
          syncedLyrics: body.syncedLyrics ?? null,
          plainLyrics: body.plainLyrics ?? null,
          matchedTitle: body.trackName ?? cleaned.title,
          matchedArtist: body.artistName ?? cleaned.artist,
        });
        return;
      }
    }
  }

  const searchQueries = Array.from(
    new Set(
      [
        `${cleaned.title} ${cleaned.artist}`.trim(),
        cleaned.title.trim(),
        cleaned.shortTitle.trim(),
      ].filter((q) => q.length >= 2)
    )
  );

  for (const q of searchQueries) {
    const searchRes = await fetchJsonWithTimeout(
      `${LRCLIB_API_BASE}/search?q=${encodeURIComponent(q)}`,
      { headers: lrcHeaders },
      5500
    );
    if (searchRes.ok && Array.isArray(searchRes.data) && searchRes.data.length > 0) {
      const best = pickBest(searchRes.data as LrcItem[]);
      if (best) {
        res.json({
          found: true,
          provider: 'lrclib',
          syncedLyrics: best.syncedLyrics ?? null,
          plainLyrics: best.plainLyrics ?? null,
          matchedTitle: best.trackName ?? cleaned.title,
          matchedArtist: best.artistName ?? cleaned.artist,
        });
        return;
      }
    }
  }

  res.json({ found: false, provider: 'lrclib', syncedLyrics: null, plainLyrics: null });
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Cadence server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
