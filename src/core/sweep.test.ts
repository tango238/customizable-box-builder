// 有効な params を乱数で作り、書き出した STL が閉じた立体かを調べる。
// 件数は SWEEP_CASES、乱数の種は SWEEP_SEED で変えられる。
import Module from "manifold-3d";
import { expect, test } from "vitest";
import { deriveLayout } from "./layout";
import { checkMesh, parse3mf, parseStl } from "./meshcheck";
import { type BoxParams, BUILD_VOLUMES, DIVIDER_STEP, HANDLE_FACES, HANDLE_SHAPES, LIMITS, MATERIALS, PATTERN_KINDS, RADIUS_STEP, WALLS } from "./params";
import { buildBox } from "./solid";
import { toStl } from "./stl";
import { to3mf } from "./threemf";
import { validate } from "./validate";

const CASES = Number(process.env.SWEEP_CASES ?? 100);
const SEED = Number(process.env.SWEEP_SEED ?? 1);

const wasm = await Module();
wasm.setup();

/** mulberry32 */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function generator(random: () => number) {
  const pick = <T>(xs: readonly T[]) => xs[Math.floor(random() * xs.length)];
  /** 刻みに乗る [lo, hi] の値。3 割は端の値にして、面がちょうど重なる形を作る。 */
  const value = (lo: number, hi: number, step: number) => {
    const [a, b] = [Math.ceil(lo / step - 1e-9), Math.floor(hi / step + 1e-9)];
    if (b < a) return NaN;
    const r = random();
    const k = r < 0.15 ? a : r < 0.3 ? b : a + Math.floor(random() * (b - a + 1));
    return Math.round(k * step * 10) / 10;
  };
  const dividers = (inner: number, t: number): BoxParams["dividersX"] => {
    const r = random();
    if (r < 0.4) return { mode: "even", count: 0 };
    if (r < 0.7) return { mode: "even", count: Math.floor(random() * Math.min(LIMITS.dividerCount.max, (inner - 10) / (10 + t)) + 1) };
    const positions: number[] = [];
    let at = 0;
    for (let n = Math.floor(random() * 4) + 1; n > 0; n--) {
      const p = value(at + 10, Math.min(at + 60, inner - t - 10), DIVIDER_STEP);
      if (!(p >= at)) break;
      positions.push(p);
      at = p + t;
    }
    return { mode: "custom", positions };
  };

  return (): BoxParams => {
    const { long, height: top } = BUILD_VOLUMES.main;
    const [width, depth, height] = [value(LIMITS.width.min, long, 1), value(LIMITS.depth.min, long, 1), value(LIMITS.height.min, top, 1)];
    const wall = pick(WALLS);
    const radius = pick([0, 0.5, 1, wall, wall + 0.5, value(0, Math.min(width, depth) / 2, 0.5), Math.min(width, depth) / 2]);
    // 2 × 角 R − 壁厚では、内側の円弧の段 (cos 60° で寄せ (B + t) / 2) が角 R に重なることがある。
    const maxBottomRadius = Math.floor(Math.min(LIMITS.bottomRadius.max, height / 2, Math.min(width, depth) / 3) / RADIUS_STEP) * RADIUS_STEP;
    const bottomRadius = Math.min(pick([0, 0.5, wall, wall + 0.5, Math.max(2 * radius - wall, 0), value(0, maxBottomRadius, RADIUS_STEP), maxBottomRadius]), maxBottomRadius);
    const stackable = random() < 0.5;
    const params: BoxParams = {
      width,
      depth,
      height,
      auxNozzle: false,
      wall,
      radius,
      bottomRadius,
      dividersX: dividers(width - 2 * wall, wall),
      dividersY: dividers(depth - 2 * wall, wall),
      dividerHeight: null,
      handle: { enabled: false, shape: pick(HANDLE_SHAPES), faces: HANDLE_FACES.filter(() => random() < 0.5), width: 20, height: 10, top: 10 },
      pattern: {
        kind: random() < 0.25 ? "none" : pick(PATTERN_KINDS),
        size: value(5, 30, 1),
        gap: value(2, 10, 1),
        bottom: random() < 0.4,
      },
      stackable,
      color: "#808080",
      material: pick(MATERIALS),
    };
    const layout = deriveLayout(params);
    if (random() < 0.4) params.dividerHeight = value(5, layout.maxDividerHeight, DIVIDER_STEP);
    if (random() < 0.5) {
      const h = params.handle;
      h.enabled = true;
      if (h.faces.length === 0) h.faces = [pick(HANDLE_FACES)];
      const faceMax = Math.min(...h.faces.map((f) => (f === "left" || f === "right" ? depth : width))) - 2 * Math.max(radius, wall);
      h.width = value(20, Math.min(150, faceMax), 1);
      h.height = value(10, Math.min(60, height - layout.wallBase - 10), 1);
      h.top = value(10, height - layout.wallBase - h.height, 1);
    }
    return params;
  };
}

test(`${CASES} random valid boxes export as closed solids (seed ${SEED})`, { timeout: CASES * 10_000 }, () => {
  const random = rng(SEED);
  const next = generator(random);
  let built = 0;
  let tries = 0;
  const seen = { handle: 0, pattern: 0, bottom: 0, bottomRadius: 0, stackable: 0, dividers: 0, lowered: 0 };
  while (built < CASES) {
    tries++;
    const params = next();
    if (validate(params).some((i) => i.severity === "error")) continue;
    seen.handle += +params.handle.enabled;
    seen.pattern += +(params.pattern.kind !== "none");
    seen.bottom += +params.pattern.bottom;
    seen.bottomRadius += +(params.bottomRadius > 0 && !params.stackable);
    seen.stackable += +params.stackable;
    const l = deriveLayout(params);
    seen.dividers += +(l.dividerPositionsX.length + l.dividerPositionsY.length > 0);
    seen.lowered += +(l.dividerPositionsX.length + l.dividerPositionsY.length > 0 && params.dividerHeight !== null);
    const mesh = buildBox(wasm, params);
    const label = JSON.stringify(params);
    const r = checkMesh(parseStl(toStl(mesh)));
    expect({ label, badEdges: r.badEdges, degenerate: r.degenerate, components: r.components, finite: r.finite }).toEqual({
      label,
      badEdges: 0,
      degenerate: 0,
      components: 1,
      finite: true,
    });
    expect(r.min, label).toEqual([-params.width / 2, -params.depth / 2, 0]);
    expect(r.max, label).toEqual([params.width / 2, params.depth / 2, params.height]);
    expect(r.volume, label).toBeGreaterThan(0);
    // 3MF は時間がかかるので 10 件に 1 件。
    if (built % 10 === 0) {
      const m = parse3mf(to3mf(mesh, { color: params.color, material: params.material, name: "sweep" }));
      expect(m.uniqueVertices, label).toBe(true);
      expect(checkMesh(m).badEdges, label).toBe(0);
    }
    built++;
  }
  // 検査が空回りしていないこと: 生成した params の多くが有効で、どの機能も一定の割合で含まれる。
  expect(built / tries).toBeGreaterThan(0.3);
  for (const [feature, n] of Object.entries(seen)) expect(n / CASES, feature).toBeGreaterThan(0.1);
  console.log({ cases: CASES, seed: SEED, acceptance: +(built / tries).toFixed(2), ...seen });
});
