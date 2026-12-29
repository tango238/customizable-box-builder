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

/** 取手穴の輪郭 (反時計回りの凸多角形)。面の中央 u = 0 に置き、どの形も幅 × 高さの枠いっぱいに広がる。 */
export function handleOutline(h: HandleLayout): Vec2[] {
  const a = h.width / 2;
  const H = h.height;
  const midV = (h.top + h.bottom) / 2;
  switch (h.shape) {
    case "roundedRect":
      return translate(roundedRect(a, H / 2, Math.min(8, h.width / 4, H / 4)), 0, midV);
    case "oval":
      return translate(roundedRect(a, H / 2, Math.min(h.width, H) / 2), 0, midV);
    case "half":
      // 上辺が平らな半楕円。左上から下を回って右上へ。
      return halfEllipse(a, H, h.top, -1);
    case "arch":
      // 下辺が平らな半楕円。右下から上を回って左下へ。
      return halfEllipse(a, H, h.bottom, 1);
    case "trapezoid": {
      // 下辺が幅いっぱい。上辺は左右それぞれ i だけ内側。斜辺は水平から 63° 以上。
      const r = handleCornerRadius(H);
      const k = handleInset(h) / H;
      const [lo, hi] = [h.bottom + r, h.top - r];
      const b = a - r;
      const t = b - k * (hi - lo);
      return inflate(
        [
          [-b, lo],
          [b, lo],
          [t, hi],
          [-t, hi],
        ],
        r,
      );
    }
    case "hexagon": {
      // 左右の頂点が高さの中央。上下の辺は水平で、左右それぞれ i だけ内側。斜辺は水平から 45° 以上。
      const r = handleCornerRadius(H);
      const k = handleInset(h) / (H / 2);
      const tip = a - r;
      const half = H / 2 - r;
      const t = tip - k * half;
      return inflate(
        [
          [-tip, midV],
          [-t, midV - half],
          [t, midV - half],
          [tip, midV],
          [t, midV + half],
          [-t, midV + half],
        ],
        r,
      );
    }
  }
}

/** 台形と六角形の、とがった形での左右それぞれの寄せ幅。 */
export const handleInset = (h: Pick<HandleLayout, "width" | "height">): number => Math.min(h.height / 2, h.width / 4);

/** 台形と六角形の角の丸めの半径。 */
export const handleCornerRadius = (height: number): number => Math.min(5, height / 5);

/** 横の半径 a、縦の半径 b の半楕円。弦の側が v = base。dir = 1 で上に、-1 で下に膨らむ。 */
function halfEllipse(a: number, b: number, base: number, dir: 1 | -1): Vec2[] {
  const n = segmentsPerQuarter(Math.max(a, b));
  const out: Vec2[] = [];
  for (const q of dir > 0 ? [0, 1] : [2, 3]) {
    for (let i = 0; i < n; i++) {
      const [c, s] = quarterUnit(q, i, n);
      out.push([a * c, base + b * s]);
    }
  }
  out.push([dir * -a, base]);
  return out;
}

/**
 * 反時計回りの凸多角形 q を r だけ外へ広げた輪郭 (q と半径 r の円のミンコフスキー和)。
 * 辺は q の辺を r だけ外へ平行移動したもの、角は q の頂点を中心とする半径 r の円弧になる。
 * 円弧は弦の誤差が CHORD_ERROR 以下になるよう分け、上下左右を向く点を必ず頂点にする。
 * そのため外形の幅と高さは、q の幅と高さにちょうど 2r を足したものになる。
 */
