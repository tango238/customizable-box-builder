import { useEffect, useRef, useState } from "react";
import type { Model, Status } from "./state";
import { Viewer, type View } from "./viewer";

const VIEWS: { view: View; label: string }[] = [
  { view: "iso", label: "斜め" },
  { view: "front", label: "正面" },
  { view: "top", label: "上" },
  { view: "bottom", label: "下" },
];

export function Preview({ model, color, status, onRetry }: { model: Model | null; color: string; status: Status; onRetry(): void }) {
  const host = useRef<HTMLDivElement>(null);
  const viewer = useRef<Viewer | null>(null);
  const [webgl, setWebgl] = useState(true);

  useEffect(() => {
    let v: Viewer;
    try {
      v = new Viewer(host.current!);
    } catch {
      setWebgl(false);
      return;
    }
    viewer.current = v;
    const dark = matchMedia("(prefers-color-scheme: dark)");
    const onScheme = () => v.setTheme(dark.matches);
    onScheme();
    dark.addEventListener("change", onScheme);
    return () => {
      dark.removeEventListener("change", onScheme);
      v.dispose();
      viewer.current = null;
    };
  }, []);
  useEffect(() => viewer.current?.setModel(model), [model]);
  useEffect(() => viewer.current?.setColor(color), [color]);

  const stale = status.kind === "invalid" || status.kind === "buildFailed";
  const busy = status.kind === "building" || status.kind === "engineLoading";

  return (
    <div className="preview">
      <div ref={host} className={stale ? "canvas-host is-stale" : "canvas-host"} />
      {!webgl && (
        <p className="preview-message">
          このブラウザでは 3D 表示を使えません。
          <br />
          ダウンロードはできます。
        </p>
      )}
      <p className="busy" role="status">
        {busy && (status.kind === "engineLoading" ? "計算の準備をしています" : "計算中")}
      </p>
      {status.kind === "invalid" && <p className="preview-message">設定にエラーがあるため、プレビューは更新されていません</p>}
      {status.kind === "engineFailed" && (
        <div className="preview-message" role="alert">
          <p>形状を計算する部品を読み込めませんでした。</p>
          <p className="detail">{status.message}</p>
          <button type="button" className="button" onClick={onRetry}>
            もう一度読み込む
          </button>
        </div>
      )}
      {status.kind === "buildFailed" && (
        <div className="preview-message" role="alert">
          <p>この設定では形状を作れませんでした。</p>
          <p className="detail">{status.message}</p>
          <button type="button" className="button" onClick={onRetry}>
            もう一度試す
          </button>
        </div>
      )}
      {webgl && (
        <div className="views" role="group" aria-label="視点">
          {VIEWS.map(({ view, label }) => (
            <button key={view} type="button" disabled={!model} onClick={() => viewer.current?.setView(view)}>
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
