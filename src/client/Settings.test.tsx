// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useReducer } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { deriveLayout } from "../core/layout";
import { DEFAULT_PARAMS, type BoxParams } from "../core/params";
import { Settings } from "./Settings";
import { collectIssues, initialState, reducer } from "./state";

afterEach(cleanup);

/** 画面と同じつなぎ方で、設定だけを出す。 */
function Harness({ params, onParams }: { params: BoxParams; onParams(p: BoxParams): void }) {
  const [state, dispatch] = useReducer(reducer, initialState({ params, issues: [] }));
  onParams(state.params);
  const issues = collectIssues(state.params, state.urlIssues);
  return <Settings params={state.params} layout={deriveLayout(state.params)} issuesFor={(field) => issues.filter((i) => i.field === field)} dispatch={dispatch} />;
}

function show(patch: Partial<BoxParams>) {
  let current = DEFAULT_PARAMS;
  render(<Harness params={{ ...DEFAULT_PARAMS, ...patch }} onParams={(p) => (current = p)} />);
  return { params: () => current };
}

const field = (label = "底の角 R") => screen.getByLabelText(label) as HTMLInputElement;
const slider = (label = "底の角 R") => screen.getByLabelText(`${label} (スライダー)`) as HTMLInputElement;
const described = (label = "底の角 R") =>
  field(label)
    .getAttribute("aria-describedby")!
    .split(" ")
    .map((id) => document.getElementById(id)!.textContent)
    .join(" ");

describe("補助ノズル", () => {
  const toggle = () => screen.getByLabelText("補助ノズルを使う(サポート材など)") as HTMLInputElement;
  const hint = "上限が 235 × 256 × 256 mm になります。";

  it("「高さ」のすぐ下にあり、初期値はオフ", () => {
    show({});
    const fields = [...document.querySelectorAll(".field")];
    const height = fields.findIndex((f) => f.contains(field("高さ")));
    expect(fields[height + 1].contains(toggle())).toBe(true);
    expect(toggle().checked).toBe(false);
    expect(screen.queryByText(hint)).toBeNull();
  });

  it("オンにすると上限が変わる。大きすぎる箱の値は縮めず、エラーだけを出す", () => {
    const { params } = show({ width: 256, depth: 256, height: 260 });
    expect(field("横幅").getAttribute("aria-invalid")).toBeNull();
    expect(slider("横幅").max).toBe("256");

    fireEvent.click(toggle());
    expect(params()).toMatchObject({ auxNozzle: true, width: 256, depth: 256, height: 260 });
    expect(screen.getByText(hint)).toBeTruthy();
    for (const label of ["横幅", "奥行き"]) {
      expect(field(label).value).toBe("256");
      expect(field(label).getAttribute("aria-invalid")).toBe("true");
      expect(slider(label).max).toBe("235");
      expect(described(label)).toContain("補助ノズルを使うと、幅と奥行きの短い方は 235 mm まで");
    }
    expect(field("高さ").getAttribute("aria-invalid")).toBe("true");
    expect(slider("高さ").max).toBe("256");
    expect(described("高さ")).toContain("高さは 20〜256 mm にしてください");

    fireEvent.click(toggle());
    expect(params()).toMatchObject({ auxNozzle: false, width: 256, depth: 256, height: 260 });
    expect(field("横幅").getAttribute("aria-invalid")).toBeNull();
    expect(field("高さ").getAttribute("aria-invalid")).toBeNull();
    expect(screen.queryByText(hint)).toBeNull();
  });

  it("もう一方の辺が 235 mm 以下なら、長い方の辺は 256 mm まで入れられる", () => {
    show({ auxNozzle: true, width: 256, depth: 235 });
    expect(slider("横幅").max).toBe("256");
    expect(slider("奥行き").max).toBe("235");
    expect(field("横幅").getAttribute("aria-invalid")).toBeNull();
    expect(field("奥行き").getAttribute("aria-invalid")).toBeNull();
  });
});

describe("底の角 R", () => {
  it("「角 R」のすぐ下にある", () => {
    show({});
    const labels = [...document.querySelectorAll(".number-field label")].map((l) => l.textContent);
    expect(labels[labels.indexOf("角 R") + 1]).toBe("底の角 R");
  });

  it("欄とスライダーで変えられる。範囲外の値は残してエラーを出す", () => {
    const { params } = show({});
    fireEvent.change(field(), { target: { value: "4.5" } });
    expect(params().bottomRadius).toBe(4.5);
    fireEvent.change(slider(), { target: { value: "12" } });
    expect(params().bottomRadius).toBe(12);
    expect(field().value).toBe("12");

    fireEvent.change(field(), { target: { value: "21" } });
    expect(params().bottomRadius).toBe(21);
    expect(field().getAttribute("aria-invalid")).toBe("true");
    expect(described()).toContain("底の角 R は 0〜20 mm にしてください");
  });

  it("上限は短辺の 1/3 を 0.5 mm 刻みに切り下げた値", () => {
    show({ depth: 40 });
    expect(described()).toContain("0〜13 mm");
    expect(slider().max).toBe("13");
    expect(slider().step).toBe("0.5");
  });

  it("スタック可の間は理由を示して無効にし、値は残す", () => {
    const { params } = show({ bottomRadius: 6 });
    expect(field().disabled).toBe(false);

    const stackable = screen.getByLabelText("積み重ねられるようにする");
    fireEvent.click(stackable);
    expect(field().disabled).toBe(true);
    expect(slider().disabled).toBe(true);
    expect(field().value).toBe("6");
    expect(params().bottomRadius).toBe(6);
    expect(described()).toContain("スタックとは同時に使えません");

    fireEvent.click(stackable);
    expect(field().disabled).toBe(false);
    expect(params().bottomRadius).toBe(6);
  });
});
