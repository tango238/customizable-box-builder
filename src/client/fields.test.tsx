// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import type { Issue } from "../core/api";
import { NumberField } from "./fields";

afterEach(cleanup);

/** 値を親が持ち、範囲外なら問題を返す。画面と同じつなぎ方。 */
function Harness({ onValue }: { onValue(v: number): void }) {
  const [value, setValue] = useState(150);
  const issues: Issue[] = Number.isFinite(value) && value <= 256 ? [] : [{ severity: "error", field: "width", message: "横幅は 30〜256 mm にしてください" }];
  return (
    <NumberField
      field="width"
      label="横幅"
      value={value}
      onChange={(v) => {
        setValue(v);
        onValue(v);
      }}
      min={30}
      max={256}
      step={1}
      unit="mm"
      issues={issues}
    />
  );
}

describe("NumberField", () => {
  it("範囲外の値を直さずに渡し、問題を欄に結び付けて出す", () => {
    const values: number[] = [];
    render(<Harness onValue={(v) => values.push(v)} />);
    const input = screen.getByLabelText("横幅") as HTMLInputElement;

    fireEvent.change(input, { target: { value: "500" } });
    expect(values.at(-1)).toBe(500);
    expect(input.value).toBe("500");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    const described = input.getAttribute("aria-describedby")!.split(" ").map((id) => document.getElementById(id)?.textContent);
    expect(described.join(" ")).toContain("横幅は 30〜256 mm にしてください");
  });

  it("空にすると NaN を渡し、欄は空のまま。入力途中の小数点も消さない", () => {
    const values: number[] = [];
    render(<Harness onValue={(v) => values.push(v)} />);
    const input = screen.getByLabelText("横幅") as HTMLInputElement;

    fireEvent.change(input, { target: { value: "" } });
    expect(values.at(-1)).toBeNaN();
    expect(input.value).toBe("");

    fireEvent.change(input, { target: { value: "12." } });
    expect(values.at(-1)).toBe(12);
    expect(input.value).toBe("12.");
  });

  it("スライダーで変えた値は数値欄にも出る", () => {
    render(<Harness onValue={() => {}} />);
    const input = screen.getByLabelText("横幅") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "12." } });
    fireEvent.change(screen.getByLabelText("横幅 (スライダー)"), { target: { value: "200" } });
    expect(input.value).toBe("200");
  });
});
