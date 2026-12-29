// 形状の検査に使う代表的な箱。テストと scripts/check-bambu.ts が同じものを使う。
import { type BoxParams, BUILD_VOLUMES, DEFAULT_PARAMS, type HandleFace, HANDLE_SHAPES, WALLS } from "./params";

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
const { main, aux } = BUILD_VOLUMES;
const FACE_PAIRS: Record<string, HandleFace[]> = { leftRight: ["left", "right"], frontBack: ["front", "back"] };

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
    Object.entries(FACE_PAIRS).map(([pair, faces]) => ({ name: `handle-${shape}-${pair}`, params: box({ handle: { enabled: true, shape, faces } }) })),
  ),
  ...(["left", "right", "front", "back"] as const).map((face) => ({ name: `handle-only-${face}`, params: box({ handle: { enabled: true, faces: [face] } }) })),
  { name: "handle-all-faces", params: box({ handle: { enabled: true, faces: ["left", "right", "front", "back"] } }) },
  // 柄は、取手穴のある面とない面で別に並ぶ。
  ...KINDS.map((kind) => ({ name: `handle-one-side-pattern-${kind}`, params: box({ pattern: { kind }, handle: { enabled: true, faces: ["left", "back"] }, dividersX: even(1) }) })),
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
  { name: "max", params: box({ width: main.long, depth: main.long, height: main.height }) },
  { name: "max-smallest-circles", params: box({ width: main.long, depth: main.long, height: main.height, pattern: { kind: "circle", size: 5, gap: 2, bottom: true } }) },
  { name: "max-aux", params: box({ auxNozzle: true, width: aux.short, depth: aux.long, height: aux.height }) },
  { name: "max-aux-rotated", params: box({ auxNozzle: true, width: aux.long, depth: aux.short, height: aux.height }) },
  {
    name: "everything",
    params: box({
      stackable: true,
      wall: 3,
      radius: 12,
      dividersX: even(2),
      dividersY: { mode: "custom", positions: [25.5] },
      dividerHeight: 40,
      handle: { enabled: true, shape: "oval", faces: ["front", "back"], width: 60, height: 20, top: 12 },
      pattern: { kind: "hexagon", size: 8, gap: 3, bottom: true },
    }),
  },
  // 底の角 R。既定の箱は 150 × 100 × 80、壁 2、角 R 8。
  { name: "bottom-r-over-corner-r", params: box({ radius: 4, bottomRadius: 12 }) },
  { name: "bottom-r-square-corner", params: box({ radius: 0, bottomRadius: 10 }) },
  { name: "bottom-r-within-wall", params: box({ wall: 4, bottomRadius: 3 }) },
  { name: "bottom-r-max", params: box({ bottomRadius: 20 }) },
  // 高さの半分まで。内側の円弧の段のひとつ (cos 60° で寄せ (10 + 2) / 2) がちょうど角 R 6 に重なる。
  { name: "bottom-r-half-height", params: box({ width: 60, depth: 60, height: 20, radius: 6, bottomRadius: 10 }) },
  // 短辺の 1/3 まで。角 R も上限で、上から見ると円になる。
  { name: "bottom-r-third-round", params: box({ width: 30, depth: 30, height: 40, radius: 15, bottomRadius: 10 }) },
  // 縦の板の 1 枚目 (外面から 12〜14 mm) は、底の丸い部分に立つ。
  { name: "bottom-r-dividers", params: box({ bottomRadius: 15, dividersX: { mode: "custom", positions: [10, 70] }, dividersY: even(1), dividerHeight: 40 }) },
  // 取手穴の下端 80 - 43 - 25 = 12 は底の角 R の上端と同じ高さ。
  {
    name: "bottom-r-everything",
    params: box({
      wall: 3,
      radius: 12,
      bottomRadius: 12,
      dividersX: even(2),
      handle: { enabled: true, faces: ["front", "back"], width: 60, top: 43 },
      pattern: { kind: "hexagon", size: 8, gap: 3, bottom: true },
    }),
  },
  { name: "bottom-r-stackable", params: box({ stackable: true, bottomRadius: 10 }) },
];
