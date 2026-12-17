// 箱の立体。外形 − (内側 − 仕切り板) − 取手穴 − 柄の穴。
import type { Manifold, ManifoldToplevel, Mat4 } from "manifold-3d";
import type { BoxMesh } from "./api";
import { deriveLayout, type Layout, type Level } from "./layout";
import type { BoxParams } from "./params";
import {
  type Face,
  FACE_AXES,
  type FacePattern,
  handleOutline,
  holePolygons,
  placePattern,
  roundedRect,
  segmentsPerQuarter,
  type Vec2,
  type Vec3,
} from "./pattern";

/** 取手穴と柄の穴を壁の内面より奥まで切る量。仕切り板の端が穴の縁と線だけで接する形を避ける。 */
const OVERCUT = 0.05;
/** 穴を外面より外まで伸ばす量。 */
const OUTSIDE = 1;

/** error のない params だけを渡す。 */
export function buildBox(wasm: ManifoldToplevel, params: BoxParams): BoxMesh {
  const L = deriveLayout(params);
  const { Manifold } = wasm;
  const owned: Manifold[] = [];
  const own = (m: Manifold) => {
    owned.push(m);
    return m;
  };
  try {
    const n = segmentsPerQuarter(L.radius);
    const outer = loft(wasm, L, L.outerLevels, n, own);
    const cavity = loft(wasm, L, L.innerLevels, n, own);
    const slabs = dividerSlabs(L).map(([min, max]) => own(box(wasm, min, max)));
    const hollow = slabs.length > 0 ? own(Manifold.difference([cavity, ...slabs])) : cavity;
    const shell = own(outer.subtract(hollow));

    const cutters: Manifold[] = [];
    const h = L.handle;
    if (h) {
      const faces: Face[] = h.faces === "leftRight" ? ["left", "right"] : ["front", "back"];
      for (const face of faces) cutters.push(own(prism(wasm, L, face, [handleOutline(h)])));
    }
    const placed = placePattern(L, params.pattern);
    for (const [face, p] of Object.entries(placed) as [Face, FacePattern][]) {
      if (p.holes.length > 0) cutters.push(own(prism(wasm, L, face, holePolygons(p))));
    }
    // 穴はまとめて 1 回で引く。
    const solid = cutters.length > 0 ? own(Manifold.difference([shell, ...cutters])) : shell;
    const mesh = solid.getMesh();
    return weld(mesh.vertProperties, mesh.numProp, mesh.triVerts, solid.volume());
  } finally {
    for (const m of owned) m.delete();
  }
}

/**
 * 段を順に結んだ立体。全体が凸なら全段の凸包を 1 回で作る。底の角 R では段の間隔が 0.01 mm ほどになることがあり、
 * 薄い片の凸包は頂点が欠けて段差を残す。凸でない足の形は、隣り合う 2 段ごとの凸包をつなぐ。
 */
function loft(wasm: ManifoldToplevel, L: Layout, levels: Level[], n: number, own: (m: Manifold) => Manifold): Manifold {
  const ring = ({ z, d }: Level): Vec3[] =>
    roundedRect(L.width / 2 - d, L.depth / 2 - d, Math.max(L.radius - d, 0), n).map(([x, y]) => [x, y, z]);
  if (isConvex(levels)) return own(wasm.Manifold.hull(levels.flatMap(ring)));
  const pieces: Manifold[] = [];
  for (let i = 1; i < levels.length; i++) {
    pieces.push(own(wasm.Manifold.hull([...ring(levels[i - 1]), ...ring(levels[i])])));
  }
  return own(wasm.Manifold.union(pieces));
}

/** 上へ行くほど、寄せ量の減り方が緩くなるか。 */
function isConvex(levels: Level[]): boolean {
  const slopes = levels.slice(1).map((b, i) => (b.d - levels[i].d) / (b.z - levels[i].z));
  return slopes.every((s, i) => i === 0 || s >= slopes[i - 1] - 1e-9);
}

