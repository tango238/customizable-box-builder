import { describe, expect, test } from "vitest";
import { deriveLayout } from "./layout";
import { type BoxParams, PATTERN_KINDS, STACK_CLEARANCE } from "./params";
import { type Face, handleOutline, placePattern, type Vec2 } from "./pattern";
import { box } from "./samples";
import { validate } from "./validate";

type Poly = Vec2[];

const holesOf = (params: BoxParams): Partial<Record<Face, Poly[]>> => {
  const placed = placePattern(deriveLayout(params), params.pattern);
  return Object.fromEntries(
    Object.entries(placed).map(([face, p]) => [face, p.centers.flatMap(([cu, cv]) => p.motif.map((poly) => poly.map(([u, v]): Vec2 => [u + cu, v + cv])))]),
  );
};

// テスト側で独立に書いた、多角形どうしの距離 (重なれば 0)。
function segDist(p: Vec2, a: Vec2, b: Vec2) {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const k = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(p[0] - a[0] - k * dx, p[1] - a[1] - k * dy);
}
function inside(p: Vec2, poly: Poly) {
  let wn = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [a, b] = [poly[i], poly[j]];
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) wn = !wn;
  }
  return wn;
}
function polyDist(a: Poly, b: Poly) {
  if (a.some((p) => inside(p, b)) || b.some((p) => inside(p, a))) return 0;
  let d = Infinity;
  for (const [x, y] of [
    [a, b],
    [b, a],
  ]) {
    for (const p of x) for (let i = 0; i < y.length; i++) d = Math.min(d, segDist(p, y[i], y[(i + 1) % y.length]));
  }
  return d;
}
const rect = (u0: number, u1: number, v0: number, v1: number): Poly => [
  [u0, v0],
  [u1, v0],
  [u1, v1],
  [u0, v1],
];

const CASES: [string, BoxParams][] = PATTERN_KINDS.filter((k) => k !== "none").flatMap((kind) => [
  [`${kind}, handle and dividers`, box({ pattern: { kind, size: 7, gap: 2, bottom: true }, handle: { enabled: true, shape: "oval", width: 50, height: 20 }, dividersX: { mode: "custom", positions: [30.5] }, dividersY: { mode: "even", count: 1 }, dividerHeight: 50 })],
  [`${kind}, stackable round box, thick wall`, box({ stackable: true, wall: 4, radius: 30, pattern: { kind, size: 6, gap: 3, bottom: true }, handle: { enabled: true, faces: "frontBack", shape: "half" }, dividersY: { mode: "even", count: 2 } })],
]);

