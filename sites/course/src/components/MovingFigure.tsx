import { useState } from 'react';
import { Pause, Play } from 'lucide-react';

/**
 * A drawn exercise figure. The still (.png) shows start and finish side by side and is also
 * what the Word book prints; the loop (.webp) shows the movement. It starts moving on its own
 * unless the reader's device asks for reduced motion — either way the button switches it.
 */
export default function MovingFigure({ still, loop, alt }: { still: string; loop: string; alt: string }) {
  const [moving, setMoving] = useState(
    () => !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  const Icon = moving ? Pause : Play;

  return (
    <div className="relative">
      <img
        src={moving ? loop : still}
        alt={alt}
        className="w-full h-auto object-contain"
        loading="lazy"
      />
      <button
        type="button"
        onClick={() => setMoving(!moving)}
        className="absolute top-2 right-2 flex items-center gap-1.5 px-3 py-2 rounded-sm bg-[#4A5D4E] hover:bg-[#3A4A3E] text-white text-xs font-semibold transition-colors"
      >
        <Icon className="w-3 h-3" aria-hidden="true" />
        {moving ? 'Pause' : 'Play'}
      </button>
    </div>
  );
}
