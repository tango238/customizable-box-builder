// 柄と取手穴の輪郭、柄の配置。2 次元の純関数。座標は面ごとの (u, v)。
import type { HandleLayout, Layout } from "./layout";
import type { BoxParams } from "./params";

export type Vec2 = [number, number];
export type Vec3 = [number, number, number];
export type Face = "left" | "right" | "front" | "back" | "floor";

/**
 * 面の座標軸。u は外から見た右、v は上 (底は奥向き)、n は外向き。u × v = n。
 * 側面の v は z と同じ。
 */
export const FACE_AXES: Record<Face, { u: Vec3; v: Vec3; n: Vec3 }> = {
  right: { u: [0, 1, 0], v: [0, 0, 1], n: [1, 0, 0] },
  left: { u: [0, -1, 0], v: [0, 0, 1], n: [-1, 0, 0] },
  front: { u: [1, 0, 0], v: [0, 0, 1], n: [0, -1, 0] },
  back: { u: [-1, 0, 0], v: [0, 0, 1], n: [0, 1, 0] },
  floor: { u: [1, 0, 0], v: [0, -1, 0], n: [0, 0, -1] },
};
export const SIDE_FACES = ["left", "right", "front", "back"] as const;

/** 円弧を折れ線にするときの弦の誤差の上限 (mm)。 */
export const CHORD_ERROR = 0.02;

/** 半径 r の 4 分円を、弦の誤差が CHORD_ERROR 以下になる最少の数に分ける。 */
export function segmentsPerQuarter(r: number): number {
  if (!(r > CHORD_ERROR)) return 1;
  return Math.ceil(Math.PI / 2 / (2 * Math.acos(1 - CHORD_ERROR / r)));
}

/**
 * 中心が原点の角丸長方形 (反時計回り)。4 分円の両端を必ず頂点にする。
 * n は 4 分円の分割数。寄せた輪郭どうしで角度をそろえるために外から渡せる。
 */
export function roundedRect(hw: number, hh: number, r: number, n = segmentsPerQuarter(r)): Vec2[] {
  const out: Vec2[] = [];
  const cx = hw - r;
  const cy = hh - r;
  const corners: [number, number][] = [
    [1, 1],
    [-1, 1],
    [-1, -1],
    [1, -1],
  ];
  corners.forEach(([sx, sy], q) => {
    const steps = r > 0 ? n : 0;
    for (let i = 0; i <= steps; i++) {
      const [c, s] = quarterUnit(q, i, steps);
      push(out, [sx * cx + r * c, sy * cy + r * s]);
    }
  });
  if (out.length > 1 && same(out[0], out[out.length - 1])) out.pop();
  return out;
}

/** q 番目の 4 分円の i / n の位置の単位ベクトル。両端は誤差のない値にする。 */
function quarterUnit(q: number, i: number, n: number): Vec2 {
  const axis: Vec2[] = [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
  ];
  if (i === 0 || n === 0) return axis[q];
  if (i === n) return axis[(q + 1) % 4];
  const a = (Math.PI / 2) * (q + i / n);
  return [Math.cos(a), Math.sin(a)];
}

function push(out: Vec2[], p: Vec2) {
  if (out.length === 0 || !same(out[out.length - 1], p)) out.push(p);
}

function same(a: Vec2, b: Vec2) {
  return a[0] === b[0] && a[1] === b[1];
}

const translate = (poly: Vec2[], du: number, dv: number): Vec2[] => poly.map(([u, v]) => [u + du, v + dv]);

/** 取手穴の輪郭。面の中央 u = 0 に置く。 */
export function handleOutline(h: HandleLayout): Vec2[] {
  const midV = (h.top + h.bottom) / 2;
  if (h.shape === "roundedRect") {
    return translate(roundedRect(h.width / 2, h.height / 2, Math.min(8, h.width / 4, h.height / 4)), 0, midV);
  }
  if (h.shape === "oval") {
    return translate(roundedRect(h.width / 2, h.height / 2, Math.min(h.width, h.height) / 2), 0, midV);
  }
  // 半円: 上辺が平らな半楕円。左上から下を回って右上へ。
  const a = h.width / 2;
  const b = h.height;
  const n = segmentsPerQuarter(Math.max(a, b));
  const out: Vec2[] = [];
  for (let q = 2; q <= 3; q++) {
    for (let i = 0; i < n; i++) {
      const [c, s] = quarterUnit(q, i, n);
      out.push([a * c, h.top + b * s]);
    }
  }
  out.push([a, h.top]);
  return out;
}

/** 上辺が水平で、印刷で少したわみ得る取手穴か。 */
export function handleHasFlatTop(h: Pick<HandleLayout, "shape" | "width" | "height">): boolean {
  return h.shape !== "oval" || h.width > h.height;
}

interface Motif {
  /** 1 組の穴。原点が中心。 */
  polys: Vec2[][];
  /** 格子の間隔と、奇数行の横ずれ。 */
  pu: number;
  pv: number;
  shift: number;
}

