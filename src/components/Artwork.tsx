import { useState } from 'react';
import { Disc3 } from 'lucide-react';
import type { Track } from '../types/media';

interface ArtworkProps {
  track: Track;
  className?: string;
  rounded?: string;
  alt?: string;
}

/**
 * Resilient album artwork component:
 * Uses generated high-fidelity photography where available, with bespoke
 * geometric SVG compositions for secondary tracks and graceful fallback.
 */
export function Artwork({ track, className = 'w-12 h-12', rounded = 'rounded-lg', alt }: ArtworkProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const [imgLoaded, setImgLoaded] = useState(false);

  const showImg = Boolean(track.coverUrl && !imgFailed);

  return (
    <div
      className={`relative overflow-hidden shrink-0 flex items-center justify-center ${rounded} ${className}`}
      style={{
        background: `linear-gradient(145deg, ${track.secondaryHex} 0%, ${track.accentHex}55 100%)`,
      }}
      role={showImg ? undefined : 'img'}
      aria-label={showImg ? undefined : (alt ?? `${track.title} cover artwork`)}
    >
      <svg viewBox="0 0 120 120" className="absolute inset-0 w-full h-full opacity-80" aria-hidden="true">
        {track.artPattern === 'rings' && (
          <>
            <circle cx="60" cy="60" r="46" fill="none" stroke={track.accentHex} strokeWidth="1.5" opacity="0.5" />
            <circle cx="60" cy="60" r="32" fill="none" stroke="#ffffff" strokeWidth="1" opacity="0.35" />
            <circle cx="60" cy="60" r="16" fill={track.accentHex} opacity="0.55" />
          </>
        )}
        {track.artPattern === 'horizon' && (
          <>
            <rect x="0" y="68" width="120" height="52" fill={track.secondaryHex} opacity="0.9" />
            <circle cx="60" cy="66" r="24" fill={track.accentHex} opacity="0.7" />
            <line x1="10" y1="68" x2="110" y2="68" stroke="#ffffff" strokeWidth="1" opacity="0.35" />
          </>
        )}
        {track.artPattern === 'prism' && (
          <>
            <polygon points="60,18 102,94 18,94" fill="none" stroke="#ffffff" strokeWidth="1.4" opacity="0.45" />
            <polygon points="60,34 88,88 32,88" fill={track.accentHex} opacity="0.55" />
          </>
        )}
        {track.artPattern === 'waves' && (
          <>
            <path d="M0,55 Q30,35 60,55 T120,55" fill="none" stroke="#ffffff" strokeWidth="1.5" opacity="0.45" />
            <path d="M0,72 Q30,52 60,72 T120,72" fill="none" stroke={track.accentHex} strokeWidth="2.5" opacity="0.8" />
            <path d="M0,89 Q30,69 60,89 T120,89" fill="none" stroke="#ffffff" strokeWidth="1" opacity="0.3" />
          </>
        )}
        {track.artPattern === 'grid' && (
          <>
            {[24, 48, 72, 96].map((pos) => (
              <line key={`v-${pos}`} x1={pos} y1="16" x2={pos} y2="104" stroke="#ffffff" strokeWidth="0.75" opacity="0.22" />
            ))}
            {[24, 48, 72, 96].map((pos) => (
              <line key={`h-${pos}`} x1="16" y1={pos} x2="104" y2={pos} stroke="#ffffff" strokeWidth="0.75" opacity="0.22" />
            ))}
            <rect x="38" y="38" width="44" height="44" fill={track.accentHex} opacity="0.55" />
          </>
        )}
        {track.artPattern === 'monolith' && (
          <>
            <rect x="40" y="20" width="40" height="80" fill={track.accentHex} opacity="0.45" />
            <rect x="52" y="28" width="16" height="64" fill="#ffffff" opacity="0.18" />
          </>
        )}
      </svg>
      <Disc3 className="w-1/3 h-1/3 text-white/50 relative z-0" strokeWidth={1.5} aria-hidden="true" />
      {showImg && (
        <img
          src={track.coverUrl}
          alt={alt ?? `${track.title} album art`}
          referrerPolicy="no-referrer"
          loading="lazy"
          onLoad={() => setImgLoaded(true)}
          onError={() => setImgFailed(true)}
          className={`absolute inset-0 w-full h-full object-cover z-10 transition-opacity duration-200 ${
            imgLoaded ? 'opacity-100' : 'opacity-0'
          } ${track.id === 'tr-amber-horizon' ? 'scale-[1.08]' : ''}`}
        />
      )}
    </div>
  );
}
