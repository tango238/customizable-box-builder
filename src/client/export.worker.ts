// ダウンロード用のファイルを作る Worker。60 万三角形の 3MF は圧縮に時間がかかるので、画面を止めないようにここで作る。
import type { BoxMesh } from "../core/api";
import type { Material } from "../core/params";
import { toStl } from "../core/stl";
import { to3mf } from "../core/threemf";

export type Format = "3mf" | "stl";

export interface ExportRequest {
  format: Format;
  mesh: BoxMesh;
  color: string;
  material: Material;
  name: string;
}

self.onmessage = (e: MessageEvent<ExportRequest>) => {
  const { format, mesh, color, material, name } = e.data;
  const bytes = format === "stl" ? toStl(mesh) : to3mf(mesh, { color, material, name });
  self.postMessage(bytes, { transfer: [bytes.buffer] });
};
