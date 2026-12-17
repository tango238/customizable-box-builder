import Module from "manifold-3d";
import { strFromU8, unzipSync } from "fflate";
import { describe, expect, test } from "vitest";
import type { BoxMesh } from "./api";
import { deriveLayout } from "./layout";
import { checkMesh, parse3mf, parseStl, type Triangles } from "./meshcheck";
import { type BoxParams, STACK_CLEARANCE } from "./params";
import { placePattern } from "./pattern";
import { box, SAMPLES } from "./samples";
import { buildBox } from "./solid";
import { toStl } from "./stl";
import { to3mf } from "./threemf";
import { decodeParams } from "./url";
import { validate } from "./validate";
import { estimateGrams } from "./weight";

const wasm = await Module();
wasm.setup();

const c = STACK_CLEARANCE;
const build = (params: BoxParams) => buildBox(wasm, params);
const stlOf = (params: BoxParams) => parseStl(toStl(build(params)));

function expectClosedBox(r: ReturnType<typeof checkMesh>, params: BoxParams) {
  expect(r.finite).toBe(true);
  expect(r.badEdges).toBe(0);
  expect(r.degenerate).toBe(0);
  expect(r.components).toBe(1);
  expect(r.volume).toBeGreaterThan(0);
  expect(r.min).toEqual([-params.width / 2, -params.depth / 2, 0]);
  expect(r.max).toEqual([params.width / 2, params.depth / 2, params.height]);
}

describe("exported files are closed solids of the requested size", () => {
  test.each(SAMPLES)("$name", ({ name, params }) => {
    expect(validate(params).filter((i) => i.severity === "error")).toEqual([]);
    const mesh = build(params);
    const stl = checkMesh(parseStl(toStl(mesh)));
    expectClosedBox(stl, params);
    expect(stl.volume).toBeCloseTo(mesh.volume, -1);

    const tmf = parse3mf(to3mf(mesh, { color: params.color, material: params.material, name }));
    expect(tmf.uniqueVertices).toBe(true);
    const r = checkMesh(tmf);
    expectClosedBox(r, params);
    expect(r.triangles).toBe(stl.triangles);
  });
});

describe("the mesh checker", () => {
  const good = stlOf(box());
  const broken = (edit: (t: Triangles) => Triangles) => checkMesh(edit({ positions: good.positions.slice(), indices: good.indices.slice() }));

  test("accepts the plain box", () => {
    expect(checkMesh(good)).toMatchObject({ badEdges: 0, degenerate: 0, components: 1 });
  });
  test("finds a missing triangle", () => {
    expect(broken((t) => ({ ...t, indices: t.indices.slice(3) })).badEdges).toBeGreaterThan(0);
  });
  test("finds a flipped triangle", () => {
    const r = broken((t) => {
      [t.indices[0], t.indices[1]] = [t.indices[1], t.indices[0]];
      return t;
    });
    expect(r.badEdges).toBeGreaterThan(0);
  });
  test("finds a collapsed triangle", () => {
    expect(broken((t) => ((t.indices[1] = t.indices[0]), t)).degenerate).toBeGreaterThan(0);
  });
  test("finds a second body", () => {
    const n = good.positions.length / 3;
    const r = broken((t) => ({
      positions: Float32Array.from([...t.positions, ...t.positions.map((v, i) => (i % 3 === 0 ? v + 1000 : v))]),
      indices: Uint32Array.from([...t.indices, ...t.indices.map((i) => i + n)]),
    }));
    expect(r.components).toBe(2);
  });
});

