import { Heart } from 'lucide-react';

export interface FloatingHeart {
  id: string;
  xPercent: number;
  driftX: number;
  rot: number;
  color: string;
  size: number;
}

interface FloatingLikesOverlayProps {
  hearts: FloatingHeart[];
  totalLikes: number;
}

export function FloatingLikesOverlay({
  hearts,
  totalLikes,
}: FloatingLikesOverlayProps) {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden z-10">
      {/* Live Likes Counter Badge (top-left of stage) */}
      <div className="absolute top-4 left-4 flex items-center gap-2.5 rounded-xl border border-white/10 bg-[#0b101b]/90 px-3.5 py-2 shadow-lg">
        <Heart className="h-4 w-4 text-[#fe2c55] fill-[#fe2c55]" />
        <span className="text-xs text-slate-400">الإعجابات</span>
        <span className="font-mono-num text-sm font-bold text-white">
          {totalLikes.toLocaleString()}
        </span>
      </div>

      {/* Rising CSS Animated Hearts */}
      <div className="absolute bottom-24 left-6 h-80 w-32">
        {hearts.map((heart) => (
          <div
            key={heart.id}
            className="animate-float-heart absolute bottom-0"
            style={
              {
                left: `${heart.xPercent}%`,
                '--drift-x': `${heart.driftX}px`,
                '--rot': `${heart.rot}deg`,
              } as React.CSSProperties
            }
          >
            <Heart
              style={{
                width: `${heart.size}px`,
                height: `${heart.size}px`,
                color: heart.color,
                fill: heart.color,
              }}
            />
          </div>
        ))}
      </div>
    </div>
  );
}
