import { describe, expect, test } from "vitest";
import { deriveLayout } from "./layout";
import { type BoxParams, HANDLE_SHAPES, PATTERN_KINDS, STACK_CLEARANCE } from "./params";
import { type Face, handleCornerRadius, handleOutline, holePolygons, placePattern, type Vec2 } from "./pattern";
import { box, SAMPLES } from "./samples";
import { validate } from "./validate";

type Poly = Vec2[];

const placed = (params: BoxParams) => placePattern(deriveLayout(params), params.pattern);
const holesOf = (params: BoxParams): Partial<Record<Face, Poly[]>> =>
  Object.fromEntries(Object.entries(placed(params)).map(([face, p]) => [face, holePolygons(p)]));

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
/** 穴どうしの最小距離。u の順に並べ、近いものだけを比べる。 */
function closest(holes: Poly[]): number {
  const boxes = holes
    .map((poly) => ({ poly, u0: Math.min(...poly.map(([u]) => u)), u1: Math.max(...poly.map(([u]) => u)), v0: Math.min(...poly.map(([, v]) => v)), v1: Math.max(...poly.map(([, v]) => v)) }))
    .sort((a, b) => a.u0 - b.u0);
  let best = Infinity;
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length && boxes[j].u0 <= boxes[i].u1 + best; j++) {
      if (boxes[j].v0 > boxes[i].v1 + best || boxes[i].v0 > boxes[j].v1 + best) continue;
      best = Math.min(best, polyDist(boxes[i].poly, boxes[j].poly));
    }
  }
  return best;
}

const rect = (u0: number, u1: number, v0: number, v1: number): Poly => [
  [u0, v0],
  [u1, v0],
  [u1, v1],
  [u0, v1],
];

const CASES: [string, BoxParams][] = PATTERN_KINDS.filter((k) => k !== "none").flatMap((kind) => [
  [`${kind}, handle and dividers`, box({ pattern: { kind, size: 7, gap: 2, bottom: true }, handle: { enabled: true, shape: "oval", width: 50, height: 20 }, dividersX: { mode: "custom", positions: [30.5] }, dividersY: { mode: "even", count: 1 }, dividerHeight: 50 })],
  [`${kind}, stackable round box, thick wall`, box({ stackable: true, wall: 4, radius: 30, pattern: { kind, size: 6, gap: 3, bottom: true }, handle: { enabled: true, faces: ["front", "back"], shape: "half" }, dividersY: { mode: "even", count: 2 } })],
  [`${kind}, bottom radius over the wall`, box({ bottomRadius: 14, pattern: { kind, size: 6, gap: 2, bottom: true }, dividersX: { mode: "even", count: 1 } })],
  [`${kind}, bottom radius within the wall`, box({ wall: 4, bottomRadius: 3, pattern: { kind, size: 6, gap: 2, bottom: true } })],
  ...(["arch", "trapezoid", "hexagon"] as const).map((shape): [string, BoxParams] => [
    `${kind}, ${shape} handle`,
    box({ pattern: { kind, size: 6, gap: 2, bottom: true }, handle: { enabled: true, faces: ["front", "back"], shape, width: 70, height: 30, top: 12 }, dividersX: { mode: "even", count: 1 } }),
  ]),
]);

