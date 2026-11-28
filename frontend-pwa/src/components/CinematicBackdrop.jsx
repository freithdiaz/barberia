import { useEffect, useState } from "react";
import { CINEMATIC_FRAMES } from "../lib/media";

/**
 * Fondo cinematografico tipo reel/video usando transiciones crossfade + zoom Ken Burns
 * sobre frames HD de barberia. Liviano para movil y sin bloqueos de autoplay.
 */
export default function CinematicBackdrop({
  frames = CINEMATIC_FRAMES,
  intervalMs = 6500,
  overlayClassName = "bg-gradient-to-b from-zinc-950/75 via-zinc-950/65 to-zinc-950",
  showIndicators = false,
  className = "",
}) {
  const [activeIdx, setActiveIdx] = useState(0);

  useEffect(() => {
    if (!frames || frames.length <= 1) return;
    const timer = setInterval(() => {
      setActiveIdx((prev) => (prev + 1) % frames.length);
    }, intervalMs);
    return () => clearInterval(timer);
  }, [frames, intervalMs]);

  return (
    <div className={`pointer-events-none absolute inset-0 overflow-hidden ${className}`}>
      {frames.map((frame, idx) => {
        const isActive = idx === activeIdx;
        return (
          <div
            key={frame.url}
            className={`absolute inset-0 transition-opacity duration-[1600ms] ease-in-out ${
              isActive ? "opacity-100" : "opacity-0"
            }`}
          >
            <img
              src={frame.url}
              alt={frame.caption || "Ambiente de barbería"}
              loading={idx === 0 ? "eager" : "lazy"}
              className={`h-full w-full object-cover ${isActive ? "animate-kenburns" : "scale-105"}`}
            />
          </div>
        );
      })}

      {/* Overlay oscuro + brillo ambar sutil */}
      <div className={`absolute inset-0 ${overlayClassName}`} />
      <div className="absolute -top-24 left-1/2 h-72 w-72 -translate-x-1/2 rounded-full bg-amber-500/15 blur-3xl" />

      {showIndicators && frames.length > 1 && (
        <div className="absolute bottom-6 left-6 z-10 flex items-center gap-2">
          {frames.map((f, idx) => (
            <span
              key={f.url}
              className={`h-1 rounded-full transition-all duration-500 ${
                idx === activeIdx ? "w-8 bg-amber-400" : "w-2 bg-white/30"
              }`}
            />
          ))}
        </div>
      )}
    </div>
  );
}