/** 内側から引く仕切り板の範囲。内側からはみ出す分は何も削らない。 */
function dividerSlabs(L: Layout): [Vec3, Vec3][] {
  const top = L.dividerTop;
  return [
    ...L.dividerXAt.map((x): [Vec3, Vec3] => [
      [x, -L.depth / 2 - OUTSIDE, -OUTSIDE],
      [x + L.wall, L.depth / 2 + OUTSIDE, top],
    ]),
    ...L.dividerYAt.map((y): [Vec3, Vec3] => [
      [-L.width / 2 - OUTSIDE, y, -OUTSIDE],
      [L.width / 2 + OUTSIDE, y + L.wall, top],
    ]),
  ];
}

/** 頂点の座標を入力どおりに保つ直方体。 */
function box(wasm: ManifoldToplevel, [x0, y0, z0]: Vec3, [x1, y1, z1]: Vec3): Manifold {
  const pts: Vec3[] = [];
  for (const x of [x0, x1]) for (const y of [y0, y1]) for (const z of [z0, z1]) pts.push([x, y, z]);
  return wasm.Manifold.hull(pts);
}

/** 面の (u, v) の多角形を、壁の内面の少し奥から外面の外まで伸ばした柱。回転は 90° 単位の置換だけ。 */
function prism(wasm: ManifoldToplevel, L: Layout, face: Face, polys: Vec2[][]): Manifold {
  const { u, v, n } = FACE_AXES[face];
  // half は箱の中心から外面までの距離 (n の向き)。底の外面は z = 0。
  const half = face === "floor" ? 0 : n[0] !== 0 ? L.width / 2 : L.depth / 2;
  // 原点は壁の内面から OVERCUT だけ内側。そこから外向き n に伸ばす。
  const o = half - L.wall - OVERCUT;
  const origin = n.map((c) => c * o) as Vec3;
  const m: Mat4 = [...u, 0, ...v, 0, ...n, 0, ...origin, 1] as Mat4;
  return wasm.Manifold.extrude(polys, L.wall + OVERCUT + OUTSIDE).transform(m);
}

/**
 * float32 の座標が同じ頂点を 1 つにまとめる。スライサーは STL をこの形で読むので、
 * 3MF の頂点の共有も同じにしておく。
 */
function weld(props: Float32Array, numProp: number, tris: Uint32Array, volume: number): BoxMesh {
  const count = props.length / numProp;
  const bits = new Uint32Array(props.buffer, props.byteOffset, props.length);
  const size = 1 << Math.ceil(Math.log2(count * 2 + 1));
  const table = new Int32Array(size).fill(-1);
  const remap = new Uint32Array(count);
  const out = new Uint32Array(count * 3);
  let unique = 0;
  for (let i = 0; i < count; i++) {
    // -0 と +0 は同じ座標として扱う。
    const a = bits[i * numProp] === 0x80000000 ? 0 : bits[i * numProp];
    const b = bits[i * numProp + 1] === 0x80000000 ? 0 : bits[i * numProp + 1];
    const c = bits[i * numProp + 2] === 0x80000000 ? 0 : bits[i * numProp + 2];
    let slot = (Math.imul(a, 73856093) ^ Math.imul(b, 19349663) ^ Math.imul(c, 83492791)) & (size - 1);
    for (;;) {
      const j = table[slot];
      if (j === -1) {
        table[slot] = unique;
        out[unique * 3] = a;
        out[unique * 3 + 1] = b;
        out[unique * 3 + 2] = c;
        remap[i] = unique++;
        break;
      }
      if (out[j * 3] === a && out[j * 3 + 1] === b && out[j * 3 + 2] === c) {
        remap[i] = j;
        break;
      }
      slot = (slot + 1) & (size - 1);
    }
  }
  const indices = new Uint32Array(tris.length);
  for (let i = 0; i < tris.length; i++) indices[i] = remap[tris[i]];
  return { positions: new Float32Array(out.buffer.slice(0, unique * 12)), indices, volume };
}