describe("pattern placement", () => {
  test.each(CASES)("%s: every hole keeps the margin m from edges, handle and dividers", (_, params) => {
    expect(validate(params).filter((i) => i.severity === "error")).toEqual([]);
    const { width: W, depth: D, height: H, wall: t, radius: R, bottomRadius: B, stackable } = params;
    const m = Math.max(params.pattern.gap, t);
    const c = STACK_CLEARANCE;
    const wallBase = stackable ? t + c + Math.SQRT2 * t : Math.max(t, B);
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
      const hasHandle = handle && params.handle.faces.includes(face);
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
    const inset = (stackable ? 2 * t + c : Math.max(t, B)) + m;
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
    const d = closest(holesOf(box({ width: 120, height: 90, pattern: { kind, size: 8, gap } })).front!);
    expect(d).toBeGreaterThanOrEqual(gap - 1e-9);
    // 円は折れ線なので、弦の誤差の分だけ離れる。
    expect(d).toBeLessThanOrEqual(gap + (kind === "circle" ? 0.05 : 1e-9));
  });

  test("hexagons point a vertex up, with the flat-to-flat width equal to the size", () => {
    const size = 12;
    const [[hex]] = placed(box({ pattern: { kind: "hexagon", size } })).front!.motifs;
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
      const p = placed(box({ width: 150, height: 90, pattern: { kind, size: 8, gap: 2 } })).front!;
      const byRow = new Map<number, number[]>();
      for (const { at: [u, v] } of p.holes) byRow.set(Math.round(v * 1e6), [...(byRow.get(Math.round(v * 1e6)) ?? []), u]);
      return [...byRow.entries()].sort(([a], [b]) => a - b).map(([, us]) => Math.min(...us));
    };
    const sq = rows("square");
    expect(new Set(sq.map((u) => u.toFixed(9))).size).toBe(1);
    for (const kind of ["circle", "hexagon"] as const) {
      const r = rows(kind);
      for (let i = 1; i < r.length; i++) expect(Math.abs(r[i] - r[i - 1])).toBeCloseTo(5, 9);
    }
  });

  test("yagasuri: each feather is two 45° parallelograms of size × size around a shaft of the gap's width; the other column is flipped", () => {
    const [s, g] = [10, 3];
    const { motifs } = placed(box({ pattern: { kind: "yagasuri", size: s, gap: g } })).front!;
    expect(motifs).toHaveLength(2);
    for (const feather of motifs) {
      expect(feather).toHaveLength(2);
      for (const para of feather) {
        expect(para).toHaveLength(4);
        const us = para.map(([u]) => u);
        expect(Math.max(...us) - Math.min(...us)).toBeCloseTo(s, 12);
        const edges = para.map((p, i) => [para[(i + 1) % 4][0] - p[0], para[(i + 1) % 4][1] - p[1]]);
        expect(edges.filter(([du, dv]) => du === 0 && Math.abs(dv) === s)).toHaveLength(2);
        expect(edges.filter(([du, dv]) => Math.abs(du) === s && Math.abs(dv) === s)).toHaveLength(2);
      }
      // 左右の間 (軸) の幅は間隔と同じ。
      expect(polyDist(feather[0], feather[1])).toBeCloseTo(g, 12);
    }
    const slope = (p: Poly) => Math.sign((p[1][1] - p[0][1]) * (p[1][0] - p[0][0]));
    expect(slope(motifs[0][0])).toBe(-slope(motifs[1][0]));
  });

  test("yagasuri on a 150 mm front face (R 8, size 10, gap 3): 5 feathers, 127 mm wide, mirror-symmetric", () => {
    const front = placed(box({ pattern: { kind: "yagasuri", size: 10, gap: 3 } })).front!;
    const columns = [...new Set(front.holes.map(({ at: [u] }) => Math.round(u * 1e6) / 1e6))].sort((a, b) => a - b);
    expect(columns).toEqual([-52, -26, 0, 26, 52]);
    const us = holePolygons(front).flatMap((poly) => poly.map(([u]) => u));
    expect(Math.max(...us) - Math.min(...us)).toBeCloseTo(127, 9);
    const key = (u: number, v: number, motif: number) => `${Math.round(u * 1e6)},${Math.round(v * 1e6)},${motif}`;
    const set = new Set(front.holes.map(({ at: [u, v], motif }) => key(u, v, motif)));
    for (const { at: [u, v], motif } of front.holes) expect(set.has(key(-u, v, motif))).toBe(true);
    // 隣の列は上下を反転した羽。
    const motifOf = (u: number) => front.holes.find((h) => Math.abs(h.at[0] - u) < 1e-6)!.motif;
    expect(motifOf(0)).not.toBe(motifOf(26));
    expect(motifOf(0)).toBe(motifOf(52));
  });

  // 前の面: R 4 ≤ t + m なので、2 枚の板で区切った 3 つの区画の幅はどれも 47.33 - 2·3 = 41.33。
  const bayCase = (kind: "square" | "hexagon" | "yagasuri", dividerHeight: number | null = null) =>
    box({ radius: 4, dividersX: { mode: "even", count: 2 }, dividerHeight, pattern: { kind, size: 8, gap: 3 } });
  const baysOf = (params: BoxParams): [number, number][] => {
    const l = deriveLayout(params);
    const m = Math.max(params.pattern.gap, params.wall);
    const half = params.width / 2 - Math.max(params.radius, params.wall + m);
    const joints = l.dividerPositionsX.map((p) => -params.width / 2 + params.wall + p);
    const edges = [-half, ...joints.flatMap((x) => [x - m, x + params.wall + m]), half];
    return [0, 2, 4].map((i) => [edges[i], edges[i + 1]]);
  };
  /** 区画の中の穴を、区画の中心からの位置で表す。 */
  const arrangement = (params: BoxParams, [a, b]: [number, number]) =>
    placed(params)
      .front!.holes.filter(({ at: [u] }) => u > a && u < b)
      .map(({ at: [u, v], motif }) => `${(u - (a + b) / 2 + 0).toFixed(6)},${v.toFixed(6)},${motif}`)
      .sort();
  const mirrored = (keys: string[]) =>
    keys.map((k) => k.split(",")).map(([u, v, motif]) => `${(-Number(u) + 0).toFixed(6)},${v},${motif}`).sort();

  test.each(["square", "hexagon", "yagasuri"] as const)("%s: equal bays between dividers get the same arrangement, centred in each bay", (kind) => {
    const params = bayCase(kind);
    const bays = baysOf(params);
    expect(bays.map(([a, b]) => b - a).every((w, _, ws) => Math.abs(w - ws[0]) < 1e-9)).toBe(true);
    const first = arrangement(params, bays[0]);
    expect(first.length).toBeGreaterThan(0);
    for (const bay of bays) expect(arrangement(params, bay)).toEqual(first);
    const us = first.map((k) => Number(k.split(",")[0]));
    expect(Math.min(...us)).toBeCloseTo(-Math.max(...us), 9);
    // 列が偶数の矢絣は下向きと上向きの列が並ぶので鏡像にはならない。ほかは鏡像。
    if (kind !== "yagasuri") expect(mirrored(first)).toEqual(first);
  });

  test("holes of neighbouring bays stay apart above a lowered divider", () => {
    const params = bayCase("square", 60);
    const bays = baysOf(params);
    // 区画ごとの置き方になっている (どの区画も同じ並び) ことを確かめてから、接合部をまたいだ距離を測る。
    for (const bay of bays) expect(arrangement(params, bay)).toEqual(arrangement(params, bays[0]));
    const front = holesOf(params).front!;
    for (const hole of front) expect(bays.some(([a, b]) => hole.every(([u]) => u >= a - 1e-9 && u <= b + 1e-9))).toBe(true);
    const nearJoint = front.filter((hole) => hole.some(([u, v]) => v > 2 + 60 && Math.abs(Math.abs(u) - 24.67) < 10));
    expect(nearJoint.length).toBeGreaterThan(0);
    expect(closest(front)).toBeGreaterThanOrEqual(params.pattern.gap - 1e-9);
  });

  test("a face without the handle is laid out on its own, as if the box had no handle", () => {
    const pattern = { kind: "hexagon", size: 8, gap: 3 } as const;
    const withHandle = placed(box({ pattern, handle: { enabled: true, faces: ["left", "right"] } }));
    const without = placed(box({ pattern }));
    const oneSide = placed(box({ pattern, handle: { enabled: true, faces: ["left"] } }));
    expect(withHandle.left).not.toEqual(without.left);
    expect(oneSide.left).toEqual(withHandle.left);
    expect(oneSide.right).toEqual(without.right);
    expect(oneSide.front).toEqual(without.front);
  });

  test("left/right and front/back faces mirror each other", () => {
    const pairs = (faces: readonly string[]) => faces.includes("left") === faces.includes("right") && faces.includes("front") === faces.includes("back");
    for (const { params } of SAMPLES.filter((s) => s.params.pattern.kind !== "none" && pairs(s.params.handle.faces))) {
      const p = placed(params);
      for (const [a, b] of [
        ["right", "left"],
        ["front", "back"],
      ] as const) {
        // 外から見た右が u なので、鏡像の面では u の符号が逆になる。
        const key = (u: number, v: number, motif: number) => `${(u + 0).toFixed(6)},${v.toFixed(6)},${motif}`;
        const mirrored = p[b]!.holes.map(({ at: [u, v], motif }) => key(-u, v, motif)).sort();
        expect(p[a]!.holes.map(({ at: [u, v], motif }) => key(u, v, motif)).sort()).toEqual(mirrored);
      }
    }
  });

  test.each(SAMPLES.filter((s) => s.params.pattern.kind !== "none" || s.params.pattern.bottom).map((s) => [s.name, s.params] as const))(
    "%s: no two holes on any face are closer than the gap",
    (_, params) => {
      for (const holes of Object.values(holesOf(params))) {
        if (holes.length > 1) expect(closest(holes)).toBeGreaterThanOrEqual(params.pattern.gap - 1e-9);
      }
    },
  );

  test("picks the lattice phase that fits the most holes: two holes around the centre when one in the centre fits only one", () => {
    // 前の面の範囲: 33 / 2 - max(R 0, t 2 + m 3) = 11.5。幅 23 = 10 + 3 + 10 にちょうど 2 個。
    const p = box({ width: 33, depth: 60, height: 60, radius: 0, pattern: { kind: "square", size: 10, gap: 3 } });
    const holes = placed(p).front!.holes;
    expect(holes.length).toBeGreaterThan(2);
    for (const { at: [u] } of holes) expect(Math.abs(u)).toBeCloseTo(6.5, 12);
  });
});

