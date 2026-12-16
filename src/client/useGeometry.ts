import { useEffect, useRef, type Dispatch } from "react";
import type { BoxParams } from "../core/params";
import { GeometryClient } from "./geometryClient";
import { geometryKey, type Action, type Status } from "./state";

/** 形状計算の Worker を動かす。状態が building のときだけ依頼する。戻り値は読み込み直し。 */
export function useGeometry(params: BoxParams, status: Status, dispatch: Dispatch<Action>): () => void {
  const client = useRef<GeometryClient | null>(null);

  useEffect(() => {
    const c = new GeometryClient(() => new Worker(new URL("./geometry.worker.ts", import.meta.url), { type: "module" }), {
      ready: () => dispatch({ type: "engineReady" }),
      failed: (message) => dispatch({ type: "engineFailed", message }),
      built: (model) => dispatch({ type: "built", model }),
      buildFailed: (key, message) => dispatch({ type: "buildFailed", key, message }),
    });
    client.current = c;
    c.start();
    return () => c.stop();
  }, [dispatch]);

  const key = status.kind === "building" ? geometryKey(params) : null;
  useEffect(() => {
    client.current?.request(key === null ? null : { key, params });
  }, [key, params]);

  return () => {
    dispatch({ type: "engineRetry" });
    client.current?.start();
  };
}
