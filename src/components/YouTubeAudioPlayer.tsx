import { useEffect, useRef, useState } from 'react';
import { Maximize2 } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { isYouTubeEngineTrack } from '../sources/sourceRegistry';

declare global {
  interface Window {
    YT?: {
      Player: new (
        el: HTMLElement | string,
        opts: {
          videoId: string;
          playerVars?: Record<string, string | number>;
          events?: {
            onReady?: (e: { target: YTPlayerInstance }) => void;
            onStateChange?: (e: { data: number; target: YTPlayerInstance }) => void;
          };
        }
      ) => YTPlayerInstance;
      PlayerState?: {
        ENDED: number;
        PLAYING: number;
        PAUSED: number;
        BUFFERING: number;
      };
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

interface YTPlayerInstance {
  loadVideoById: (videoId: string) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  setVolume: (volume: number) => void;
  setPlaybackRate?: (suggestedRate: number) => void;
  getAvailablePlaybackRates?: () => number[];
  mute: () => void;
  unMute: () => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  destroy: () => void;
}

let ytApiPromise: Promise<void> | null = null;

function loadYouTubeIframeApi(): Promise<void> {
  if (window.YT?.Player) return Promise.resolve();
  if (ytApiPromise) return ytApiPromise;
  ytApiPromise = new Promise<void>((resolve) => {
    const existing = document.querySelector('script[src="https://www.youtube.com/iframe_api"]');
    if (!existing) {
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      document.head.appendChild(script);
    }
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prev?.();
      resolve();
    };
  });
  return ytApiPromise;
}

/**
 * Official Visible YouTube IFrame Player controller for mainstream YouTube Music streaming.
 * Respects YouTube terms: always stays visibly rendered (docked card when minimized, full 16:9 stage in NowPlaying)
 * with zero audio stripping or MP3 downloading.
 */
export function YouTubeAudioPlayer() {
  const {
    currentTrack,
    isPlaying,
    volume,
    isMuted,
    audioEffects,
    nowPlayingOpen,
    setNowPlayingOpen,
    pendingSeekRef,
    syncExternalPlaybackTime,
    setPlayingFromExternal,
    playNext,
  } = useApp();

  const playbackRate = audioEffects.playbackRate;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YTPlayerInstance | null>(null);
  const readyRef = useRef(false);
  const activeVideoIdRef = useRef<string | null>(null);
  const [stageRect, setStageRect] = useState<{ left: number; top: number; width: number; height: number } | null>(null);

  const callbacksRef = useRef({ playNext, setPlayingFromExternal, isPlaying, volume, isMuted, playbackRate });
  callbacksRef.current = { playNext, setPlayingFromExternal, isPlaying, volume, isMuted, playbackRate };

  const videoId = isYouTubeEngineTrack(currentTrack) ? currentTrack?.youtubeVideoId || null : null;

  // Keep player container visibly aligned over #cadence-yt-stage inside NowPlayingModal when expanded
  useEffect(() => {
    if (!videoId || !nowPlayingOpen) {
      setStageRect(null);
      return;
    }

    let rafId = 0;
    const syncRect = () => {
      const stage = document.getElementById('cadence-yt-stage');
      if (stage) {
        const rect = stage.getBoundingClientRect();
        if (rect.width >= 120 && rect.height >= 90) {
          setStageRect((prev) =>
            prev &&
            Math.abs(prev.left - rect.left) < 1 &&
            Math.abs(prev.top - rect.top) < 1 &&
            Math.abs(prev.width - rect.width) < 1 &&
            Math.abs(prev.height - rect.height) < 1
              ? prev
              : { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
          );
        }
      }
      rafId = window.requestAnimationFrame(syncRect);
    };

    rafId = window.requestAnimationFrame(syncRect);
    return () => window.cancelAnimationFrame(rafId);
  }, [videoId, nowPlayingOpen]);

  useEffect(() => {
    if (!videoId) {
      if (playerRef.current) {
        try {
          playerRef.current.destroy();
        } catch {
          // ignore
        }
        playerRef.current = null;
        readyRef.current = false;
        activeVideoIdRef.current = null;
      }
      return;
    }

    let cancelled = false;
    void loadYouTubeIframeApi().then(() => {
      if (cancelled || !containerRef.current || !window.YT?.Player) return;

      if (playerRef.current && readyRef.current) {
        if (activeVideoIdRef.current !== videoId) {
          activeVideoIdRef.current = videoId;
          playerRef.current.loadVideoById(videoId);
          if (!callbacksRef.current.isPlaying) playerRef.current.pauseVideo();
        }
        return;
      }

      activeVideoIdRef.current = videoId;
      playerRef.current = new window.YT.Player(containerRef.current, {
        videoId,
        playerVars: {
          autoplay: callbacksRef.current.isPlaying ? 1 : 0,
          controls: 1,
          modestbranding: 1,
          rel: 0,
          playsinline: 1,
        },
        events: {
          onReady: (e) => {
            readyRef.current = true;
            e.target.setVolume(Math.round(callbacksRef.current.volume * 100));
            if (callbacksRef.current.isMuted) e.target.mute();
            else e.target.unMute();
            const avail = e.target.getAvailablePlaybackRates?.() ?? [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2];
            const targetRate = callbacksRef.current.playbackRate;
            const closest = avail.reduce(
              (best, r) => (Math.abs(r - targetRate) < Math.abs(best - targetRate) ? r : best),
              1
            );
            e.target.setPlaybackRate?.(closest);
            if (callbacksRef.current.isPlaying) e.target.playVideo();
          },
          onStateChange: (e) => {
            const st = window.YT?.PlayerState;
            if (!st) return;
            if (e.data === st.PLAYING) callbacksRef.current.setPlayingFromExternal(true);
            else if (e.data === st.PAUSED) callbacksRef.current.setPlayingFromExternal(false);
            else if (e.data === st.ENDED) callbacksRef.current.playNext({ autoEnded: true });
          },
        },
      });
    });

    return () => {
      cancelled = true;
    };
  }, [videoId]);

  useEffect(() => {
    if (!readyRef.current || !playerRef.current || !videoId) return;
    if (isPlaying) playerRef.current.playVideo();
    else playerRef.current.pauseVideo();
  }, [isPlaying, videoId]);

  useEffect(() => {
    if (!readyRef.current || !playerRef.current || !videoId) return;
    playerRef.current.setVolume(Math.round(volume * 100));
    if (isMuted) playerRef.current.mute();
    else playerRef.current.unMute();
  }, [volume, isMuted, videoId]);

  useEffect(() => {
    if (!readyRef.current || !playerRef.current || !videoId) return;
    try {
      const avail = playerRef.current.getAvailablePlaybackRates?.() ?? [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2];
      const closest = avail.reduce(
        (best, r) => (Math.abs(r - playbackRate) < Math.abs(best - playbackRate) ? r : best),
        1
      );
      playerRef.current.setPlaybackRate?.(closest);
    } catch {
      // ignore if embed player hasn't loaded stream yet
    }
  }, [playbackRate, videoId]);

  // Poll position & flush queued seeks while a YouTube Music song is active
  useEffect(() => {
    if (!videoId) return;
    const id = window.setInterval(() => {
      const p = playerRef.current;
      if (!p || !readyRef.current) return;
      if (pendingSeekRef.current !== null) {
        const target = pendingSeekRef.current;
        pendingSeekRef.current = null;
        try {
          p.seekTo(target, true);
        } catch {
          // ignore
        }
      }
      try {
        const t = p.getCurrentTime();
        if (Number.isFinite(t) && t >= 0) {
          syncExternalPlaybackTime(t);
        }
      } catch {
        // ignore
      }
    }, 500);
    return () => window.clearInterval(id);
  }, [videoId, pendingSeekRef, syncExternalPlaybackTime]);

  if (!videoId) return null;

  const isDockedOnStage = Boolean(nowPlayingOpen && stageRect);

  return (
    <div
      style={
        isDockedOnStage && stageRect
          ? {
              left: `${stageRect.left}px`,
              top: `${stageRect.top}px`,
              width: `${stageRect.width}px`,
              height: `${stageRect.height}px`,
            }
          : undefined
      }
      className={
        isDockedOnStage
          ? 'fixed z-[60] rounded-2xl overflow-hidden bg-black shadow-2xl border border-[var(--border-strong)]'
          : 'fixed bottom-36 lg:bottom-24 right-4 z-40 w-56 sm:w-64 aspect-video rounded-xl overflow-hidden bg-black shadow-2xl border border-[var(--border-strong)]'
      }
      aria-label="Official YouTube Music Video Embed"
    >
      <div className="relative w-full h-full">
        <div ref={containerRef} className="w-full h-full [&>iframe]:w-full [&>iframe]:h-full" />
        {!isDockedOnStage && (
          <button
            type="button"
            onClick={() => setNowPlayingOpen(true)}
            aria-label="Expand YouTube video player"
            className="absolute top-1.5 right-1.5 px-2 py-1 rounded-md bg-black/75 backdrop-blur-sm border border-white/15 text-[10px] font-medium text-white flex items-center gap-1 hover:bg-black/90 transition-colors"
          >
            <Maximize2 className="w-3 h-3" />
            Expand
          </button>
        )}
      </div>
    </div>
  );
}