describe("handle outline", () => {
  const SIZES = [
    [20, 10],
    [20, 60],
    [70, 24],
    [150, 10],
    [150, 60],
  ] as const;
  const outline = (shape: (typeof HANDLE_SHAPES)[number], width: number, height: number) =>
    handleOutline(deriveLayout(box({ height: 100, handle: { enabled: true, shape, width, height, top: 12 } })).handle!);

  test.each(HANDLE_SHAPES)("%s spans the entered width and height, top edge at the given distance from the top", (shape) => {
    for (const [width, height] of SIZES) {
      const o = outline(shape, width, height);
      const us = o.map(([u]) => u);
      const vs = o.map(([, v]) => v);
      expect(Math.min(...us)).toBeCloseTo(-width / 2, 12);
      expect(Math.max(...us)).toBeCloseTo(width / 2, 12);
      expect(Math.max(...vs)).toBeCloseTo(100 - 12, 12);
      expect(Math.min(...vs)).toBeCloseTo(100 - 12 - height, 12);
    }
  });

  test.each(HANDLE_SHAPES)("%s is a strictly convex counter-clockwise polygon", (shape) => {
    for (const [width, height] of SIZES) {
      const o = outline(shape, width, height);
      for (let i = 0; i < o.length; i++) {
        const [a, b, c] = [o[i], o[(i + 1) % o.length], o[(i + 2) % o.length]];
        expect((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])).toBeGreaterThan(0);
      }
    }
  });

  test.each(["trapezoid", "hexagon"] as const)("%s: the hole's ceiling is no shallower than 45° below the rounded top corners", (shape) => {
    for (const [width, height] of SIZES) {
      const o = outline(shape, width, height);
      const flatFrom = 100 - 12 - handleCornerRadius(height);
      for (let i = 0; i < o.length; i++) {
        const [a, b] = [o[i], o[(i + 1) % o.length]];
        // 穴から壁へ向かう法線 (dv, -du)。上を向く辺が穴の天井。
        const [nu, nv] = [b[1] - a[1], -(b[0] - a[0])];
        if (nv > Math.abs(nu) + 1e-9) expect(Math.min(a[1], b[1])).toBeGreaterThanOrEqual(flatFrom - 1e-9);
      }
      // 天井の平らな辺は上端にある。
      const top = o.filter(([, v]) => v === Math.max(...o.map(([, w]) => w)));
      expect(top.length).toBeGreaterThanOrEqual(2);
    }
  });

  test("hexagon has its points at mid height; trapezoid is widest at the bottom; arch is flat at the bottom", () => {
    for (const [width, height] of SIZES) {
      const mid = 100 - 12 - height / 2;
      const widest = (o: Vec2[]) => o.filter(([u]) => Math.abs(Math.abs(u) - width / 2) < 1e-9).map(([, v]) => v);
      for (const v of widest(outline("hexagon", width, height))) expect(v).toBeCloseTo(mid, 9);
      for (const v of widest(outline("trapezoid", width, height))) expect(v).toBeLessThanOrEqual(100 - 12 - height + handleCornerRadius(height) + 1e-9);
      const arch = outline("arch", width, height);
      expect(arch.filter(([, v]) => v === 100 - 12 - height).map(([u]) => u).sort((x, y) => x - y)).toEqual([-width / 2, width / 2]);
    }
  });
});