describe("pattern placement", () => {
  test.each(CASES)("%s: every hole keeps the margin m from edges, handle and dividers", (_, params) => {
    expect(validate(params).filter((i) => i.severity === "error")).toEqual([]);
    const { width: W, depth: D, height: H, wall: t, radius: R, stackable } = params;
    const m = Math.max(params.pattern.gap, t);
    const c = STACK_CLEARANCE;
    const wallBase = stackable ? t + c + Math.SQRT2 * t : t;
    const layout = deriveLayout(params);
    const handle = layout.handle ? handleOutline(layout.handle) : null;
    const holes = holesOf(params);
    let total = 0;
    for (const face of ["left", "right", "front", "back"] as const) {
      const alongX = face === "front" || face === "back";
      const half = (alongX ? W : D) / 2 - Math.max(R, t + m);
      // 外から見て右が u。前と右の面は座標と同じ向き、奥と左の面は逆向き。
      const sign = face === "front" || face === "right" ? 1 : -1;
      const junctions = (alongX ? layout.dividerPositionsX.map((p) => -W / 2 + t + p) : layout.dividerPositionsY.map((p) => -D / 2 + t + p)).map((x) =>
        sign > 0 ? rect(x, x + t, -100, layout.dividerTop) : rect(-x - t, -x, -100, layout.dividerTop),
      );
      const hasHandle = handle && (params.handle.faces === "leftRight") !== alongX;
      for (const hole of holes[face]!) {
        total++;
        for (const [u, v] of hole) {
          expect(Math.abs(u)).toBeLessThanOrEqual(half + 1e-9);
          expect(v).toBeGreaterThanOrEqual(wallBase + m - 1e-9);
          expect(v).toBeLessThanOrEqual(H - m + 1e-9);
        }
        if (hasHandle) expect(polyDist(hole, handle)).toBeGreaterThanOrEqual(m - 1e-9);
        for (const j of junctions) expect(polyDist(hole, j)).toBeGreaterThanOrEqual(m - 1e-9);
      }
    }
    const inset = (stackable ? 2 * t + c : t) + m;
    const [hw, hd, r] = [W / 2 - inset, D / 2 - inset, Math.max(R - inset, 0)];
    for (const hole of holes.floor!) {
      total++;
      for (const [x, y] of hole) {
        const [qx, qy] = [Math.abs(x) - (hw - r), Math.abs(y) - (hd - r)];
        expect(Math.abs(x)).toBeLessThanOrEqual(hw + 1e-9);
        expect(Math.abs(y)).toBeLessThanOrEqual(hd + 1e-9);
        if (qx > 0 && qy > 0) expect(Math.hypot(qx, qy)).toBeLessThanOrEqual(r + 1e-9);
      }
      for (const x of layout.dividerPositionsX.map((p) => -W / 2 + t + p)) expect(polyDist(hole, rect(x, x + t, -999, 999))).toBeGreaterThanOrEqual(m - 1e-9);
      // 底の v は -y。
      for (const y of layout.dividerPositionsY.map((p) => -D / 2 + t + p)) expect(polyDist(hole, rect(-999, 999, -y - t, -y))).toBeGreaterThanOrEqual(m - 1e-9);
    }
    expect(total).toBeGreaterThan(10);
  });

  test.each(["square", "circle", "hexagon", "yagasuri"] as const)("%s holes are exactly the gap apart at their closest", (kind) => {
    const gap = 3;
    const holes = holesOf(box({ width: 120, height: 90, pattern: { kind, size: 8, gap } })).front!;
    let closest = Infinity;
    for (let i = 0; i < holes.length; i++) for (let j = i + 1; j < holes.length; j++) closest = Math.min(closest, polyDist(holes[i], holes[j]));
    expect(closest).toBeGreaterThanOrEqual(gap - 1e-9);
    // 円は折れ線なので、弦の誤差の分だけ離れる。
    expect(closest).toBeLessThanOrEqual(gap + (kind === "circle" ? 0.05 : 1e-9));
  });

  test("hexagons point a vertex up, with the flat-to-flat width equal to the size", () => {
    const size = 12;
    const [hex] = placePattern(deriveLayout(box({ pattern: { kind: "hexagon", size } })), { kind: "hexagon", size, gap: 3, bottom: false }).front!.motif;
    expect(hex).toHaveLength(6);
    const top = Math.max(...hex.map(([, v]) => v));
    const atTop = hex.filter(([, v]) => v === top);
    expect(atTop).toHaveLength(1);
    expect(atTop[0][0]).toBeCloseTo(0, 12);
    expect(Math.max(...hex.map(([u]) => u)) - Math.min(...hex.map(([u]) => u))).toBeCloseTo(size, 12);
    expect(top - Math.min(...hex.map(([, v]) => v))).toBeCloseTo((2 * size) / Math.sqrt(3), 12);
  });

  test("squares sit on a grid, circles and hexagons are staggered by half a pitch", () => {
    const rows = (kind: "square" | "circle" | "hexagon") => {
      const p = placePattern(deriveLayout(box({ width: 150, height: 90, pattern: { kind, size: 8, gap: 2 } })), { kind, size: 8, gap: 2, bottom: false }).front!;
      const byRow = new Map<number, number[]>();
      for (const [u, v] of p.centers) byRow.set(Math.round(v * 1e6), [...(byRow.get(Math.round(v * 1e6)) ?? []), u]);
      return [...byRow.entries()].sort(([a], [b]) => a - b).map(([, us]) => Math.min(...us));
    };
    const sq = rows("square");
    expect(new Set(sq.map((u) => u.toFixed(9))).size).toBe(1);
    for (const kind of ["circle", "hexagon"] as const) {
      const r = rows(kind);
      for (let i = 1; i < r.length; i++) expect(Math.abs(r[i] - r[i - 1])).toBeCloseTo(5, 9);
    }
  });

  test("yagasuri: pairs of feathers, each two 45° parallelograms of size × size around a shaft of the gap's width", () => {
    const [s, g] = [10, 3];
    const { motif } = placePattern(deriveLayout(box({ pattern: { kind: "yagasuri", size: s, gap: g } })), { kind: "yagasuri", size: s, gap: g, bottom: false }).front!;
    expect(motif).toHaveLength(4);
    for (const para of motif) {
      expect(para).toHaveLength(4);
      const us = para.map(([u]) => u);
      expect(Math.max(...us) - Math.min(...us)).toBeCloseTo(s, 12);
      const edges = para.map((p, i) => [para[(i + 1) % 4][0] - p[0], para[(i + 1) % 4][1] - p[1]]);
      expect(edges.filter(([du, dv]) => du === 0 && Math.abs(dv) === s)).toHaveLength(2);
      expect(edges.filter(([du, dv]) => Math.abs(du) === s && Math.abs(dv) === s)).toHaveLength(2);
    }
    // 1 枚の羽の左右の間 (軸) の幅は間隔と同じ。
    expect(polyDist(motif[0], motif[1])).toBeCloseTo(g, 12);
    expect(polyDist(motif[2], motif[3])).toBeCloseTo(g, 12);
    // 隣の羽は上下が逆。
    const slope = (p: Poly) => Math.sign((p[1][1] - p[0][1]) * (p[1][0] - p[0][0]));
    expect(slope(motif[0])).toBe(-slope(motif[2]));
  });

  test("picks the lattice phase that fits the most holes: two holes around the centre when one in the centre fits only one", () => {
    // 前の面の範囲: 33 / 2 - max(R 0, t 2 + m 3) = 11.5。幅 23 = 10 + 3 + 10 にちょうど 2 個。
    const p = box({ width: 33, depth: 60, height: 60, radius: 0, pattern: { kind: "square", size: 10, gap: 3 } });
    const centers = placePattern(deriveLayout(p), p.pattern).front!.centers;
    expect(centers.length).toBeGreaterThan(2);
    for (const [u] of centers) expect(Math.abs(u)).toBeCloseTo(6.5, 12);
  });
});

describe("handle outline", () => {
  test.each(["roundedRect", "oval", "half"] as const)("%s spans the given width and height, top edge at the given distance from the top", (shape) => {
    const p = box({ handle: { enabled: true, shape, width: 70, height: 24, top: 12 } });
    const o = handleOutline(deriveLayout(p).handle!);
    const us = o.map(([u]) => u);
    const vs = o.map(([, v]) => v);
    expect(Math.min(...us)).toBeCloseTo(-35, 12);
    expect(Math.max(...us)).toBeCloseTo(35, 12);
    expect(Math.max(...vs)).toBeCloseTo(80 - 12, 12);
    expect(Math.min(...vs)).toBeCloseTo(80 - 12 - 24, 12);
  });
});