function inflate(q: Vec2[], r: number): Vec2[] {
  const Q = Math.PI / 2;
  const step = 2 * Math.acos(1 - CHORD_ERROR / r);
  // 辺 a→b の外向きの法線の角度。反時計回りなので進行方向の右側。
  const normal = (a: Vec2, b: Vec2) => Math.atan2(-(b[0] - a[0]), b[1] - a[1]);
  const unit = (angle: number): Vec2 => {
    const m = Math.round(angle / Q);
    if (Math.abs(angle - m * Q) < 1e-12) return quarterUnit(((m % 4) + 4) % 4, 0, 1);
    return [Math.cos(angle), Math.sin(angle)];
  };
  const out: Vec2[] = [];
  q.forEach((p, k) => {
    const a0 = normal(q[(k + q.length - 1) % q.length], p);
    let a1 = normal(p, q[(k + 1) % q.length]);
    if (a1 < a0) a1 += 2 * Math.PI;
    const stops = [a0];
    for (let m = Math.floor(a0 / Q) + 1; m * Q < a1 - 1e-12; m++) if (m * Q > a0 + 1e-12) stops.push(m * Q);
    stops.push(a1);
    const at = (angle: number): Vec2 => {
      const [c, s] = unit(angle);
      return [p[0] + r * c, p[1] + r * s];
    };
    for (let j = 0; j + 1 < stops.length; j++) {
      const n = Math.max(1, Math.ceil((stops[j + 1] - stops[j]) / step - 1e-9));
      for (let i = 0; i < n; i++) push(out, at(stops[j] + ((stops[j + 1] - stops[j]) * i) / n));
    }
    push(out, at(a1));
  });
  return out;
}

/** 上辺が水平で、印刷で少したわみ得る取手穴か。 */
export function handleHasFlatTop(h: Pick<HandleLayout, "shape" | "width" | "height">): boolean {
  switch (h.shape) {
    case "oval":
      return h.width > h.height;
    case "arch":
      return false;
    default:
      return true;
  }
}

/** 柄の格子。穴の形が 2 つあれば列ごとに交互に使う。 */
interface Lattice {
  /** 原点が中心の穴の形。1 つの形は凸多角形の組。 */
  motifs: Vec2[][][];
  pu: number;
  pv: number;
  /** 奇数行の横ずれ (千鳥)。 */
  rowShift: number;
  /** 奇数列の縦ずれ。 */
  colShift: number;
}

function lattice(kind: Exclude<BoxParams["pattern"]["kind"], "none">, s: number, g: number): Lattice {
  const p = s + g;
  switch (kind) {
    case "square":
      return { motifs: [[roundedRect(s / 2, s / 2, 0)]], pu: p, pv: p, rowShift: 0, colShift: 0 };
    case "circle":
      return { motifs: [[roundedRect(s / 2, s / 2, s / 2)]], pu: p, pv: (p * Math.sqrt(3)) / 2, rowShift: p / 2, colShift: 0 };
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
      return { motifs: [[hex]], pu: p, pv: (p * Math.sqrt(3)) / 2, rowShift: p / 2, colShift: 0 };
    }
    case "yagasuri": {
      // 羽 = 左右の平行四辺形 (横 s、縦の辺 s、45°) と、間の幅 g の軸。
      // 同じ列の羽は斜辺どうしの距離が g になるよう縦に s + √2·g ごとに並べる。
      // 隣の列は上下を反転し、半周期ずらす。
      const h = g / 2;
      const left: Vec2[] = [
        [-h - s, 0],
        [-h, -s],
        [-h, 0],
        [-h - s, s],
      ];
      const down = [left, left.map(([u, v]): Vec2 => [-u, v]).reverse()];
      const up = down.map((poly) => poly.map(([u, v]): Vec2 => [u, -v]).reverse());
      const pv = s + Math.SQRT2 * g;
      return { motifs: [down, up], pu: 2 * s + 2 * g, pv, rowShift: 0, colShift: pv / 2 };
    }
  }
}

/** 柄を置ける範囲。u, v の外枠、底なら角を丸めた輪郭、m 以上離す凸多角形。 */
interface Region {
  minU: number;
  maxU: number;
  minV: number;
  maxV: number;
  /** 底だけ: 中心が原点の角丸長方形の輪郭。 */
  outline: { hw: number; hh: number; r: number } | null;
  keepOut: Vec2[][];
}

export interface Hole {
  /** 穴の中心。 */
  at: Vec2;
  /** FacePattern.motifs の番号。 */
  motif: number;
}

export interface FacePattern {
  /** 穴の形。原点が中心で、どれも左右対称。矢絣は [下向きの羽, 上向きの羽]。 */
  motifs: Vec2[][][];
  holes: Hole[];
}

/** 面の (u, v) での穴の多角形。 */
export const holePolygons = (p: FacePattern): Vec2[][] =>
  p.holes.flatMap(({ at: [cu, cv], motif }) => p.motifs[motif].map((poly) => translate(poly, cu, cv)));