function motif(kind: Exclude<BoxParams["pattern"]["kind"], "none">, s: number, g: number): Motif {
  const p = s + g;
  switch (kind) {
    case "square":
      return { polys: [roundedRect(s / 2, s / 2, 0)], pu: p, pv: p, shift: 0 };
    case "circle": {
      return { polys: [roundedRect(s / 2, s / 2, s / 2)], pu: p, pv: (p * Math.sqrt(3)) / 2, shift: p / 2 };
    }
    case "hexagon": {
      // 頂点が上。平行な 2 辺の距離 s が横幅になる。
      const rho = s / Math.sqrt(3);
      const hex: Vec2[] = [
        [s / 2, -rho / 2],
        [s / 2, rho / 2],
        [0, rho],
        [-s / 2, rho / 2],
        [-s / 2, -rho / 2],
        [0, -rho],
      ];
      return { polys: [hex], pu: p, pv: (p * Math.sqrt(3)) / 2, shift: p / 2 };
    }
    case "yagasuri": {
      // 羽 = 左右の平行四辺形 (横 s、縦の辺 s、45°) と、間の幅 g の軸。
      // 同じ列の羽は斜辺どうしの距離が g になるよう縦に s + √2·g ごとに並べる。
      const col = 2 * s + 2 * g;
      const pv = s + Math.SQRT2 * g;
      const h = g / 2;
      const left: Vec2[] = [
        [-h - s, 0],
        [-h, -s],
        [-h, 0],
        [-h - s, s],
      ];
      const right: Vec2[] = left.map(([u, v]): Vec2 => [-u, v]).reverse();
      const down = [left, right];
      const up = down.map((poly) => poly.map(([u, v]): Vec2 => [u, -v]).reverse());
      // 2 枚 1 組: 下向きの羽と、上下を反転して半周期ずらした隣の羽。
      const polys = [
        ...down.map((poly) => translate(poly, -col / 2, pv / 4)),
        ...up.map((poly) => translate(poly, col / 2, -pv / 4)),
      ];
      return { polys, pu: 2 * col, pv, shift: 0 };
    }
  }
}

/** 柄を置ける範囲。u, v の外枠と、角を丸めた底の輪郭、m 以上離す凸多角形。 */
interface Region {
  minU: number;
  maxU: number;
  minV: number;
  maxV: number;
  /** 底だけ: 外枠の角の R。 */
  cornerR: number;
  keepOut: Vec2[][];
}

export interface FacePattern {
  /** 1 組の穴の形。centers の各点へ平行移動して使う。 */
  motif: Vec2[][];
  centers: Vec2[];
}

/** 柄を開ける面ごとの穴。柄も底の穴もなければ空。 */
export function placePattern(layout: Layout, pattern: BoxParams["pattern"]): Partial<Record<Face, FacePattern>> {
  const { kind, size, gap, bottom } = pattern;
  const m = Math.max(gap, layout.wall);
  const out: Partial<Record<Face, FacePattern>> = {};
  if (kind !== "none") {
    const mo = motif(kind, size, gap);
    for (const face of SIDE_FACES) out[face] = { motif: mo.polys, centers: placeMotif(sideRegion(layout, face, m), mo, m) };
  }
  if (bottom) {
    const mo = motif(kind === "none" ? "circle" : kind, size, gap);
    out.floor = { motif: mo.polys, centers: placeMotif(floorRegion(layout, m), mo, m) };
  }
  return out;
}

function sideRegion(L: Layout, face: (typeof SIDE_FACES)[number], m: number): Region {
  const { u } = FACE_AXES[face];
  const alongX = u[0] !== 0;
  const half = (alongX ? L.width : L.depth) / 2 - Math.max(L.radius, L.wall + m);
  // 面に当たる仕切り板 (面と直交する板) の接合部。上端より上には板がない。
  const at = alongX ? L.dividerXAt : L.dividerYAt;
  const sign = alongX ? u[0] : u[1];
  const keepOut: Vec2[][] = at.map((p) => {
    const [a, b] = sign > 0 ? [p, p + L.wall] : [-p - L.wall, -p];
    return rect(a, b, 0, L.dividerTop);
  });
  const h = L.handle;
  if (h && (h.faces === "leftRight") === !alongX) keepOut.push(handleOutline(h));
  return { minU: -half, maxU: half, minV: L.wallBase + m, maxV: L.height - m, cornerR: 0, keepOut };
}

function floorRegion(L: Layout, m: number): Region {
  const d = L.floorInset + m;
  const hw = L.width / 2 - d;
  const hd = L.depth / 2 - d;
  const keepOut: Vec2[][] = [
    ...L.dividerXAt.map((x) => rect(x, x + L.wall, -hd - 1, hd + 1)),
    // 底の v は -y。
    ...L.dividerYAt.map((y) => rect(-hw - 1, hw + 1, -y - L.wall, -y)),
  ];
  return { minU: -hw, maxU: hw, minV: -hd, maxV: hd, cornerR: Math.max(L.radius - d, 0), keepOut };
}

