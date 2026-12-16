// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Preview } from "./Preview";

afterEach(cleanup);

describe("Preview", () => {
  it("WebGL が使えなくても落ちずに、ダウンロードはできると伝える", () => {
    // jsdom の canvas は WebGL を返さない。
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(<Preview model={null} color="#F2F2F0" status={{ kind: "building" }} onRetry={() => {}} />);
    expect(screen.getByText(/3D 表示を使えません/).textContent).toContain("ダウンロードはできます");
  });
});
