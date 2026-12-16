// テストと検査スクリプト用。書き出したファイルをスライサーと同じように読み、閉じた立体かを調べる。
import { strFromU8, unzipSync } from "fflate";

export interface Triangles {
  /** 頂点の座標 (float32 のまま)。 */
  positions: Float32Array;
  indices: Uint32Array;
}

export interface MeshReport {
  triangles: number;
  vertices: number;
  /** 向きのある辺が 1 回だけ、逆向きも 1 回だけ現れる、を満たさない辺の数。 */
  badEdges: number;
  /** 同じ頂点を 2 回使う三角形、または面積が 0 の三角形。 */
  degenerate: number;
  components: number;
  volume: number;
  min: [number, number, number];
  max: [number, number, number];
  finite: boolean;
}

export function parseStl(bytes: Uint8Array): Triangles {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = view.getUint32(80, true);
  if (bytes.byteLength !== 84 + count * 50) throw new Error(`STL size ${bytes.byteLength} != ${84 + count * 50}`);
  const positions = new Float32Array(count * 9);
  for (let t = 0; t < count; t++) {
    for (let k = 0; k < 9; k++) positions[t * 9 + k] = view.getFloat32(84 + t * 50 + 12 + k * 4, true);
  }
  return weld(positions, Uint32Array.from({ length: count * 3 }, (_, i) => i));
}

export interface Parsed3mf extends Triangles {
  model: string;
  /** 頂点の座標がすべて異なるか。異なれば、番号で結ぶ読み方と座標で結ぶ読み方が一致する。 */
  uniqueVertices: boolean;
}

export function parse3mf(bytes: Uint8Array): Parsed3mf {
  const files = unzipSync(bytes);
  const model = strFromU8(files["3D/3dmodel.model"]);
  const coords: number[] = [];
  for (const m of model.matchAll(/<vertex x="([^"]+)" y="([^"]+)" z="([^"]+)"\/>/g)) {
    coords.push(Math.fround(Number(m[1])), Math.fround(Number(m[2])), Math.fround(Number(m[3])));
  }
  const tris: number[] = [];
  for (const m of model.matchAll(/<triangle v1="(\d+)" v2="(\d+)" v3="(\d+)"\/>/g)) tris.push(+m[1], +m[2], +m[3]);
  const positions = Float32Array.from(coords);
  const welded = weld(positions, Uint32Array.from(tris));
  return { ...welded, model, uniqueVertices: welded.positions.length === positions.length };
}

/** 座標が同じ頂点を 1 つにまとめる。-0 と +0 は同じ。 */
export function weld(positions: Float32Array, indices: Uint32Array): Triangles {
  const map = new Map<string, number>();
  const out: number[] = [];
  const remap = new Uint32Array(positions.length / 3);
  for (let i = 0; i < positions.length / 3; i++) {
    const x = positions[i * 3] + 0;
    const y = positions[i * 3 + 1] + 0;
    const z = positions[i * 3 + 2] + 0;
    const key = `${x},${y},${z}`;
    let j = map.get(key);
    if (j === undefined) {
      j = out.length / 3;
      map.set(key, j);
      out.push(x, y, z);
    }
    remap[i] = j;
  }
  return { positions: Float32Array.from(out), indices: indices.map((i) => remap[i]) };
}

export function checkMesh({ positions: p, indices: t }: Triangles): MeshReport {
  const nv = p.length / 3;
  const nt = t.length / 3;
  const edges = new Map<number, number>();
  let degenerate = 0;
  let volume = 0;
  const parent = Int32Array.from({ length: nv }, (_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  for (let f = 0; f < nt; f++) {
    const a = t[f * 3];
    const b = t[f * 3 + 1];
    const c = t[f * 3 + 2];
    for (const [x, y] of [
      [a, b],
      [b, c],
      [c, a],
    ]) {
      edges.set(x * nv + y, (edges.get(x * nv + y) ?? 0) + 1);
      parent[find(x)] = find(y);
    }
    const [ax, ay, az] = [p[a * 3], p[a * 3 + 1], p[a * 3 + 2]];
    const [ux, uy, uz] = [p[b * 3] - ax, p[b * 3 + 1] - ay, p[b * 3 + 2] - az];
    const [vx, vy, vz] = [p[c * 3] - ax, p[c * 3 + 1] - ay, p[c * 3 + 2] - az];
    const cross = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    if (a === b || b === c || c === a || Math.hypot(...cross) === 0) degenerate++;
    volume += (ax * cross[0] + ay * cross[1] + az * cross[2]) / 6;
  }
  let badEdges = 0;
  for (const [key, n] of edges) {
    const x = Math.floor(key / nv);
    const y = key % nv;
    if (n !== 1 || edges.get(y * nv + x) !== 1) badEdges++;
  }
  const roots = new Set<number>();
  for (let i = 0; i < t.length; i++) roots.add(find(t[i]));
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  let finite = true;
  for (let i = 0; i < p.length; i++) {
    finite &&= Number.isFinite(p[i]);
    min[i % 3] = Math.min(min[i % 3], p[i]);
    max[i % 3] = Math.max(max[i % 3], p[i]);
  }
  return { triangles: nt, vertices: nv, badEdges, degenerate, components: roots.size, volume, min, max, finite };
}