const rect = (u0: number, u1: number, v0: number, v1: number): Vec2[] => [
  [u0, v0],
  [u1, v0],
  [u1, v1],
  [u0, v1],
];

/** 格子の位相を 4 通り試し、穴が最も多いものを返す。同数なら中央に穴がある方を選ぶ。 */
function placeMotif(region: Region, mo: Motif, m: number): Vec2[] {
  if (!(region.maxU > region.minU && region.maxV > region.minV)) return [];
  const box = bounds(mo.polys.flat());
  const cu = (region.minU + region.maxU) / 2;
  const cv = (region.minV + region.maxV) / 2;
  let best: Vec2[] = [];
  for (const [pu, pv] of [
    [0, 0],
    [mo.pu / 2, 0],
    [0, mo.pv / 2],
    [mo.pu / 2, mo.pv / 2],
  ]) {
    const centers: Vec2[] = [];
    const j0 = Math.floor((region.minV - box.maxV - cv - pv) / mo.pv);
    const j1 = Math.ceil((region.maxV - box.minV - cv - pv) / mo.pv);
    for (let j = j0; j <= j1; j++) {
      const v = cv + pv + j * mo.pv;
      const du = cu + pu + (j % 2 !== 0 ? mo.shift : 0);
      const i0 = Math.floor((region.minU - box.maxU - du) / mo.pu);
      const i1 = Math.ceil((region.maxU - box.minU - du) / mo.pu);
      for (let i = i0; i <= i1; i++) {
        const c: Vec2 = [du + i * mo.pu, v];
        if (fits(region, mo.polys, box, c, m)) centers.push(c);
      }
    }
    if (centers.length > best.length) best = centers;
  }
  return best;
}

interface Box2 {
  minU: number;
  maxU: number;
  minV: number;
  maxV: number;
}

function bounds(points: Vec2[]): Box2 {
  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  for (const [u, v] of points) {
    minU = Math.min(minU, u);
    maxU = Math.max(maxU, u);
    minV = Math.min(minV, v);
    maxV = Math.max(maxV, v);
  }
  return { minU, maxU, minV, maxV };
}

const EPS = 1e-9;

function fits(region: Region, polys: Vec2[][], box: Box2, [cu, cv]: Vec2, m: number): boolean {
  if (
    box.minU + cu < region.minU - EPS ||
    box.maxU + cu > region.maxU + EPS ||
    box.minV + cv < region.minV - EPS ||
    box.maxV + cv > region.maxV + EPS
  ) {
    return false;
  }
  const placed = polys.map((poly) => translate(poly, cu, cv));
  if (region.cornerR > 0 && !placed.every((poly) => poly.every((p) => insideRounded(region, p)))) return false;
  for (const k of region.keepOut) {
    const kb = bounds(k);
    if (
      box.maxU + cu + m <= kb.minU ||
      box.minU + cu - m >= kb.maxU ||
      box.maxV + cv + m <= kb.minV ||
      box.minV + cv - m >= kb.maxV
    ) {
      continue;
    }
    if (placed.some((poly) => distance(poly, k) < m - EPS)) return false;
  }
  return true;
}

function insideRounded(r: Region, [u, v]: Vec2): boolean {
  const qu = Math.abs(u - (r.minU + r.maxU) / 2) - ((r.maxU - r.minU) / 2 - r.cornerR);
  const qv = Math.abs(v - (r.minV + r.maxV) / 2) - ((r.maxV - r.minV) / 2 - r.cornerR);
  return qu <= 0 || qv <= 0 || Math.hypot(qu, qv) <= r.cornerR + EPS;
}

/** 凸多角形どうしの距離。重なれば 0。 */
export function distance(a: Vec2[], b: Vec2[]): number {
  if (overlaps(a, b) && overlaps(b, a)) return 0;
  return Math.min(vertexEdge(a, b), vertexEdge(b, a));
}

/** a の辺の法線に、b と分ける軸がないか。 */
function overlaps(a: Vec2[], b: Vec2[]): boolean {
  for (let i = 0; i < a.length; i++) {
    const p = a[i];
    const q = a[(i + 1) % a.length];
    const nu = q[1] - p[1];
    const nv = p[0] - q[0];
    // 反時計回りなので (nu, nv) は外向き。b が全部その外側なら分かれている。
    let minB = Infinity;
    for (const r of b) minB = Math.min(minB, (r[0] - p[0]) * nu + (r[1] - p[1]) * nv);
    if (minB > 0) return false;
  }
  return true;
}

function vertexEdge(a: Vec2[], b: Vec2[]): number {
  let best = Infinity;
  for (const p of a) {
    for (let i = 0; i < b.length; i++) best = Math.min(best, pointSegment(p, b[i], b[(i + 1) % b.length]));
  }
  return best;
}

function pointSegment([px, py]: Vec2, [ax, ay]: Vec2, [bx, by]: Vec2): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const k = len2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
  return Math.hypot(px - ax - k * dx, py - ay - k * dy);
}