/** 柄を開ける面ごとの穴。柄も底の穴もなければ空。 */
export function placePattern(layout: Layout, pattern: BoxParams["pattern"]): Partial<Record<Face, FacePattern>> {
  const { kind, size, gap, bottom } = pattern;
  const m = Math.max(gap, layout.wall);
  const out: Partial<Record<Face, FacePattern>> = {};
  if (kind !== "none") {
    const lat = lattice(kind, size, gap);
    for (const [face, opposite] of [
      ["right", "left"],
      ["front", "back"],
    ] as const) {
      const faces = layout.handle?.faces ?? [];
      const place = (withHandle: boolean) => placeBest(sideLayouts(layout, face, m, withHandle), lat, m);
      const holes = place(faces.includes(face));
      // 取手穴が片方の面にしかなければ、向かいの面は別に並べる。
      const across = faces.includes(opposite) === faces.includes(face) ? holes : place(faces.includes(opposite));
      out[face] = { motifs: lat.motifs, holes };
      // 向かいの面の範囲は、この面の範囲を u について反転したもの。どの形も左右対称なので中心だけ反転すれば鏡像になる。
      out[opposite] = { motifs: lat.motifs, holes: across.map(({ at: [u, v], motif }) => ({ at: [-u, v], motif })) };
    }
  }
  if (bottom) {
    const lat = lattice(kind === "none" ? "circle" : kind, size, gap);
    out.floor = { motifs: lat.motifs, holes: placeBest(floorLayouts(layout, m), lat, m) };
  }
  return out;
}

/**
 * 側面の置き方の候補。面全体で 1 つの格子と、仕切り板の接合部で区切った区画ごとの格子。
 * 区画は接合部から m 離すので、隣の区画の穴とは低い仕切り板の上でも t + 2m 以上離れる。
 */
function sideLayouts(L: Layout, face: "right" | "front", m: number, withHandle: boolean): Region[][] {
  const alongX = face === "front";
  const half = (alongX ? L.width : L.depth) / 2 - Math.max(L.radius, L.wall + m);
  // front は u = x、right は u = y。
  const joints = (alongX ? L.dividerXAt : L.dividerYAt).map((p): [number, number] => [p, p + L.wall]);
  const handle = L.handle && withHandle ? [handleOutline(L.handle)] : [];
  const [minV, maxV] = [L.wallBase + m, L.height - m];
  // 接合部は仕切り板の上端まで。それより上には板がない。
  const whole: Region = {
    minU: -half,
    maxU: half,
    minV,
    maxV,
    outline: null,
    keepOut: [...joints.map(([a, b]) => rect(a, b, 0, L.dividerTop)), ...handle],
  };
  if (joints.length === 0) return [[whole]];
  return [[whole], bays(-half, half, joints, m).map(([minU, maxU]) => ({ minU, maxU, minV, maxV, outline: null, keepOut: handle }))];
}

/** 底の置き方の候補。底全体と、仕切り板で区切ったマスごと。 */
function floorLayouts(L: Layout, m: number): Region[][] {
  const d = L.floorInset + m;
  const [hw, hh] = [L.width / 2 - d, L.depth / 2 - d];
  const outline = { hw, hh, r: Math.max(L.radius - d, 0) };
  const ju = L.dividerXAt.map((x): [number, number] => [x, x + L.wall]);
  // 底の v は -y。
  const jv = L.dividerYAt.map((y): [number, number] => [-y - L.wall, -y]).sort((a, b) => a[0] - b[0]);
  const whole: Region = {
    minU: -hw,
    maxU: hw,
    minV: -hh,
    maxV: hh,
    outline,
    keepOut: [...ju.map(([a, b]) => rect(a, b, -hh - 1, hh + 1)), ...jv.map(([a, b]) => rect(-hw - 1, hw + 1, a, b))],
  };
  if (ju.length + jv.length === 0) return [[whole]];
  const cells = bays(-hw, hw, ju, m).flatMap(([minU, maxU]) =>
    bays(-hh, hh, jv, m).map(([minV, maxV]): Region => ({ minU, maxU, minV, maxV, outline, keepOut: [] })),
  );
  return [[whole], cells];
}

