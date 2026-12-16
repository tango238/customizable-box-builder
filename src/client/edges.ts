/**
 * 隣り合う 2 つの三角形が thresholdDeg より大きく折れる辺を返す。曲面を細かく分けた辺は拾わない。
 * 頂点が共有された閉じたメッシュを前提にする。結果は線分の両端の xyz を並べたもの。
 */
export function featureEdges(positions: Float32Array, indices: Uint32Array, thresholdDeg: number): Float32Array {
  const triCount = indices.length / 3;
  const normals = new Float64Array(indices.length);
  for (let t = 0; t < triCount; t++) {
    const a = indices[3 * t] * 3, b = indices[3 * t + 1] * 3, c = indices[3 * t + 2] * 3;
    const ux = positions[b] - positions[a], uy = positions[b + 1] - positions[a + 1], uz = positions[b + 2] - positions[a + 2];
    const vx = positions[c] - positions[a], vy = positions[c + 1] - positions[a + 1], vz = positions[c + 2] - positions[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    normals[3 * t] = nx / len;
    normals[3 * t + 1] = ny / len;
    normals[3 * t + 2] = nz / len;
  }

  const cos = Math.cos((thresholdDeg * Math.PI) / 180);
  const vertexCount = positions.length / 3;
  const open = new Map<number, number>();
  const out: number[] = [];
  for (let t = 0; t < triCount; t++) {
    for (let e = 0; e < 3; e++) {
      const i = indices[3 * t + e], j = indices[3 * t + ((e + 1) % 3)];
      const key = Math.min(i, j) * vertexCount + Math.max(i, j);
      const other = open.get(key);
      if (other === undefined) {
        open.set(key, t);
        continue;
      }
      open.delete(key);
      const dot = normals[3 * t] * normals[3 * other] + normals[3 * t + 1] * normals[3 * other + 1] + normals[3 * t + 2] * normals[3 * other + 2];
      if (dot < cos) out.push(positions[3 * i], positions[3 * i + 1], positions[3 * i + 2], positions[3 * j], positions[3 * j + 1], positions[3 * j + 2]);
    }
  }
  return new Float32Array(out);
}
