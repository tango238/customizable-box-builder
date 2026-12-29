import { describe, expect, test } from "vitest";
import { type BoxParams, DEFAULT_PARAMS, HANDLE_SHAPES } from "./params";
import { box } from "./samples";
import { decodeParams, encodeParams } from "./url";
import { validate } from "./validate";

const ALL_KEYS = ["w", "d", "h", "t", "r", "br", "dxm", "dx", "dym", "dy", "dh", "he", "hs", "hf", "hw", "hh", "ht", "pk", "ps", "pg", "pb", "st", "c", "m"];

describe("URL", () => {
  test("always writes every parameter but an, even the defaults", () => {
    const keys = [...new URLSearchParams(encodeParams(DEFAULT_PARAMS)).keys()];
    expect(keys).toEqual(ALL_KEYS);
  });

  test("an is written only when the aux nozzle is on, so links made before the setting stay the same", () => {
    const old = "w=256&d=256&h=260&t=2&r=8&br=0&dxm=even&dx=0&dym=even&dy=0&dh=auto&he=0&hs=roundedRect&hf=leftRight&hw=80&hh=25&ht=15&pk=none&ps=10&pg=3&pb=0&st=0&c=F2F2F0&m=PLA";
    const { params, issues } = decodeParams(old);
    expect(issues).toEqual([]);
    expect(params).toEqual(box({ width: 256, depth: 256, height: 260 }));
    expect(validate(params).filter((i) => i.severity === "error")).toEqual([]);
    expect(encodeParams(params)).toBe(old);

    const on = encodeParams({ ...params, auxNozzle: true });
    expect(on).toContain("&h=260&an=1&");
    expect(decodeParams(on).params.auxNozzle).toBe(true);
    expect(encodeParams(decodeParams(on).params)).toBe(on);
  });

  test.each([
    ["defaults", DEFAULT_PARAMS],
    [
      "everything changed",
      box({
        width: 256,
        depth: 31,
        height: 260,
        auxNozzle: true,
        wall: 4,
        radius: 12.5,
        bottomRadius: 3.5,
        dividersX: { mode: "custom", positions: [10, 40.5, 100.2] },
        dividersY: { mode: "even", count: 7 },
        dividerHeight: 33.3,
        handle: { enabled: true, shape: "half", faces: ["front", "back"], width: 61, height: 22, top: 11 },
        pattern: { kind: "yagasuri", size: 7, gap: 4, bottom: true },
        stackable: true,
        color: "#a1B2c3",
        material: "PETG",
      }),
    ],
    ["numbers still being typed", box({ width: NaN, bottomRadius: NaN, dividersX: { mode: "custom", positions: [10, NaN, 30] }, dividerHeight: NaN })],
    ["custom with no positions", box({ dividersY: { mode: "custom", positions: [] } })],
    ...HANDLE_SHAPES.map((shape): [string, BoxParams] => [`handle shape ${shape}`, box({ handle: { enabled: true, shape } })]),
  ])("round trip: %s", (_, params) => {
    const decoded = decodeParams(`?${encodeParams(params)}`);
    expect(decoded.issues).toEqual([]);
    expect(decoded.params).toEqual(params);
  });

  test("a missing key means the default", () => {
    const { params, issues } = decodeParams("w=200&pk=circle");
    expect(issues).toEqual([]);
    expect(params).toEqual(box({ width: 200, pattern: { kind: "circle" } }));
  });

  test("a missing br is 0, so links made before the setting keep their shape", () => {
    expect(decodeParams("w=200&r=8").params.bottomRadius).toBe(0);
    expect(decodeParams("w=200&r=8&br=4.5").params.bottomRadius).toBe(4.5);
  });

  test("a number that does not parse becomes NaN, so validate reports it", () => {
    for (const raw of ["", "abc", "1e3", "0x10", " 12", "Infinity", "12."]) {
      expect(decodeParams(`w=${encodeURIComponent(raw)}`).params.width).toBeNaN();
    }
    expect(encodeParams(box({ width: NaN }))).toContain("w=&");
  });

  test.each([
    ["leftRight", ["left", "right"], "leftRight"],
    ["frontBack", ["front", "back"], "frontBack"],
    ["left", ["left"], "left"],
    ["back,left", ["left", "back"], "left,back"],
    ["left,right,front,back", ["left", "right", "front", "back"], "left,right,front,back"],
    ["", [], ""],
  ] as const)("handle faces hf=%s read as %j and are written as hf=%s", (raw, faces, written) => {
    const { params, issues } = decodeParams(`hf=${raw}`);
    expect(issues).toEqual([]);
    expect(params.handle.faces).toEqual(faces);
    expect(new URLSearchParams(encodeParams(params)).get("hf")).toBe(written);
    expect(encodeParams(params)).toContain(`&hf=${written}&`);
  });

  test.each([
    ["hs=star", "handleShape"],
    ["hf=top", "handleFaces"],
    ["hf=left,top", "handleFaces"],
    ["hf=left,left", "handleFaces"],
    ["pk=stripes", "pattern"],
    ["m=ABS", "material"],
    ["he=yes", "handle"],
    ["pb=2", "patternBottom"],
    ["st=true", "stackable"],
    ["an=2", "auxNozzle"],
    ["c=red", "color"],
    ["dxm=grid", "dividersX"],
  ] as const)("an unknown value keeps the default and reports an error: %s", (query, field) => {
    const { params, issues } = decodeParams(query);
    expect(params).toEqual(DEFAULT_PARAMS);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ severity: "error", field });
  });

  test("a hostile list of positions is cut short quickly, with an error", () => {
    const huge = `dxm=custom&dx=${"1,".repeat(1_000_000)}1`;
    const start = performance.now();
    const { params, issues } = decodeParams(huge);
    expect(performance.now() - start).toBeLessThan(500);
    expect(params.dividersX).toEqual({ mode: "custom", positions: Array(11).fill(1) });
    expect(issues).toMatchObject([{ severity: "error", field: "dividersX" }]);
  });

  test("dividerHeight null is written as auto", () => {
    expect(new URLSearchParams(encodeParams(DEFAULT_PARAMS)).get("dh")).toBe("auto");
    expect(decodeParams("dh=12.5").params.dividerHeight).toBe(12.5);
  });
});