/** [lo, hi] を接合部 (昇順) で区切り、接合部から m 離した区間。 */
function bays(lo: number, hi: number, joints: [number, number][], m: number): [number, number][] {
  const out: [number, number][] = [];
  let from = lo;
  for (const [a, b] of joints) {
    out.push([from, Math.min(a - m, hi)]);
    from = Math.max(from, b + m);
  }
  out.push([from, hi]);
  return out.filter(([a, b]) => b > a);
}

const rect = (u0: number, u1: number, v0: number, v1: number): Vec2[] => [
  [u0, v0],
  [u1, v0],
  [u1, v1],
  [u0, v1],
];

/** 穴が最も多い候補。同数なら先の候補 (面全体の格子)。 */
function placeBest(layouts: Region[][], lat: Lattice, m: number): Hole[] {
  let best: Hole[] | null = null;
  for (const regions of layouts) {
    const holes = regions.flatMap((r) => placeRegion(r, lat, m));
    if (!best || holes.length > best.length) best = holes;
  }
  return best ?? [];
}

const odd = (n: number) => n % 2 !== 0;

/**
 * 範囲の中央を基準に格子を置く。位相 (左右・上下それぞれ「中央に穴」「中央に間」) と、
 * 形が 2 つなら列の割り当てを試し、穴が最も多いものを選ぶ。同数なら左右対称なもの、次に先に試したもの。
 */
function placeRegion(region: Region, lat: Lattice, m: number): Hole[] {
  if (!(region.maxU > region.minU && region.maxV > region.minV)) return [];
  const boxes = lat.motifs.map((mo) => bounds(mo.flat()));
  const all = bounds(boxes.flatMap((b): Vec2[] => [[b.minU, b.minV], [b.maxU, b.maxV]]));
  const cu = (region.minU + region.maxU) / 2;
  const cv = (region.minV + region.maxV) / 2;
  let best: Hole[] = [];
  let bestSymmetric = false;
  for (const parity of lat.motifs.length > 1 ? [0, 1] : [0]) {
    for (const [ou, ov] of [
      [0, 0],
      [lat.pu / 2, 0],
      [0, lat.pv / 2],
      [lat.pu / 2, lat.pv / 2],
    ]) {
      const holes: Hole[] = [];
      const i0 = Math.floor((region.minU - all.maxU - cu - ou - lat.rowShift) / lat.pu);
      const i1 = Math.ceil((region.maxU - all.minU - cu - ou) / lat.pu);
      const j0 = Math.floor((region.minV - all.maxV - cv - ov - lat.colShift) / lat.pv);
      const j1 = Math.ceil((region.maxV - all.minV - cv - ov) / lat.pv);
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          const at: Vec2 = [cu + ou + i * lat.pu + (odd(j) ? lat.rowShift : 0), cv + ov + j * lat.pv + (odd(i) ? lat.colShift : 0)];
          const motif = lat.motifs.length > 1 && odd(i) !== (parity === 1) ? 1 : 0;
          if (fits(region, lat.motifs[motif], boxes[motif], at, m)) holes.push({ at, motif });
        }
      }
      const symmetric = isSymmetric(holes, cu);
      if (holes.length > best.length || (holes.length === best.length && symmetric && !bestSymmetric)) {
        best = holes;
        bestSymmetric = symmetric;
      }
    }
  }
  return best;
}

/** u = cu について左右対称か。形はどれも左右対称なので、中心と形の番号だけを比べる。 */
function isSymmetric(holes: Hole[], cu: number): boolean {
  const key = (u: number, v: number, motif: number) => `${Math.round(u * 1e6)},${Math.round(v * 1e6)},${motif}`;
  const set = new Set(holes.map(({ at: [u, v], motif }) => key(u - cu, v, motif)));
  return holes.every(({ at: [u, v], motif }) => set.has(key(cu - u, v, motif)));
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
  const o = region.outline;
  if (o && o.r > 0 && !placed.every((poly) => poly.every((p) => insideRounded(o, p)))) return false;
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

function insideRounded(o: { hw: number; hh: number; r: number }, [u, v]: Vec2): boolean {
  const qu = Math.abs(u) - (o.hw - o.r);
  const qv = Math.abs(v) - (o.hh - o.r);
  return qu <= 0 || qv <= 0 || Math.hypot(qu, qv) <= o.r + EPS;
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