/** 軸に平行な光線と三角形の交点の、光線上の座標 (昇順)。 */
function hits({ positions: p, indices: t }: Triangles, origin: [number, number, number], axis: 0 | 1 | 2): number[] {
  const [a, b] = [(axis + 1) % 3, (axis + 2) % 3];
  const out: number[] = [];
  for (let f = 0; f < t.length; f += 3) {
    const v = [t[f], t[f + 1], t[f + 2]].map((i) => [p[i * 3], p[i * 3 + 1], p[i * 3 + 2]]);
    // 投影した 2 次元での重心座標。
    const [x0, y0] = [v[0][a], v[0][b]];
    const [x1, y1] = [v[1][a] - x0, v[1][b] - y0];
    const [x2, y2] = [v[2][a] - x0, v[2][b] - y0];
    const det = x1 * y2 - x2 * y1;
    if (det === 0) continue;
    const [px, py] = [origin[a] - x0, origin[b] - y0];
    const s = (px * y2 - x2 * py) / det;
    const u = (x1 * py - px * y1) / det;
    if (s < 0 || u < 0 || s + u > 1) continue;
    out.push(v[0][axis] + s * (v[1][axis] - v[0][axis]) + u * (v[2][axis] - v[0][axis]));
  }
  return out.sort((x, y) => x - y);
}

describe("thickness", () => {
  test.each([2, 3, 4])("walls and floor are %i mm, stackable or not", (wall) => {
    for (const stackable of [false, true]) {
      const params = box({ wall, stackable });
      const m = stlOf(params);
      const across = hits(m, [0, 0.123, 40.0317], 0);
      expect(across[1] - across[0]).toBeCloseTo(wall, 4);
      expect(across[3] - across[2]).toBeCloseTo(wall, 4);
      const along = hits(m, [0.123, 0, 40.0317], 1);
      expect(along[1] - along[0]).toBeCloseTo(wall, 4);
      const down = hits(m, [0.123, 0.0371, 0], 2);
      expect(down).toHaveLength(2);
      expect(down[0]).toBeCloseTo(0, 5);
      expect(down[1]).toBeCloseTo(wall, 4);
    }
  });

  test("dividers are as thick as the wall and stand at their positions", () => {
    const params = box({ wall: 3, dividersX: { mode: "custom", positions: [20] }, dividersY: { mode: "even", count: 1 } });
    const m = stlOf(params);
    // 縦の板: 内壁 x = -72 から 20 mm。横の板: 中央。
    const across = hits(m, [0, 20.123, 40.0317], 0);
    expect(across).toHaveLength(6);
    expect(across[2]).toBeCloseTo(-52, 4);
    expect(across[3]).toBeCloseTo(-49, 4);
    const along = hits(m, [10.123, 0, 40.0317], 1);
    expect(along[2]).toBeCloseTo(-1.5, 4);
    expect(along[3]).toBeCloseTo(1.5, 4);
  });

  test("lowered dividers end at the set height above the floor", () => {
    const m = stlOf(box({ dividersX: { mode: "even", count: 1 }, dividerHeight: 30 }));
    const down = hits(m, [0, 10.123, 0], 2);
    expect(down[down.length - 1]).toBeCloseTo(2 + 30, 4);
  });
});

/** 区分ごとに 2 次式の断面積を Simpson 則で積分する (2 次式なら誤差なし)。 */
function integrate(area: (z: number) => number, breaks: number[]): number {
  let v = 0;
  for (let i = 1; i < breaks.length; i++) {
    const [a, b] = [breaks[i - 1], breaks[i]];
    v += ((b - a) / 6) * (area(a) + 4 * area((a + b) / 2) + area(b));
  }
  return v;
}

