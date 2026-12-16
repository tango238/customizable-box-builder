import { describe, expect, it } from "vitest";
import { DEFAULT_PARAMS, type BoxParams } from "../core/params";
import { collectIssues, geometryKey, initialState, reducer, statusOf, type Action, type State } from "./state";

const mesh = { positions: new Float32Array(), indices: new Uint32Array(), volume: 1000 };
const builtFor = (params: BoxParams): Action => ({ type: "built", model: { key: geometryKey(params), mesh, edges: new Float32Array() } });
const status = (s: State) => statusOf(s, collectIssues(s.params, s.urlIssues)).kind;
const run = (s: State, ...actions: Action[]) => actions.reduce(reducer, s);

/** WASM の準備ができ、初期値の形状まで作れた状態。 */
const ready = () => run(initialState({ params: DEFAULT_PARAMS, issues: [] }), { type: "engineReady" }, builtFor(DEFAULT_PARAMS));

describe("仕切り板", () => {
  // 初期値の横幅 150・壁 2 なら内寸 146。板 2 枚 (厚さ 2) の等間隔は 1 枚目 47.33…、2 枚目 96.66…。
  const twoPlates = () => run(ready(), { type: "dividerCount", axis: "X", count: 2 });

  it("1 枚の位置を変えると手入力になり、ほかの板は今の位置を 0.1 mm に丸めた値になる", () => {
    const s = run(twoPlates(), { type: "dividerPosition", axis: "X", index: 0, value: 40 });
    expect(s.params.dividersX).toEqual({ mode: "custom", positions: [40, 96.7] });
  });

  it("手入力の値は打ったまま残す", () => {
    const s = run(twoPlates(), { type: "dividerPosition", axis: "X", index: 1, value: 999 }, { type: "dividerPosition", axis: "X", index: 0, value: NaN });
    expect(s.params.dividersX).toEqual({ mode: "custom", positions: [NaN, 999] });
  });

  it("枚数を変えると等間隔に戻る。「等間隔に戻す」は枚数を保つ", () => {
    const custom = run(twoPlates(), { type: "dividerPosition", axis: "X", index: 0, value: 40 });
    expect(run(custom, { type: "dividerCount", axis: "X", count: 3 }).params.dividersX).toEqual({ mode: "even", count: 3 });
    expect(run(custom, { type: "dividersEven", axis: "X" }).params.dividersX).toEqual({ mode: "even", count: 2 });
  });
});

describe("ダウンロードできるか", () => {
  it("作れた形状が今の設定と一致すればできる", () => {
    expect(status(ready())).toBe("ready");
  });

  it("エラーがあるとできない。警告だけならできる", () => {
    expect(status(run(ready(), { type: "edit", field: "width", patch: { width: NaN } }))).toBe("invalid");

    const tall = { ...DEFAULT_PARAMS, height: 258 };
    const warned = run(ready(), { type: "edit", field: "height", patch: { height: 258 } }, builtFor(tall));
    expect(collectIssues(warned.params, warned.urlIssues).map((i) => i.severity)).toContain("warning");
    expect(status(warned)).toBe("ready");
  });

  it("設定を変えたら、新しい形状ができるまではできない。遅れて届いた古い形状でもできない", () => {
    const edited = run(ready(), { type: "edit", field: "width", patch: { width: 120 } });
    expect(status(edited)).toBe("building");

    const late = run(edited, builtFor(DEFAULT_PARAMS));
    expect(status(late)).toBe("building");
    expect(status(run(late, builtFor({ ...DEFAULT_PARAMS, width: 120 })))).toBe("ready");
  });

  it("色と素材を変えても形状は作り直さない", () => {
    const s = run(ready(), { type: "edit", field: "color", patch: { color: "#1B1B1B" } }, { type: "edit", field: "material", patch: { material: "PETG" } });
    expect(status(s)).toBe("ready");
  });
});

describe("URL から読めなかった値", () => {
  const fromBrokenUrl = () =>
    run(
      initialState({ params: DEFAULT_PARAMS, issues: [{ severity: "error", field: "pattern", message: "柄を読めませんでした" }] }),
      { type: "engineReady" },
      builtFor(DEFAULT_PARAMS),
    );

  it("その欄を操作するまでエラーとして残り、ほかの欄を変えても消えない", () => {
    const s = run(fromBrokenUrl(), { type: "edit", field: "width", patch: { width: 120 } });
    expect(status(s)).toBe("invalid");
  });

  it("同じ値を選び直しただけでも消える", () => {
    const s = run(fromBrokenUrl(), { type: "edit", field: "pattern", patch: { pattern: { kind: "none" } } });
    expect(s.urlIssues).toEqual([]);
    expect(status(s)).toBe("ready");
  });
});
