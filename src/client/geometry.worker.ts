// 形状計算の Worker。manifold-3d の WASM を読み込み、依頼された params の形状と稜線を返す。
import Module from "manifold-3d";
import wasmUrl from "manifold-3d/manifold.wasm?url";
import type { BoxMesh } from "../core/api";
import type { BoxParams } from "../core/params";
import { buildBox } from "../core/solid";
import { featureEdges } from "./edges";

export interface BuildRequest {
  key: string;
  params: BoxParams;
}

export type GeometryResponse =
  | { type: "ready" }
  | { type: "failed"; message: string }
  | { type: "built"; key: string; mesh: BoxMesh; edges: Float32Array }
  | { type: "buildFailed"; key: string; message: string };

const EDGE_ANGLE = 25;

const post = (msg: GeometryResponse, transfer: Transferable[] = []) => self.postMessage(msg, { transfer });

const wasm = Module({ locateFile: () => wasmUrl }).then((m) => {
  m.setup();
  return m;
});
wasm.then(
  () => post({ type: "ready" }),
  (e: unknown) => post({ type: "failed", message: String(e) }),
);

self.onmessage = async (e: MessageEvent<BuildRequest>) => {
  const { key, params } = e.data;
  const m = await wasm;
  try {
    const mesh = buildBox(m, params);
    const edges = featureEdges(mesh.positions, mesh.indices, EDGE_ANGLE);
    post({ type: "built", key, mesh, edges }, [mesh.positions.buffer, mesh.indices.buffer, edges.buffer]);
  } catch (err) {
    post({ type: "buildFailed", key, message: err instanceof Error ? err.message : String(err) });
  }
};