describe("volume", () => {
  test("square box: outer block minus the opening", () => {
    const p = box({ width: 120, depth: 90, height: 70, wall: 3, radius: 0 });
    expect(build(p).volume).toBeCloseTo(120 * 90 * 70 - 114 * 84 * 67, 3);
  });

  test("rounded box: within the 0.02 mm chord error of the true arcs", () => {
    const [W, D, H, t, R] = [150, 100, 80, 2, 20];
    const area = (w: number, d: number, r: number) => w * d - (4 - Math.PI) * r * r;
    const exact = area(W, D, R) * H - area(W - 2 * t, D - 2 * t, R - t) * (H - t);
    const slack = 0.02 * 2 * Math.PI * (R + R - t) * H;
    const v = build(box({ width: W, depth: D, height: H, wall: t, radius: R })).volume;
    expect(Math.abs(v - exact)).toBeLessThan(slack);
  });

  test("dividers add t × inner span × their height", () => {
    const p = box({ width: 120, depth: 90, height: 70, wall: 2, radius: 0, dividersX: { mode: "even", count: 2 }, dividerHeight: 40 });
    const plain = 120 * 90 * 70 - 116 * 86 * 68;
    expect(build(p).volume).toBeCloseTo(plain + 2 * 2 * 86 * 40, 3);
  });

  test("stackable square box follows the foot and chamfer profile of the design", () => {
    const [W, D, H] = [120, 90, 70];
    for (const t of [2, 3, 4]) {
      const s2 = Math.SQRT2 * t;
      const rectArea = (d: number) => (W - 2 * d) * (D - 2 * d);
      const outer = (z: number) => rectArea(z <= t ? t + c : z <= 2 * t + c ? 2 * t + c - z : 0);
      const inner = (z: number) => rectArea(z <= s2 ? 2 * t + c : z <= t + c + s2 ? 2 * t + c - (z - s2) : t);
      const expected = integrate(outer, [0, t, 2 * t + c, H]) - integrate(inner, [t, s2, t + c + s2, H]);
      expect(build(box({ width: W, depth: D, height: H, wall: t, radius: 0, stackable: true })).volume).toBeCloseTo(expected, 2);
    }
  });

  test.each([0, 12])("every hole goes through and no motif is cut: each removes its full area × t (bottom radius %i)", (bottomRadius) => {
    const params = (kind: BoxParams["pattern"]["kind"], bottom: boolean) =>
      box({ width: 140, depth: 100, height: 90, wall: 3, radius: 0, bottomRadius, pattern: { kind, size: 9, gap: 3, bottom } });
    const plain = build(params("none", false)).volume;
    const s = 9;
    // 矢絣の 1 単位は羽 1 枚 = 平行四辺形 2 つ。
    const motifArea = { square: s * s, hexagon: (Math.sqrt(3) / 2) * s * s, yagasuri: 2 * s * s, circle: (Math.PI * s * s) / 4 };
    for (const kind of ["square", "hexagon", "yagasuri", "circle"] as const) {
      const p = params(kind, true);
      const holes = Object.values(placePattern(deriveLayout(p), p.pattern)).reduce((n, f) => n + f.holes.length, 0);
      expect(holes).toBeGreaterThan(20);
      const removed = plain - build(p).volume;
      // 円は折れ線なので、弦の誤差 0.02 mm の分だけ面積が小さい。
      const slack = kind === "circle" ? holes * Math.PI * s * 0.02 * 3 : 1e-3 * holes;
      expect(Math.abs(removed - holes * motifArea[kind] * 3)).toBeLessThanOrEqual(slack);
    }
  });

  test("weight estimate is solid volume × density", () => {
    expect(estimateGrams(10_000, "PLA")).toBeCloseTo(12.6, 10);
    expect(estimateGrams(10_000, "PETG")).toBeCloseTo(12.8, 10);
    expect(estimateGrams(10_000, "TPU")).toBeCloseTo(12.2, 10);
  });
});

const manifoldOf = (m: BoxMesh) => new wasm.Manifold(new wasm.Mesh({ numProp: 3, vertProperties: m.positions, triVerts: m.indices }));

