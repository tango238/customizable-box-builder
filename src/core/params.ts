// 箱の全パラメータ。単位は mm。URL・画面・形状計算はすべてこの型だけを共有する。

export const PATTERN_KINDS = ["none", "square", "circle", "hexagon", "yagasuri"] as const;
/** 並びは URL の値と画面の順。古い URL を読めるよう、足すときは末尾に足す。 */
export const HANDLE_SHAPES = ["roundedRect", "oval", "half", "arch", "trapezoid", "hexagon"] as const;
/** leftRight = 左右の面 (x = ±width/2)、frontBack = 前後の面 (y = ±depth/2)。 */
export const HANDLE_FACES = ["leftRight", "frontBack"] as const;
export const WALLS = [2, 3, 4] as const;
export const MATERIALS = ["PLA", "PETG", "TPU"] as const;

export type PatternKind = (typeof PATTERN_KINDS)[number];
export type HandleShape = (typeof HANDLE_SHAPES)[number];
export type HandleFaces = (typeof HANDLE_FACES)[number];
export type Material = (typeof MATERIALS)[number];

/**
 * 仕切り板の並び。even は等間隔で、箱の寸法を変えると追従する。
 * custom の positions は「内壁 (左 / 手前) から板の手前側の面まで」の距離。1 枚目の値が最初の区画の内寸になる。
 */
export type DividerLayout =
  | { mode: "even"; count: number }
  | { mode: "custom"; positions: number[] };

/** 数値は入力途中や壊れた URL で NaN や範囲外になり得る。成り立つかどうかは validate だけが判定する。 */
export interface BoxParams {
  width: number;
  depth: number;
  height: number;
  wall: number;
  radius: number;
  /** 底と側面の境目の丸み。スタック可のときは使わない。 */
  bottomRadius: number;
  /** 前後方向に通し、左右に区切る板 (縦方向)。 */
  dividersX: DividerLayout;
  /** 左右方向に通し、前後に区切る板 (横方向)。 */
  dividersY: DividerLayout;
  /** 底の上面からの高さ。null は箱の上端まで (スタック可なら自動で下げた位置まで)。 */
  dividerHeight: number | null;
  handle: {
    enabled: boolean;
    shape: HandleShape;
    faces: HandleFaces;
    width: number;
    height: number;
    /** 箱の上端から穴の上端まで。 */
    top: number;
  };
  pattern: {
    kind: PatternKind;
    size: number;
    gap: number;
    /** 底にも穴を開ける。kind が none なら丸穴。 */
    bottom: boolean;
  };
  stackable: boolean;
  /** #RRGGBB */
  color: string;
  material: Material;
}

export const DEFAULT_PARAMS: BoxParams = {
  width: 150,
  depth: 100,
  height: 80,
  wall: 2,
  radius: 8,
  bottomRadius: 0,
  dividersX: { mode: "even", count: 0 },
  dividersY: { mode: "even", count: 0 },
  dividerHeight: null,
  handle: { enabled: false, shape: "roundedRect", faces: "leftRight", width: 80, height: 25, top: 15 },
  pattern: { kind: "none", size: 10, gap: 3, bottom: false },
  stackable: false,
  color: "#F2F2F0",
  material: "PLA",
};

export const LIMITS = {
  width: { min: 30, max: 256 },
  depth: { min: 30, max: 256 },
  height: { min: 20, max: 260 },
  bottomRadius: { min: 0, max: 20 },
  dividerCount: { min: 0, max: 10 },
  compartment: { min: 10 },
  dividerHeight: { min: 5 },
  handleWidth: { min: 20, max: 150 },
  handleHeight: { min: 10, max: 60 },
  handleTop: { min: 10 },
  patternSize: { min: 5, max: 30 },
  patternGap: { min: 2, max: 10 },
} as const;

/** 角 R は短辺の半分が端数になり得るので 0.5 mm 刻み。底の角 R もそろえる。外形と取手・柄は 1 mm、仕切りは 0.1 mm。 */
export const RADIUS_STEP = 0.5;
export const DIVIDER_STEP = 0.1;

/** スタック時の足と、下の箱の開口部との片側の隙間。はめ合いを変えるときはここだけを直す。 */
export const STACK_CLEARANCE = 0.3;

/** この高さを超えると X2D で使えるノズルが限られる。 */
export const NOZZLE_HEIGHT_LIMIT = 256;

/**
 * BambuStudio の X2D 標準設定のままスライスできる底面の上限 (短辺、長辺)。BambuStudio 2.9.2 の CLI で測った値。
 * 片方のノズルが左端の 20.5 mm に届かないことと、スカートの幅で決まる。
 */
export const STANDARD_PLATE = { short: 228, long: 249 } as const;

/** g/cm³。TPU は Bambu TPU 95A の値。85A は 1.18、AMS 用は 1.26 で、種類により数 % 変わる。 */
export const DENSITY: Record<Material, number> = { PLA: 1.26, PETG: 1.28, TPU: 1.22 };
