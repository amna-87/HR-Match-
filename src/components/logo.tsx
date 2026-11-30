import Link from "next/link";
import { cn } from "@/lib/utils";

/** The official Vouch mark: two arches ("2 roots"), traced from the owner's logo file. Outer arch uses the ink colour, inner arch the brand violet. */
export const LOGO_OUTER =
  "M30.6 8.66 C24.31 9.33 17.92 13.15 12.98 19.09 C7.48 25.72 4 38.62 4.67 49.51 C4.79 51.98 5.35 55.79 5.46 55.9 C5.46 56.02 17.58 53.55 17.69 53.55 C17.69 53.55 17.58 52.76 17.58 51.75 C17.13 45.69 18.25 37.61 20.16 31.55 C23.08 23.02 27.45 17.97 33.18 16.51 C34.53 16.18 37.89 16.18 39.35 16.4 C41.71 16.96 44.74 18.2 47.21 19.66 C52.93 23.25 57.87 29.87 59.66 36.15 C60 37.61 60 37.61 59.89 36.71 C59.55 31.21 57.64 25.49 54.84 21.23 C53.6 19.32 52.48 18.08 49.56 15.5 C44.29 10.57 36.99 7.98 30.6 8.66 Z";
export const LOGO_INNER =
  "M34.41 23.13 C29.03 24.14 23.75 28.18 21.06 33.46 C19.94 35.82 19.15 38.73 18.93 41.43 L18.81 42.1 L19.04 41.31 C19.82 38.4 21.62 35.48 24.09 32.9 C25.88 30.99 26.78 30.32 28.8 29.42 C35.42 26.39 40.47 27.4 43.62 32.11 C46.2 35.93 47.43 41.65 47.32 49.62 L47.21 52.99 L51.25 53.77 C53.38 54.22 55.29 54.56 55.29 54.44 C55.74 54.11 55.96 47.71 55.74 45.13 C55.17 38.73 52.71 32.56 49.45 29.08 C46.53 25.94 43.62 24.14 40.14 23.25 C38.68 22.91 35.98 22.8 34.41 23.13 Z";

export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" aria-hidden className={cn("h-8 w-8 shrink-0", className)}>
      <path d={LOGO_OUTER} fill="var(--logo-ink)" />
      <path d={LOGO_INNER} fill="var(--logo-accent)" />
    </svg>
  );
}

export function Logo({ name }: { name: string }) {
  return (
    <Link href="/" className="flex items-center gap-1.5 text-lg font-semibold tracking-tight">
      <LogoMark />
      {name}
    </Link>
  );
}

/**
 * Decorative backdrop for heroes: the Vouch mark drawn as thin outlines at a few
 * sizes, nested like ripples, fading out at the edges. Purely visual.
 */
export function LogoBackdrop({ className }: { className?: string }) {
  const rings = [
    { s: 1, o: 0.45 },
    { s: 1.45, o: 0.3 },
    { s: 1.95, o: 0.18 },
  ];
  return (
    <svg
      viewBox="-40 -40 144 120"
      aria-hidden
      preserveAspectRatio="xMidYMid meet"
      className={cn("pointer-events-none", className)}
    >
      {rings.map(({ s, o }) => (
        <g key={s} transform={`translate(32 60) scale(${s}) translate(-32 -60)`} opacity={o}>
          <path
            d={LOGO_OUTER}
            fill="none"
            stroke="var(--primary)"
            strokeWidth="0.6"
            vectorEffect="non-scaling-stroke"
          />
          <path
            d={LOGO_INNER}
            fill="none"
            stroke="var(--primary)"
            strokeWidth="0.6"
            vectorEffect="non-scaling-stroke"
          />
        </g>
      ))}
    </svg>
  );
}