describe("stacking", () => {
  const overlap = (lower: BoxParams, upper: BoxParams, drop: number) => {
    const a = manifoldOf(build(lower));
    const pitch = deriveLayout(lower).stack!.pitch;
    const b = manifoldOf(build(upper)).translate([0, 0, pitch - drop]);
    const both = a.intersect(b);
    const v = both.volume();
    for (const m of [a, b, both]) m.delete();
    return v;
  };

  test.each([
    ["same box", box({ stackable: true }), box({ stackable: true })],
    ["corner R below the foot offset", box({ stackable: true, radius: 1 }), box({ stackable: true, radius: 1 })],
    ["square corners, thick walls", box({ stackable: true, radius: 0, wall: 4 }), box({ stackable: true, radius: 0, wall: 4 })],
    ["round box", box({ stackable: true, width: 100, radius: 50, wall: 3 }), box({ stackable: true, width: 100, radius: 50, wall: 3 })],
    [
      "lower one has full-height dividers, upper one is shorter",
      box({ stackable: true, dividersX: { mode: "even", count: 2 }, dividersY: { mode: "even", count: 1 } }),
      box({ stackable: true, height: 40, handle: { enabled: true, height: 15, top: 10 } }),
    ],
  ])("%s: rests on the lower one without overlap, and overlaps if pushed lower", (_, lower, upper) => {
    expect(overlap(lower, upper, 0)).toBeLessThan(1e-3);
    expect(overlap(lower, upper, 0.1)).toBeGreaterThan(1);
  });

  test("the foot has a 0.3 mm gap to the lower box's inner wall", () => {
    const p = box({ stackable: true, wall: 3 });
    const m = stlOf(p);
    const pitch = deriveLayout(p).stack!.pitch;
    // 下の箱の右の内壁 (上端の少し下) と、上の箱の足の右側 (足の下の垂直な部分、底の高さ) の x。
    const innerWall = hits(m, [0, 0.123, 80 - 0.5], 0)[2];
    const foot = hits(m, [0, 0.123, 1.5], 0).at(-1)!;
    expect(foot).toBeCloseTo(150 / 2 - 3 - c, 5);
    expect(innerWall - foot).toBeCloseTo(c, 5);
    expect(pitch).toBeCloseTo(80 - 3 - c, 12);
  });
});

/** 底面のほかに、水平から 45° より寝た下向きの面がないこと。許容差 1e-4 (0.006°) は、高さ 0.01 mm の面の座標を float32 に丸めた誤差の分。 */
function expectNoShallowOverhang({ positions: p, indices: t }: Triangles) {
  for (let f = 0; f < t.length; f += 3) {
    const [a, b, cc] = [t[f] * 3, t[f + 1] * 3, t[f + 2] * 3];
    const u = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]];
    const v = [p[cc] - p[a], p[cc + 1] - p[a + 1], p[cc + 2] - p[a + 2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const nz = n[2] / Math.hypot(...n);
    const onBed = p[a + 2] === 0 && p[b + 2] === 0 && p[cc + 2] === 0;
    if (!onBed) expect(nz).toBeGreaterThanOrEqual(-Math.SQRT1_2 - 1e-4);
  }
}

describe("printability", () => {
  test.each([0, 1, 2, 3, 8, 50])("stackable box with R %s has no overhang shallower than 45° except the bed", (radius) => {
    for (const wall of [2, 3, 4]) {
      const params = box({ stackable: true, wall, radius, dividersX: { mode: "even", count: 1 } });
      expectNoShallowOverhang(stlOf(params));
    }
  });

  test("outer corner arcs keep the chord error within 0.02 mm, and no finer than needed", () => {
    const [W, D, H, R] = [150, 100, 80, 50];
    const { positions: p } = stlOf(box({ width: W, depth: D, height: H, radius: R }));
    const [cx, cy] = [W / 2 - R, D / 2 - R];
    const angles: number[] = [];
    for (let i = 0; i < p.length; i += 3) {
      const [dx, dy] = [p[i] - cx, p[i + 1] - cy];
      if (p[i + 2] === H && dx >= 0 && dy >= 0 && Math.abs(Math.hypot(dx, dy) - R) < 1e-3) angles.push(Math.atan2(dy, dx));
    }
    angles.sort((x, y) => x - y);
    expect(angles[0]).toBeCloseTo(0, 6);
    expect(angles[angles.length - 1]).toBeCloseTo(Math.PI / 2, 6);
    const segments = angles.length - 1;
    const sagitta = (n: number) => R * (1 - Math.cos(Math.PI / 4 / n));
    for (let i = 1; i < angles.length; i++) expect(R * (1 - Math.cos((angles[i] - angles[i - 1]) / 2))).toBeLessThanOrEqual(0.02 + 1e-6);
    expect(sagitta(segments - 1)).toBeGreaterThan(0.02);
  });
});

