// 箱の全パラメータ。単位は mm。URL・画面・形状計算はすべてこの型だけを共有する。

export const PATTERN_KINDS = ["none", "square", "circle", "hexagon", "yagasuri"] as const;
/** 並びは URL の値と画面の順。古い URL を読めるよう、足すときは末尾に足す。 */
export const HANDLE_SHAPES = ["roundedRect", "oval", "half", "arch", "trapezoid", "hexagon"] as const;
/** 取手穴を開けられる面。left / right は x = ∓width/2、front (手前) / back (奥) は y = ∓depth/2。 */
export const HANDLE_FACES = ["left", "right", "front", "back"] as const;
export const WALLS = [2, 3, 4] as const;
export const MATERIALS = ["PLA", "PETG", "TPU"] as const;

export type PatternKind = (typeof PATTERN_KINDS)[number];
export type HandleShape = (typeof HANDLE_SHAPES)[number];
export type HandleFace = (typeof HANDLE_FACES)[number];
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
  /** 補助ノズルも使う (サポート材を別の材料で刷るときなど)。刷れる大きさが変わる。 */
  auxNozzle: boolean;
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
    /** 穴を開ける面。HANDLE_FACES の順で、重複なし。どの面も同じ形と大きさ。 */
    faces: HandleFace[];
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
  auxNozzle: false,
  wall: 2,
  radius: 8,
  bottomRadius: 0,
  dividersX: { mode: "even", count: 0 },
  dividersY: { mode: "even", count: 0 },
  dividerHeight: null,
  handle: { enabled: false, shape: "roundedRect", faces: ["left", "right"], width: 80, height: 25, top: 15 },
  pattern: { kind: "none", size: 10, gap: 3, bottom: false },
  stackable: false,
  color: "#F2F2F0",
  material: "PLA",
};

/** 幅・奥行き・高さの上限は BUILD_VOLUMES にある。 */
export const LIMITS = {
  width: { min: 30 },
  depth: { min: 30 },
  height: { min: 20 },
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

/**
 * X2D で刷れる大きさ。short / long は底面の短辺と長辺 (箱はプレート上で 90° 回せる)。
 * standardPlate は BambuStudio の標準設定のまま置ける底面 (実測、docs/design.md)。
 */
export interface BuildVolume {
  short: number;
  long: number;
  height: number;
  standardPlate: { short: number; long: number };
}

/** aux の short は公式値 235.5 mm を 1 mm 刻みに切り捨てた値。補助ノズルはプレート左端の 20.5 mm に届かない。 */
export const BUILD_VOLUMES = {
  main: { short: 256, long: 256, height: 260, standardPlate: { short: 255, long: 255 } },
  aux: { short: 235, long: 256, height: 256, standardPlate: { short: 228, long: 249 } },
} as const satisfies Record<string, BuildVolume>;

export const buildVolume = (auxNozzle: boolean): BuildVolume => BUILD_VOLUMES[auxNozzle ? "aux" : "main"];

/** もう一方の辺が other のとき、この辺に入れられる上限。 */
export const maxSide = (v: BuildVolume, other: number) => (other > v.short ? v.short : v.long);

/** g/cm³。TPU は Bambu TPU 95A の値。85A は 1.18、AMS 用は 1.26 で、種類により数 % 変わる。 */
export const DENSITY: Record<Material, number> = { PLA: 1.26, PETG: 1.28, TPU: 1.22 };
