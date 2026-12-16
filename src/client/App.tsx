import { useCallback, useEffect, useMemo, useReducer, useState } from "react";
import type { DecodedUrl, FieldId, Issue } from "../core/api";
import { deriveLayout } from "../core/layout";
import { DEFAULT_PARAMS } from "../core/params";
import { decodeParams } from "../core/url";
import { Output } from "./Output";
import { Preview } from "./Preview";
import { Settings } from "./Settings";
import { collectIssues, initialState, reducer, statusOf } from "./state";
import { useGeometry } from "./useGeometry";
import { useUrlSync } from "./useUrlSync";

const NO_ISSUES: Issue[] = [];

export function App() {
  const [state, dispatch] = useReducer(reducer, null, () => initialState(decodeParams(location.search)));
  const { params } = state;
  const issues = useMemo(() => collectIssues(params, state.urlIssues), [params, state.urlIssues]);
  const layout = useMemo(() => deriveLayout(params), [params]);
  const status = statusOf(state, issues);
  const retry = useGeometry(params, status, dispatch);
  const load = useCallback((decoded: DecodedUrl) => dispatch({ type: "load", decoded }), []);
  const url = useUrlSync(params, load);
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (!notice) return;
    const id = setTimeout(() => setNotice(""), 5000);
    return () => clearTimeout(id);
  }, [notice]);

  const byField = useMemo(() => {
    const map = new Map<FieldId, Issue[]>();
    for (const issue of issues) map.set(issue.field, [...(map.get(issue.field) ?? []), issue]);
    return map;
  }, [issues]);
  const issuesFor = useCallback((field: FieldId) => byField.get(field) ?? NO_ISSUES, [byField]);

  const copyUrl = async () => {
    url.flush();
    try {
      await navigator.clipboard.writeText(location.href);
      setNotice("URL をコピーしました。");
    } catch {
      setNotice("コピーできませんでした。アドレスバーの URL をお使いください。");
    }
  };

  const reset = () => {
    url.push(DEFAULT_PARAMS);
    load({ params: DEFAULT_PARAMS, issues: [] });
    setNotice("初期値に戻しました。ブラウザの「戻る」で元の設定に戻せます。");
  };

  return (
    <div className="app">
      <header className="header">
        <h1>ボックスビルダー</h1>
        <p className="notice" role="status">
          {notice}
        </p>
        <div className="header-actions">
          <button type="button" className="button" onClick={copyUrl}>
            URL をコピー
          </button>
          <button type="button" className="button" onClick={reset}>
            初期値に戻す
          </button>
        </div>
      </header>
      <main className="layout">
        <Settings params={params} layout={layout} issuesFor={issuesFor} dispatch={dispatch} />
        <div className="stage">
          <Preview model={state.model} color={params.color} status={status} onRetry={retry} />
          <Output params={params} layout={layout} status={status} model={state.model} issues={issues} />
        </div>
      </main>
    </div>
  );
}