/** 底の角 R を加える前のコードで書き出した URL と、その形の三角形の数、体積 (mm³)。 */
const BEFORE_BOTTOM_RADIUS: [name: string, url: string, triangles: number, volume: number][] = [
  ["plain", "w=150&d=100&h=80&t=2&r=8&dxm=even&dx=0&dym=even&dy=0&dh=auto&he=0&hs=roundedRect&hf=leftRight&hw=80&hh=25&ht=15&pk=none&ps=10&pg=3&pb=0&st=0&c=F2F2F0&m=PLA", 412, 104746.637354],
  ["stack-wall2", "w=150&d=100&h=80&t=2&r=8&dxm=even&dx=0&dym=even&dy=0&dh=auto&he=0&hs=roundedRect&hf=leftRight&hw=80&hh=25&ht=15&pk=none&ps=10&pg=3&pb=0&st=1&c=F2F2F0&m=PLA", 828, 103399.120506],
  ["dividers-even", "w=150&d=100&h=80&t=2&r=8&dxm=even&dx=3&dym=even&dy=2&dh=auto&he=0&hs=roundedRect&hf=leftRight&hw=80&hh=25&ht=15&pk=none&ps=10&pg=3&pb=0&st=0&c=F2F2F0&m=PLA", 588, 193354.637354],
  ["handle-roundedRect-leftRight", "w=150&d=100&h=80&t=2&r=8&dxm=even&dx=0&dym=even&dy=0&dh=auto&he=1&hs=roundedRect&hf=leftRight&hw=80&hh=25&ht=15&pk=none&ps=10&pg=3&pb=0&st=0&c=F2F2F0&m=PLA", 772, 96882.779651],
  ["pattern-hexagon-bottom", "w=150&d=100&h=80&t=2&r=8&dxm=even&dx=0&dym=even&dy=0&dh=auto&he=0&hs=roundedRect&hf=leftRight&hw=80&hh=25&ht=15&pk=hexagon&ps=10&pg=3&pb=1&st=0&c=F2F2F0&m=PLA", 7556, 60752.546842],
  ["everything", "w=150&d=100&h=80&t=3&r=12&dxm=even&dx=2&dym=custom&dy=25.5&dh=40&he=1&hs=oval&hf=frontBack&hw=60&hh=20&ht=12&pk=hexagon&ps=8&pg=3&pb=1&st=1&c=F2F2F0&m=PLA", 7568, 146777.700412],
];

describe("without a bottom radius", () => {
  test.each(BEFORE_BOTTOM_RADIUS)("%s: an old link gives the same box as before the setting existed", (name, url, triangles, volume) => {
    const { params, issues } = decodeParams(url);
    expect(issues).toEqual([]);
    expect(params).toEqual({ ...SAMPLES.find((s) => s.name === name)!.params, bottomRadius: 0 });
    const mesh = build(params);
    expect(mesh.indices.length / 3).toBe(triangles);
    expect(mesh.volume).toBeCloseTo(volume, 5);
  });

  test("stackable boxes ignore the bottom radius", () => {
    const params = box({ stackable: true, handle: { enabled: true }, pattern: { kind: "square", bottom: true } });
    const expected = build(params);
    for (const bottomRadius of [10, 99, NaN]) expect(build({ ...params, bottomRadius })).toEqual(expected);
  });
});

// 底の角 R の設計どおりの断面。高さ z での、外面と内面の、外形からの寄せ量。
const K = 1 - Math.SQRT1_2;
const outerInset = (B: number, z: number) => (z >= B ? 0 : z <= K * B ? 2 * K * B - z : B - Math.sqrt(B * B - (B - z) ** 2));
const innerInset = (B: number, t: number, z: number) => (B <= t || z >= B ? t : B - Math.sqrt((B - t) ** 2 - (B - z) ** 2));

