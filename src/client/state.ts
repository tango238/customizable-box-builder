import type { BoxMesh, DecodedUrl, FieldId, Issue } from "../core/api";
import { deriveLayout } from "../core/layout";
import { DIVIDER_STEP, type BoxParams } from "../core/params";
import { validate } from "../core/validate";

export type Axis = "X" | "Y";

export type ParamsPatch = Partial<Omit<BoxParams, "handle" | "pattern">> & {
  handle?: Partial<BoxParams["handle"]>;
  pattern?: Partial<BoxParams["pattern"]>;
};

/** Worker が作った形状。key は作ったときの geometryKey。edges は稜線 (線分の両端の xyz を並べたもの)。 */
export interface Model {
  key: string;
  mesh: BoxMesh;
  edges: Float32Array;
}

export type Engine = { status: "loading" } | { status: "ready" } | { status: "failed"; message: string };

export interface State {
  params: BoxParams;
  /** decodeParams が読めなかった欄。その欄を操作するまで error として残す。 */
  urlIssues: Issue[];
  engine: Engine;
  /** 最後に作れた形状。いまの params と一致するとは限らない。 */
  model: Model | null;
  /** 形状を作れなかった params。同じ key を何度も依頼しないため。 */
  failure: { key: string; message: string } | null;
}

export type Action =
  | { type: "edit"; field: FieldId; patch: ParamsPatch }
  | { type: "dividerCount"; axis: Axis; count: number }
  | { type: "dividerPosition"; axis: Axis; index: number; value: number }
  | { type: "dividersEven"; axis: Axis }
  | { type: "load"; decoded: DecodedUrl }
  | { type: "engineReady" }
  | { type: "engineFailed"; message: string }
  | { type: "engineRetry" }
  | { type: "built"; model: Model }
  | { type: "buildFailed"; key: string; message: string };

export function initialState(decoded: DecodedUrl): State {
  return { params: decoded.params, urlIssues: decoded.issues, engine: { status: "loading" }, model: null, failure: null };
}

export const dividerField = (axis: Axis) => (axis === "X" ? "dividersX" : "dividersY");

export function reducer(state: State, action: Action): State {
  switch (action.type) {
    case "edit": {
      const { handle, pattern, ...rest } = action.patch;
      const p = state.params;
      const params = {
        ...p,
        ...rest,
        handle: handle ? { ...p.handle, ...handle } : p.handle,
        pattern: pattern ? { ...p.pattern, ...pattern } : p.pattern,
      };
      return touch(state, action.field, params);
    }
    case "dividerCount": {
      const field = dividerField(action.axis);
      return touch(state, field, { ...state.params, [field]: { mode: "even", count: action.count } });
    }
    case "dividerPosition": {
      const field = dividerField(action.axis);
      const positions = dividerPositions(state.params, action.axis).map((v, i) => (i === action.index ? action.value : v));
      return touch(state, field, { ...state.params, [field]: { mode: "custom", positions } });
    }
    case "dividersEven": {
      const field = dividerField(action.axis);
      const count = dividerPositions(state.params, action.axis).length;
      return touch(state, field, { ...state.params, [field]: { mode: "even", count } });
    }
    case "load":
      return { ...state, params: action.decoded.params, urlIssues: action.decoded.issues };
    case "engineReady":
      return state.engine.status === "ready" ? state : { ...state, engine: { status: "ready" } };
    case "engineFailed":
      return { ...state, engine: { status: "failed", message: action.message } };
    case "engineRetry":
      return { ...state, engine: { status: "loading" }, failure: null };
    case "built":
      return { ...state, model: action.model };
    case "buildFailed":
      return { ...state, failure: { key: action.key, message: action.message } };
  }
}

/** 欄を操作したら、その欄の URL の問題は消す (同じ値を選び直しても消す)。 */
function touch(state: State, field: FieldId, params: BoxParams): State {
  return { ...state, params, urlIssues: state.urlIssues.filter((i) => i.field !== field) };
}

/** 板ごとの位置。等間隔なら計算した値を 0.1 mm に丸める。手入力に切り替えるときの初期値になる。 */
export function dividerPositions(params: BoxParams, axis: Axis): number[] {
  const layout = params[dividerField(axis)];
  if (layout.mode === "custom") return layout.positions;
  const computed = deriveLayout(params)[axis === "X" ? "dividerPositionsX" : "dividerPositionsY"];
  const inv = Math.round(1 / DIVIDER_STEP);
  return computed.map((v) => Math.round(v * inv) / inv);
}

/** 形状に効く値だけの key。色と素材を変えても形状は作り直さない。 */
export function geometryKey(params: BoxParams): string {
  return JSON.stringify({ ...params, color: undefined, material: undefined });
}

export function collectIssues(params: BoxParams, urlIssues: Issue[]): Issue[] {
  return [...urlIssues, ...validate(params)];
}

export type Status =
  | { kind: "engineFailed"; message: string }
  | { kind: "invalid" }
  | { kind: "ready"; model: Model }
  | { kind: "buildFailed"; message: string }
  | { kind: "engineLoading" }
  | { kind: "building" };

/** プレビューとダウンロードの状態。ダウンロードできるのは ready だけ。 */
export function statusOf(state: State, issues: Issue[]): Status {
  if (state.engine.status === "failed") return { kind: "engineFailed", message: state.engine.message };
  if (issues.some((i) => i.severity === "error")) return { kind: "invalid" };
  const key = geometryKey(state.params);
  if (state.model?.key === key) return { kind: "ready", model: state.model };
  if (state.failure?.key === key) return { kind: "buildFailed", message: state.failure.message };
  if (state.engine.status === "loading") return { kind: "engineLoading" };
  return { kind: "building" };
}
