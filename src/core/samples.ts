// 形状の検査に使う代表的な箱。テストと scripts/check-bambu.ts が同じものを使う。
import { type BoxParams, DEFAULT_PARAMS, HANDLE_FACES, HANDLE_SHAPES, WALLS } from "./params";

export interface Sample {
  name: string;
  params: BoxParams;
}

type Patch = Partial<Omit<BoxParams, "handle" | "pattern">> & {
  handle?: Partial<BoxParams["handle"]>;
  pattern?: Partial<BoxParams["pattern"]>;
};

export function box(patch: Patch = {}): BoxParams {
  return {
    ...DEFAULT_PARAMS,
    ...patch,
    handle: { ...DEFAULT_PARAMS.handle, ...patch.handle },
    pattern: { ...DEFAULT_PARAMS.pattern, ...patch.pattern },
  };
}

const KINDS = ["square", "circle", "hexagon", "yagasuri"] as const;
const even = (count: number) => ({ mode: "even", count }) as const;

export const SAMPLES: Sample[] = [
  { name: "plain", params: box() },
  ...KINDS.map((kind) => ({ name: `pattern-${kind}`, params: box({ pattern: { kind } }) })),
  ...KINDS.map((kind) => ({ name: `pattern-${kind}-bottom`, params: box({ pattern: { kind, bottom: true } }) })),
  { name: "bottom-only", params: box({ pattern: { bottom: true } }) },
  ...(["PETG", "TPU"] as const).map((material) => ({
    name: `material-${material}`,
    params: box({ material, pattern: { kind: "hexagon" }, handle: { enabled: true }, stackable: true }),
  })),
  { name: "dividers-even", params: box({ dividersX: even(3), dividersY: even(2) }) },
  { name: "dividers-custom", params: box({ dividersX: { mode: "custom", positions: [10, 40.5, 100.2] }, dividersY: { mode: "custom", positions: [30] } }) },
  { name: "dividers-10x10-large", params: box({ width: 256, depth: 256, height: 100, dividersX: even(10), dividersY: even(10) }) },
  { name: "dividers-lowered", params: box({ dividersX: even(2), dividersY: even(1), dividerHeight: 30 }) },
  ...HANDLE_SHAPES.flatMap((shape) =>
    HANDLE_FACES.map((faces) => ({ name: `handle-${shape}-${faces}`, params: box({ handle: { enabled: true, shape, faces } }) })),
  ),
  { name: "handle-divider-crossing", params: box({ handle: { enabled: true }, dividersY: even(1) }) },
  // 板 (y = -36〜-34) が、穴の端の斜めの辺や弧の後ろを通る。
  ...(["arch", "trapezoid", "hexagon"] as const).map((shape) => ({
    name: `handle-divider-${shape}`,
    params: box({ handle: { enabled: true, shape }, dividersY: { mode: "custom", positions: [12] } }),
  })),
  // 取手穴は y = -30〜30。内壁は y = -48。板の面が穴の縁 y = ±30 にちょうど重なる 2 通り (穴の内側に板 / 外側に板)。
  { name: "handle-divider-flush-inside", params: box({ handle: { enabled: true, width: 60 }, dividersY: { mode: "custom", positions: [18, 76] } }) },
  { name: "handle-divider-flush-outside", params: box({ handle: { enabled: true, width: 60 }, dividersY: { mode: "custom", positions: [16, 78] } }) },
  ...WALLS.map((wall) => ({ name: `stack-wall${wall}`, params: box({ stackable: true, wall }) })),
  ...[0, 1, 2, 50].map((radius) => ({ name: `stack-r${radius}`, params: box({ stackable: true, radius }) })),
  { name: "min", params: box({ width: 30, depth: 30, height: 20, radius: 0 }) },
  { name: "min-stack-round", params: box({ width: 30, depth: 30, height: 20, radius: 15, stackable: true, wall: 4 }) },
  { name: "max", params: box({ width: 256, depth: 256, height: 260 }) },
  { name: "max-smallest-circles", params: box({ width: 256, depth: 256, height: 260, pattern: { kind: "circle", size: 5, gap: 2, bottom: true } }) },
  {
    name: "everything",
    params: box({
      stackable: true,
      wall: 3,
      radius: 12,
      dividersX: even(2),
      dividersY: { mode: "custom", positions: [25.5] },
      dividerHeight: 40,
      handle: { enabled: true, shape: "oval", faces: "frontBack", width: 60, height: 20, top: 12 },
      pattern: { kind: "hexagon", size: 8, gap: 3, bottom: true },
    }),
  },
];