const ROUNDED: [string, BoxParams][] = [
  ["B > R", box({ radius: 4, bottomRadius: 12 })],
  ["B < R", box({ radius: 20, bottomRadius: 8 })],
  ["R = 0", box({ radius: 0, bottomRadius: 12, wall: 3 })],
  ["B < t: the inside stays square", box({ wall: 4, bottomRadius: 2.5 })],
  ["B = t: the inside stays square", box({ wall: 3, bottomRadius: 3 })],
  ["B just over t", box({ wall: 3, bottomRadius: 3.5 })],
  ["B at 20 mm", box({ bottomRadius: 20 })],
  ["B at half the height", box({ height: 24, bottomRadius: 12 })],
  ["B at a third of the short side", box({ depth: 45, bottomRadius: 15 })],
  ["R = B / 2", box({ radius: 5, bottomRadius: 10 })],
  // 内側の円弧の cos 60° の段は寄せ (10 + 2) / 2 = 6。
  ["an arc level exactly on R", box({ radius: 6, bottomRadius: 10 })],
  // 45° の直線が終わる段と、寄せ量が R になる段の間が 0.01 mm ほどしかない。
  ["levels 0.01 mm apart near R", box({ width: 44, depth: 130, wall: 3, radius: 2.5, bottomRadius: 8.5 })],
  ["levels 0.02 mm apart near a small R", box({ radius: 0.5, bottomRadius: 4.5 })],
];

