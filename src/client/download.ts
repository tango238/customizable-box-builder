import type { BoxMesh } from "../core/api";
import type { BoxParams } from "../core/params";
import type { ExportRequest, Format } from "./export.worker";

export type { Format };

export const baseName = (p: BoxParams) => `box-${p.width}x${p.depth}x${p.height}`;

const MIME: Record<Format, string> = { "3mf": "model/3mf", stl: "model/stl" };

/** Worker でファイルを作る。cancel を呼ぶと Worker ごと止め、Promise は解決しない。 */
export function exportFile(format: Format, mesh: BoxMesh, params: BoxParams): { done: Promise<Blob>; cancel(): void } {
  const worker = new Worker(new URL("./export.worker.ts", import.meta.url), { type: "module" });
  const done = new Promise<Blob>((resolve, reject) => {
    worker.onmessage = (e: MessageEvent<Uint8Array<ArrayBuffer>>) => {
      worker.terminate();
      resolve(new Blob([e.data], { type: MIME[format] }));
    };
    worker.onerror = (e) => {
      worker.terminate();
      reject(new Error(e.message || "ファイルを作れませんでした"));
    };
  });
  const req: ExportRequest = { format, mesh, color: params.color, material: params.material, name: baseName(params) };
  worker.postMessage(req);
  return { done, cancel: () => worker.terminate() };
}

export function saveBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
