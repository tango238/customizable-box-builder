import { useEffect, useRef, useState } from "react";
import type { Issue, LayoutSummary } from "../core/api";
import type { BoxParams } from "../core/params";
import { estimateGrams } from "../core/weight";
import { baseName, exportFile, saveBlob, type Format } from "./download";
import { focusField, formatNumber } from "./fields";
import type { Model, Status } from "./state";

const mm = (v: number) => (Number.isFinite(v) ? formatNumber(Math.round(v * 10) / 10) : "—");
const dims = (...vs: number[]) => vs.map(mm).join(" × ");

const STATUS_TEXT: Partial<Record<Status["kind"], string>> = {
  building: "形状を計算しています",
  engineLoading: "計算の準備をしています",
  engineFailed: "形状を計算する部品を読み込めませんでした",
  buildFailed: "この設定では形状を作れませんでした",
};

interface Props {
  params: BoxParams;
  layout: LayoutSummary;
  status: Status;
  /** 最後に作れた形状。重さは作り直している間もこれで出す。 */
  model: Model | null;
  issues: Issue[];
}

export function Output({ params, layout, status, model, issues }: Props) {
  const [exporting, setExporting] = useState<Format | null>(null);
  const [exportError, setExportError] = useState(false);
  const job = useRef<{ cancel(): void } | null>(null);

  // 書き出し中に設定が変わったら止める。古い形状のファイルは渡さない。
  const paramsKey = JSON.stringify(params);
  useEffect(
    () => () => {
      job.current?.cancel();
      job.current = null;
      setExporting(null);
    },
    [paramsKey],
  );

  const download = (format: Format) => {
    if (status.kind !== "ready") return;
    const name = `${baseName(params)}.${format}`;
    const j = exportFile(format, status.model.mesh, params);
    job.current = j;
    setExporting(format);
    setExportError(false);
    j.done.then(
      (blob) => {
        if (job.current !== j) return;
        job.current = null;
        setExporting(null);
        saveBlob(blob, name);
      },
      () => {
        if (job.current !== j) return;
        job.current = null;
        setExporting(null);
        setExportError(true);
      },
    );
  };

  const errors = issues.filter((i) => i.severity === "error");
  const warnings = issues.filter((i) => i.severity === "warning");
  const canDownload = status.kind === "ready" && exporting === null;
  const grams = model && status.kind !== "invalid" ? estimateGrams(model.mesh.volume, params.material) : NaN;
  const current = status.kind === "ready";

  return (
    <div className="output">
      <dl className="summary">
        <div>
          <dt>外寸</dt>
          <dd>{dims(params.width, params.depth, params.height)} mm</dd>
        </div>
        <div>
          <dt>内寸</dt>
          <dd>{dims(layout.inner.width, layout.inner.depth, layout.inner.height)} mm</dd>
        </div>
        {layout.innerAtFloor && (
          <div>
            <dt>足元の内寸</dt>
            <dd>{dims(layout.innerAtFloor.width, layout.innerAtFloor.depth)} mm</dd>
          </div>
        )}
        {layout.stack && (
          <div>
            <dt>積んだとき</dt>
            <dd>1 段ごとに {mm(layout.stack.pitch)} mm 高くなる</dd>
          </div>
        )}
        <div>
          <dt>重さ</dt>
          <dd className={current ? undefined : "pending"}>
            約 {Number.isFinite(grams) ? Math.round(grams) : "—"} g<span className="muted">({params.material})</span>
          </dd>
        </div>
      </dl>
      <p className="note">重さは中まで詰まっているとした概算です。壁が厚いと実際より重く出ます。</p>

      <div className="downloads">
        <div className="download-buttons">
          <button type="button" className="button primary" disabled={!canDownload} aria-busy={exporting === "3mf"} onClick={() => download("3mf")}>
            {exporting === "3mf" ? "3MF を作成中" : "3MF をダウンロード"}
          </button>
          <button type="button" className="button" disabled={!canDownload} aria-busy={exporting === "stl"} onClick={() => download("stl")}>
            {exporting === "stl" ? "STL を作成中" : "STL をダウンロード"}
          </button>
        </div>
        <p className="note">Bambu Studio では、どちらも mm 単位のまま開けます。3MF には色も入ります。</p>
        <p className="download-status" role="status">
          {exportError ? "ファイルを作れませんでした。もう一度お試しください。" : (STATUS_TEXT[status.kind] ?? "")}
        </p>
        {errors.length > 0 && (
          <div className="blockers">
            <p>次の設定を直すとダウンロードできます。</p>
            <IssueLinks issues={errors} />
          </div>
        )}
        {warnings.length > 0 && (
          <div className="cautions">
            <p>注意</p>
            <IssueLinks issues={warnings} />
          </div>
        )}
      </div>
    </div>
  );
}

function IssueLinks({ issues }: { issues: Issue[] }) {
  return (
    <ul>
      {issues.map((issue, i) => (
        <li key={i}>
          <button type="button" className="link" onClick={() => focusField(issue.field)}>
            {issue.message}
          </button>
        </li>
      ))}
    </ul>
  );
}