describe("bottom radius", () => {
  test.each(ROUNDED)("%s: closed, the requested size, and printable without support", (_, params) => {
    expect(validate(params)).toEqual([]);
    const m = stlOf(params);
    expectClosedBox(checkMesh(m), params);
    expectNoShallowOverhang(m);
  });

  test.each(ROUNDED)("%s: walls follow the 45° line and the arcs, outside and inside", (_, params) => {
    const { width: W, depth: D, height: H, wall: t, bottomRadius: B } = params;
    const m = stlOf(params);
    /** 円弧の上では、弦の誤差 0.02 mm 以内で円の内側。直線の部分では設計の値そのもの。 */
    const expectInset = (d: number, z: number, want: number, r: number, onArc: boolean) => {
      if (!onArc) return expect(d).toBeCloseTo(want, 4);
      const fromCentre = Math.hypot(B - d, B - z);
      expect(fromCentre).toBeLessThanOrEqual(r + 1e-4);
      expect(fromCentre).toBeGreaterThanOrEqual(r - 0.02 - 1e-4);
    };
    // 段の高さ (sin 30° で B/2 など) ちょうどは、光線が辺に重なるので避ける。
    for (const k of [0.013, 0.05, 0.11, 0.2, 0.28, 0.31, 0.4, 0.51, 0.63, 0.77, 0.9, 0.97, 1.03, 1.5]) {
      const z = k * B;
      for (const [size, axis] of [[W, 0], [D, 1]] as const) {
        const at = hits(m, axis === 0 ? [0, 0.123, z] : [0.123, 0, z], axis);
        expect(at).toHaveLength(z < t ? 2 : 4);
        for (const d of [at[0] + size / 2, size / 2 - at[at.length - 1]]) expectInset(d, z, outerInset(B, z), B, z > K * B && z < B);
        if (z > t) for (const d of [at[1] + size / 2, size / 2 - at[2]]) expectInset(d, z, innerInset(B, t, z), B - t, B > t && z < B);
      }
    }
    // 底の厚さは、平らな部分の端まで t。
    for (const x of [0.123, W / 2 - Math.max(B, t) - 0.1]) {
      const down = hits(m, [x, 0.0371, 0], 2);
      expect(down).toHaveLength(2);
      expect(down[0]).toBeCloseTo(0, 5);
      expect(down[1]).toBeCloseTo(t, 4);
    }
    // 箱の上の方は、底の角 R がないときと同じ。
    const square = stlOf({ ...params, bottomRadius: 0 });
    for (const axis of [0, 1] as const) expect(hits(m, [0.123, 0.123, H - 1], axis)).toEqual(hits(square, [0.123, 0.123, H - 1], axis));
  });

  test.each(ROUNDED)("%s: the volume includes the corners of the design", (_, params) => {
    const { width: W, depth: D, height: H, wall: t, radius: R, bottomRadius: B } = params;
    const area = (d: number) => (W - 2 * d) * (D - 2 * d) - (4 - Math.PI) * Math.max(R - d, 0) ** 2;
    const steps = (from: number, to: number) => Array.from({ length: 2001 }, (_, i) => from + ((to - from) * i) / 2000);
    const outer = integrate((z) => area(outerInset(B, z)), steps(0, B)) + area(0) * (H - B);
    const base = Math.max(t, B);
    const inner = integrate((z) => area(innerInset(B, t, z)), steps(t, base)) + area(t) * (H - base);
    // 弦の誤差 0.02 mm × 曲面の広さ (外と内の、底の 4 辺と縦の 4 本の角)。
    const slack = 0.02 * 2 * ((2 * (W + D) * Math.PI * B) / 2 + 2 * Math.PI * R * H);
    expect(Math.abs(build(params).volume - (outer - inner))).toBeLessThan(slack);
  });

  test("dividers fill the rounding down to the outer shell, with no gap", () => {
    const B = 15;
    // 縦の板: 中央 (x = -1〜1) と、底の丸い部分に立つ板 (x = -63〜-61、外面から 12〜14 mm)。
    const params = box({ bottomRadius: B, dividersX: { mode: "custom", positions: [10, 72] } });
    const m = stlOf(params);
    expectNoShallowOverhang(m);
    for (const x of [0.2, -62]) {
      // 板に沿って、外から外までひと続き。
      for (const z of [2.5, 3, 7, 12]) {
        const along = hits(m, [x, 0, z], 1);
        expect(along).toHaveLength(2);
        const half = 50 - outerInset(B, z);
        expect(Math.abs(along[0] + half)).toBeLessThan(0.05);
        expect(Math.abs(along[1] - half)).toBeLessThan(0.05);
      }
      // 板の端 (外面から 6 mm) を縦に通すと、45° の外面から箱の上端までひと続き。
      const down = hits(m, [x, -44, 0], 2);
      expect(down).toHaveLength(2);
      expect(down[0]).toBeCloseTo(2 * K * B - 6, 4);
      expect(down[1]).toBeCloseTo(80, 4);
    }
    // 開口部の高さでは、区画の大きさは変わらない。
    expect(hits(m, [0, 0.123, 40], 0)).toEqual(hits(stlOf({ ...params, bottomRadius: 0 }), [0, 0.123, 40], 0));
  });

  test("a handle at its lowest position cuts only the upright wall", () => {
    const params = (bottomRadius: number, enabled: boolean) => box({ wall: 3, bottomRadius, handle: { enabled, shape: "trapezoid", width: 60, height: 20, top: 48 } });
    expect(validate(params(12, true)).filter((i) => i.severity === "error")).toEqual([]);
    const removed = (bottomRadius: number) => build(params(bottomRadius, false)).volume - build(params(bottomRadius, true)).volume;
    expect(removed(12)).toBeGreaterThan(1000);
    expect(removed(12)).toBeCloseTo(removed(0), 2);
  });
});

describe("file formats", () => {
  const mesh = build(box());

  test("STL is binary with the triangle count in the header, not mistaken for ASCII", () => {
    const bytes = toStl(mesh);
    expect(strFromU8(bytes.slice(0, 5))).not.toBe("solid");
    expect(new DataView(bytes.buffer).getUint32(80, true)).toBe(mesh.indices.length / 3);
  });

  test("3MF is in millimetres and carries the colour as an opaque base material of the object", () => {
    const files = unzipSync(to3mf(mesh, { color: "#a1b2c3", material: "PETG", name: "箱 <1> & \"2\"" }));
    expect(Object.keys(files).sort()).toEqual(["3D/3dmodel.model", "[Content_Types].xml", "_rels/.rels"]);
    const model = strFromU8(files["3D/3dmodel.model"]);
    expect(model).toContain('unit="millimeter"');
    expect(model).toMatch(/<basematerials id="1"><base name="PETG" displaycolor="#A1B2C3FF"\/><\/basematerials>/);
    expect(model).toMatch(/<object id="2" type="model" pid="1" pindex="0"/);
    expect(model).toContain("箱 &lt;1&gt; &amp; &quot;2&quot;");
    expect(model).not.toMatch(/BambuStudio/i);
  });
});
