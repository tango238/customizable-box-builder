// バイナリ STL。単位と色はない。mm の値をそのまま書く。
import type { BoxMesh } from "./api";

export function toStl(mesh: BoxMesh): Uint8Array {
  const { positions: p, indices } = mesh;
  const count = indices.length / 3;
  const bytes = new Uint8Array(84 + count * 50);
  // 先頭を "solid" にすると ASCII STL と誤読するソフトがある。
  bytes.set(new TextEncoder().encode("Box Builder binary STL, units: mm"));
  const view = new DataView(bytes.buffer);
  view.setUint32(80, count, true);
  let at = 84;
  for (let t = 0; t < count; t++) {
    const [a, b, c] = [indices[t * 3] * 3, indices[t * 3 + 1] * 3, indices[t * 3 + 2] * 3];
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    for (const v of [nx / len, ny / len, nz / len, p[a], p[a + 1], p[a + 2], p[b], p[b + 1], p[b + 2], p[c], p[c + 1], p[c + 2]]) {
      view.setFloat32(at, v, true);
      at += 4;
    }
    at += 2;
  }
  return bytes;
}
