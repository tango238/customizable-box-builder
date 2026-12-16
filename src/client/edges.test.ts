import { describe, expect, it } from "vitest";
import { featureEdges } from "./edges";

// 1 辺 1 の立方体。頂点番号は x + 2y + 4z、三角形は外から見て反時計回り。
const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0, 0, 0, 1, 1, 0, 1, 0, 1, 1, 1, 1, 1]);
const indices = new Uint32Array([
  0, 2, 3, 0, 3, 1, // 底
  4, 5, 7, 4, 7, 6, // 上
  0, 1, 5, 0, 5, 4, // 手前
  2, 6, 7, 2, 7, 3, // 奥
  0, 4, 6, 0, 6, 2, // 左
  1, 3, 7, 1, 7, 5, // 右
]);

const segments = (edges: Float32Array) => {
  const out: string[] = [];
  for (let i = 0; i < edges.length; i += 6) {
    const a = [...edges.slice(i, i + 3)].join(",");
    const b = [...edges.slice(i + 3, i + 6)].join(",");
    out.push([a, b].sort().join(" "));
  }
  return out.sort();
};

describe("featureEdges", () => {
  it("立方体の 12 本の辺だけを返し、面の対角線は返さない", () => {
    const edges = segments(featureEdges(positions, indices, 25));
    expect(edges).toHaveLength(12);
    for (const e of edges) {
      const [a, b] = e.split(" ").map((p) => p.split(",").map(Number));
      const differing = a.filter((v, i) => v !== b[i]).length;
      expect(differing).toBe(1);
    }
  });

  it("しきい値より緩い折れ目は返さない", () => {
    expect(featureEdges(positions, indices, 95)).toHaveLength(0);
  });
});
