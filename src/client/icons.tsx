import type { ReactNode } from "react";
import type { HandleShape, PatternKind } from "../core/params";

const Svg = ({ children }: { children: ReactNode }) => (
  <svg className="icon" viewBox="0 0 18 18" width="18" height="18" aria-hidden="true" focusable="false">
    {children}
  </svg>
);

const hex = (cx: number, cy: number, r: number) =>
  Array.from({ length: 6 }, (_, i) => {
    const a = (Math.PI / 3) * i - Math.PI / 2;
    return `${(cx + r * Math.cos(a)).toFixed(2)},${(cy + r * Math.sin(a)).toFixed(2)}`;
  }).join(" ");

export const PATTERN_ICONS: Record<PatternKind, ReactNode> = {
  none: (
    <Svg>
      <rect x="2.5" y="2.5" width="13" height="13" rx="1.5" fill="none" stroke="currentColor" />
    </Svg>
  ),
  square: (
    <Svg>
      {[2, 10].flatMap((x) => [2, 10].map((y) => <rect key={`${x}-${y}`} x={x} y={y} width="6" height="6" fill="currentColor" />))}
    </Svg>
  ),
  circle: (
    <Svg>
      {[
        [4.5, 4.5],
        [13.5, 4.5],
        [9, 13],
      ].map(([x, y]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r="3.2" fill="currentColor" />
      ))}
    </Svg>
  ),
  hexagon: (
    <Svg>
      {[
        [4.8, 5],
        [13.2, 5],
        [9, 12.6],
      ].map(([x, y]) => (
        <polygon key={`${x}-${y}`} points={hex(x, y, 3.8)} fill="currentColor" />
      ))}
    </Svg>
  ),
  yagasuri: (
    <Svg>
      <path d="M2 2 8 6v6L2 8zM16 2l-6 4v6l6-4zM2 10l6 4v2.5L2 12.5zM16 10l-6 4v2.5l6-4z" fill="currentColor" />
    </Svg>
  ),
};

export const HANDLE_ICONS: Record<HandleShape, ReactNode> = {
  roundedRect: (
    <Svg>
      <rect x="2" y="5.5" width="14" height="7" rx="2" fill="currentColor" />
    </Svg>
  ),
  oval: (
    <Svg>
      <rect x="2" y="5.5" width="14" height="7" rx="3.5" fill="currentColor" />
    </Svg>
  ),
  half: (
    <Svg>
      <path d="M2 5.5h14a7 7 0 0 1-14 0z" fill="currentColor" />
    </Svg>
  ),
  arch: (
    <Svg>
      <path d="M2 12.5h14a7 7 0 0 0-14 0z" fill="currentColor" />
    </Svg>
  ),
  trapezoid: (
    <Svg>
      <path d="M5.5 5.5h7l3.5 7H2z" fill="currentColor" stroke="currentColor" strokeLinejoin="round" />
    </Svg>
  ),
  hexagon: (
    <Svg>
      <path d="M5 5.5h8L16 9l-3 3.5H5L2 9z" fill="currentColor" stroke="currentColor" strokeLinejoin="round" />
    </Svg>
  ),
};
