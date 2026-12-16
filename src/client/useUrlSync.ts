import { useEffect, useRef } from "react";
import type { DecodedUrl } from "../core/api";
import type { BoxParams } from "../core/params";
import { decodeParams, encodeParams } from "../core/url";

/** ブラウザは replaceState の回数を制限するので、操作が落ち着いてから書く。 */
const DEBOUNCE_MS = 200;

const urlFor = (params: BoxParams) => {
  const search = encodeParams(params);
  return `${location.pathname}${search && !search.startsWith("?") ? "?" : ""}${search}${location.hash}`;
};

/**
 * params を URL に写す。URL から読んだ params (初期値・戻る) はそのまま残し、壊れた URL を勝手に書き換えない。
 * flush は待っている書き込みをすぐ行う。push は新しい履歴として積む (初期値に戻すとき、戻るで元に戻せるように)。
 */
export function useUrlSync(params: BoxParams, onLoad: (decoded: DecodedUrl) => void) {
  const loaded = useRef(params);
  const latest = useRef(params);
  const timer = useRef<number | undefined>(undefined);
  latest.current = params;

  const write = () => {
    clearTimeout(timer.current);
    timer.current = undefined;
    if (latest.current === loaded.current) return;
    const url = urlFor(latest.current);
    if (url !== `${location.pathname}${location.search}${location.hash}`) history.replaceState(history.state, "", url);
  };

  useEffect(() => {
    if (params === loaded.current) return;
    timer.current = window.setTimeout(write, DEBOUNCE_MS);
    return () => clearTimeout(timer.current);
  }, [params]);

  const onLoadRef = useRef(onLoad);
  onLoadRef.current = onLoad;
  useEffect(() => {
    const onPop = () => {
      const decoded = decodeParams(location.search);
      loaded.current = decoded.params;
      onLoadRef.current(decoded);
    };
    addEventListener("popstate", onPop);
    return () => removeEventListener("popstate", onPop);
  }, []);

  return {
    flush: write,
    push(next: BoxParams) {
      write();
      history.pushState(null, "", urlFor(next));
      loaded.current = next;
    },
  };
}
