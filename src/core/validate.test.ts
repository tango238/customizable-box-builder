import { describe, expect, test } from "vitest";
import type { FieldId, Issue } from "./api";
import type { BoxParams } from "./params";
import { box } from "./samples";
import { validate } from "./validate";

type Patch = Parameters<typeof box>[0];

interface Rule {
  name: string;
  field: FieldId;
  severity: Issue["severity"];
  /** メッセージに含まれるべき語 (理由や実際の範囲)。 */
  says: string[];
  bad: Patch;
  /** bad と少しだけ違い、この指摘が出ない入力。 */
  good: Patch;
}

const even = (count: number) => ({ mode: "even", count }) as const;
const custom = (...positions: number[]) => ({ mode: "custom", positions }) as const;
const handle = (h: Partial<BoxParams["handle"]>) => ({ enabled: true, ...h });
const stepsOf20 = (n: number) => Array.from({ length: n }, (_, i) => 15 + 20 * i);
const aux = { auxNozzle: true } as const;

// 既定の箱は 150 × 100 × 80、壁 2、角 R 8。
const RULES: Rule[] = [
  { name: "width not a number", field: "width", severity: "error", says: ["数値"], bad: { width: NaN }, good: { width: 150 } },
  { name: "width below range", field: "width", severity: "error", says: ["30〜256 mm"], bad: { width: 29 }, good: { width: 30 } },
  { name: "width above range", field: "width", severity: "error", says: ["30〜256 mm"], bad: { width: 257 }, good: { width: 256 } },
  { name: "width off the 1 mm step", field: "width", severity: "error", says: ["1 mm 単位"], bad: { width: 100.5 }, good: { width: 100 } },
  { name: "depth above range", field: "depth", severity: "error", says: ["30〜256 mm"], bad: { depth: 300 }, good: { depth: 256 } },
  { name: "height below range", field: "height", severity: "error", says: ["20〜260 mm"], bad: { height: 19 }, good: { height: 20 } },
  { name: "height above range", field: "height", severity: "error", says: ["20〜260 mm"], bad: { height: 261 }, good: { height: 260 } },
  { name: "height off step", field: "height", severity: "error", says: ["1 mm 単位"], bad: { height: 80.2 }, good: { height: 80 } },
  // 補助ノズルを使うと 235 × 256 × 256。箱は 90° 回せるので、短い方の辺だけが 235 まで。
  { name: "aux nozzle: width over the short limit", field: "width", severity: "error", says: ["30〜235 mm", "補助ノズル"], bad: { ...aux, width: 236, depth: 256 }, good: { ...aux, width: 235, depth: 256 } },
  { name: "aux nozzle: depth over the short limit", field: "depth", severity: "error", says: ["30〜235 mm", "補助ノズル"], bad: { ...aux, width: 256, depth: 236 }, good: { ...aux, width: 256, depth: 235 } },
  { name: "aux nozzle: both sides over the short limit", field: "width", severity: "error", says: ["30〜235 mm"], bad: { ...aux, width: 240, depth: 240 }, good: { ...aux, width: 235, depth: 240 } },
  { name: "aux nozzle: long side over range", field: "width", severity: "error", says: ["30〜256 mm"], bad: { ...aux, width: 257 }, good: { ...aux, width: 256 } },
  { name: "aux nozzle: height over range", field: "height", severity: "error", says: ["20〜256 mm"], bad: { ...aux, height: 257 }, good: { ...aux, height: 256 } },
  { name: "wall not 2/3/4", field: "wall", severity: "error", says: ["2・3・4"], bad: { wall: 2.5 }, good: { wall: 3 } },
  { name: "wall 5", field: "wall", severity: "error", says: ["2・3・4"], bad: { wall: 5 }, good: { wall: 4 } },
  { name: "radius over half the short side", field: "radius", severity: "error", says: ["角 R は 0〜50 mm", "短辺の半分まで"], bad: { radius: 50.5 }, good: { radius: 50 } },
  { name: "radius negative", field: "radius", severity: "error", says: ["0〜50 mm"], bad: { radius: -0.5 }, good: { radius: 0 } },
  { name: "radius off the 0.5 step", field: "radius", severity: "error", says: ["0.5 mm 単位"], bad: { radius: 2.3 }, good: { radius: 2.5 } },
  { name: "radius not a number", field: "radius", severity: "error", says: ["数値"], bad: { radius: NaN }, good: { radius: 8 } },
  { name: "bottom radius over 20", field: "bottomRadius", severity: "error", says: ["底の角 R は 0〜20 mm", "20 mm、高さの半分、短辺の 1/3"], bad: { bottomRadius: 20.5 }, good: { bottomRadius: 20 } },
  { name: "bottom radius over half the height", field: "bottomRadius", severity: "error", says: ["0〜15 mm", "高さの半分"], bad: { height: 30, bottomRadius: 15.5 }, good: { height: 30, bottomRadius: 15 } },
  // 40 / 3 = 13.33 なので、0.5 mm 刻みでは 13 まで。
  { name: "bottom radius over a third of the short side", field: "bottomRadius", severity: "error", says: ["0〜13 mm", "短辺の 1/3"], bad: { depth: 40, bottomRadius: 13.5 }, good: { depth: 40, bottomRadius: 13 } },
  { name: "bottom radius negative", field: "bottomRadius", severity: "error", says: ["0〜20 mm"], bad: { bottomRadius: -0.5 }, good: { bottomRadius: 0 } },
  { name: "bottom radius off the 0.5 step", field: "bottomRadius", severity: "error", says: ["0.5 mm 単位"], bad: { bottomRadius: 2.3 }, good: { bottomRadius: 2.5 } },
  { name: "bottom radius not a number", field: "bottomRadius", severity: "error", says: ["数値"], bad: { bottomRadius: NaN }, good: { bottomRadius: 8 } },
  { name: "bottom radius is unused when stackable", field: "bottomRadius", severity: "error", says: ["0〜20 mm"], bad: { bottomRadius: 99 }, good: { bottomRadius: 99, stackable: true } },
  { name: "divider count not an integer", field: "dividersX", severity: "error", says: ["0〜10 の整数"], bad: { dividersX: even(2.5) }, good: { dividersX: even(2) } },
  { name: "divider count over 10", field: "dividersX", severity: "error", says: ["0〜10 の整数"], bad: { width: 256, dividersX: even(11) }, good: { width: 256, dividersX: even(10) } },
  // 内寸 46、4 枚で (46 - 8) / 5 = 7.6、3 枚で 10。
  { name: "even compartments under 10", field: "dividersX", severity: "error", says: ["10 mm 未満", "7.6 mm", "3 枚まで"], bad: { width: 50, dividersX: even(4) }, good: { width: 50, dividersX: even(3) } },
  { name: "more than 10 custom positions", field: "dividersX", severity: "error", says: ["10 枚まで", "11 枚"], bad: { width: 256, dividersX: custom(...stepsOf20(11)) }, good: { width: 256, dividersX: custom(...stepsOf20(10)) } },
  { name: "custom position not a number", field: "dividersY", severity: "error", says: ["数値"], bad: { dividersY: custom(10, NaN) }, good: { dividersY: custom(10, 30) } },
  { name: "custom position off the 0.1 step", field: "dividersY", severity: "error", says: ["0.1 mm 単位"], bad: { dividersY: custom(10.05) }, good: { dividersY: custom(10.1) } },
  { name: "custom positions unsorted", field: "dividersX", severity: "error", says: ["小さい順"], bad: { dividersX: custom(40, 20) }, good: { dividersX: custom(20, 40) } },
  { name: "custom position below 0", field: "dividersX", severity: "error", says: ["0〜144 mm"], bad: { dividersX: custom(-1) }, good: { dividersX: custom(10) } },
  // 内寸 146 - 板 2 = 144 が上限。134 なら最後の区画がちょうど 10。
  { name: "custom position past the far wall", field: "dividersX", severity: "error", says: ["0〜144 mm"], bad: { dividersX: custom(145) }, good: { dividersX: custom(134) } },
  { name: "custom compartment under 10", field: "dividersY", severity: "error", says: ["10 mm 未満", "9 mm"], bad: { dividersY: custom(9) }, good: { dividersY: custom(10) } },
  // 60 × 60、R 30 (内側 28)。区画 12 × 10 の角の区画は、角の円弧で左右 5.4 mm、前後 4.9 mm に削られる。
  { name: "corner cell cut by R (left-right)", field: "dividersX", severity: "error", says: ["角 R で削られる角の区画", "5.4 mm"], bad: { width: 60, depth: 60, radius: 30, dividersX: custom(12), dividersY: custom(10) }, good: { width: 60, depth: 60, radius: 0, dividersX: custom(12), dividersY: custom(10) } },
  { name: "corner cell cut by R (front-back)", field: "dividersY", severity: "error", says: ["角 R で削られる角の区画", "4.9 mm"], bad: { width: 60, depth: 60, radius: 30, dividersX: custom(12), dividersY: custom(10) }, good: { width: 60, depth: 60, radius: 0, dividersX: custom(12), dividersY: custom(10) } },
  { name: "divider taller than the box", field: "dividerHeight", severity: "error", says: ["5〜78 mm", "箱の高さまで"], bad: { dividersX: even(1), dividerHeight: 78.1 }, good: { dividersX: even(1), dividerHeight: 78 } },
  // スタック可: 80 - 2 - (2 + 0.6) = 75.4。
  { name: "divider into the upper box", field: "dividerHeight", severity: "error", says: ["5〜75.4 mm", "上の箱に当たらない"], bad: { stackable: true, dividersX: even(1), dividerHeight: 75.5 }, good: { stackable: true, dividersX: even(1), dividerHeight: 75.4 } },
  { name: "divider too low", field: "dividerHeight", severity: "error", says: ["5〜78 mm"], bad: { dividersY: even(1), dividerHeight: 4.9 }, good: { dividersY: even(1), dividerHeight: 5 } },
  { name: "divider height off the 0.1 step", field: "dividerHeight", severity: "error", says: ["0.1 mm 単位"], bad: { dividersY: even(1), dividerHeight: 30.05 }, good: { dividersY: even(1), dividerHeight: 30.1 } },
  { name: "divider height not a number", field: "dividerHeight", severity: "error", says: ["数値"], bad: { dividersY: even(1), dividerHeight: NaN }, good: { dividersY: even(1), dividerHeight: null } },
  // 左右の面は奥行き 100。100 - 2·max(R 8, t 2) = 84。
  { name: "handle over the corner R", field: "handleWidth", severity: "error", says: ["20〜84 mm", "角 R にかからない"], bad: { handle: handle({ width: 85 }) }, good: { handle: handle({ width: 84 }) } },
  { name: "handle wider than the front face allows", field: "handleWidth", severity: "error", says: ["20〜134 mm"], bad: { handle: handle({ faces: ["front", "back"], width: 135 }) }, good: { handle: handle({ faces: ["front", "back"], width: 134 }) } },
  { name: "handle into the wall when R < t", field: "handleWidth", severity: "error", says: ["20〜94 mm", "壁にかからない"], bad: { radius: 1, wall: 3, handle: handle({ width: 95 }) }, good: { radius: 1, wall: 3, handle: handle({ width: 94 }) } },
  // 左 (奥行き 100) と手前 (幅 150) の両方に開けると、狭い方の面で決まる。
  { name: "handle wider than the narrowest chosen face", field: "handleWidth", severity: "error", says: ["20〜84 mm"], bad: { handle: handle({ faces: ["left", "front"], width: 85 }) }, good: { handle: handle({ faces: ["front"], width: 85 }) } },
  { name: "no face chosen for the handle", field: "handleFaces", severity: "error", says: ["1 つ以上"], bad: { handle: handle({ faces: [] }) }, good: { handle: handle({ faces: ["back"] }) } },
  { name: "handle above 150", field: "handleWidth", severity: "error", says: ["20〜150 mm"], bad: { width: 256, handle: handle({ faces: ["front", "back"], width: 151 }) }, good: { width: 256, handle: handle({ faces: ["front", "back"], width: 150 }) } },
  { name: "handle below 20", field: "handleWidth", severity: "error", says: ["20〜84 mm"], bad: { handle: handle({ width: 19 }) }, good: { handle: handle({ width: 20 }) } },
  { name: "no flat part for a handle", field: "handleWidth", severity: "error", says: ["入りません", "0 mm"], bad: { depth: 30, radius: 15, handle: handle({ width: 20 }) }, good: { depth: 30, radius: 5, handle: handle({ width: 20 }) } },
  { name: "handle taller than 60", field: "handleHeight", severity: "error", says: ["10〜60 mm"], bad: { handle: handle({ height: 61, top: 10 }) }, good: { handle: handle({ height: 60, top: 10 }) } },
  { name: "handle shorter than 10", field: "handleHeight", severity: "error", says: ["10〜60 mm"], bad: { handle: handle({ height: 9 }) }, good: { handle: handle({ height: 10 }) } },
  // 高さ 40: 40 - 底 2 - 上の余白 10 = 28。
  { name: "handle too tall for the box", field: "handleHeight", severity: "error", says: ["10〜28 mm", "底にかからない"], bad: { height: 40, handle: handle({ height: 29, top: 10 }) }, good: { height: 40, handle: handle({ height: 28, top: 10 }) } },
  { name: "handle too close to the top", field: "handleTop", severity: "error", says: ["10〜53 mm"], bad: { handle: handle({ top: 9 }) }, good: { handle: handle({ top: 10 }) } },
  // 80 - 25 - 底 2 = 53。
  { name: "handle over the floor", field: "handleTop", severity: "error", says: ["10〜53 mm", "底にかからない"], bad: { handle: handle({ top: 54 }) }, good: { handle: handle({ top: 53 }) } },
  // 足の上端 2 + 0.3 + 2√2 ≈ 5.13。80 - 25 - 5.13 ≈ 49.87 なので 49 まで。
  { name: "handle over the stack foot", field: "handleTop", severity: "error", says: ["10〜49 mm", "スタックの足"], bad: { stackable: true, handle: handle({ top: 50 }) }, good: { stackable: true, handle: handle({ top: 49 }) } },
  // 80 - 25 - 底の角 R 12 = 43。
  { name: "handle over the bottom radius", field: "handleTop", severity: "error", says: ["10〜43 mm", "底の角 R にかからない"], bad: { bottomRadius: 12, handle: handle({ top: 44 }) }, good: { bottomRadius: 12, handle: handle({ top: 43 }) } },
  // 底の角 R が壁厚以下なら、底の厚さ 4 で決まる。80 - 25 - 4 = 51。
  { name: "handle over the floor when the bottom radius is within it", field: "handleTop", severity: "error", says: ["10〜51 mm", "底にかからない"], bad: { wall: 4, bottomRadius: 3, handle: handle({ top: 52 }) }, good: { wall: 4, bottomRadius: 3, handle: handle({ top: 51 }) } },
  // 40 - 底の角 R 15 - 上の余白 10 = 15。
  { name: "handle too tall above the bottom radius", field: "handleHeight", severity: "error", says: ["10〜15 mm", "底の角 R にかからない"], bad: { height: 40, bottomRadius: 15, handle: handle({ height: 16, top: 10 }) }, good: { height: 40, bottomRadius: 15, handle: handle({ height: 15, top: 10 }) } },
  // 15 + 10 + 10 = 35 mm 要る。高さ 30 のままなら 30 - 20 = 10 まで。
  { name: "bottom radius leaves no room for a handle", field: "handle", severity: "error", says: ["35 mm 以上", "底の角 R を 10 mm 以下"], bad: { height: 30, bottomRadius: 15, handle: handle({ height: 10, top: 10 }) }, good: { height: 30, bottomRadius: 10, handle: handle({ height: 10, top: 10 }) } },
  { name: "box too low for any handle", field: "handle", severity: "error", says: ["24 mm 以上"], bad: { height: 20, wall: 4, handle: handle({ height: 10, top: 10 }) }, good: { height: 24, wall: 4, handle: handle({ height: 10, top: 10 }) } },
  { name: "width over the standard plate", field: "width", severity: "warning", says: ["255 × 255 mm", "スカートのループ数"], bad: { width: 256 }, good: { width: 255 } },
  { name: "depth over the standard plate", field: "depth", severity: "warning", says: ["255 × 255 mm"], bad: { width: 100, depth: 256 }, good: { width: 100, depth: 255 } },
  { name: "aux nozzle: short side over the standard plate", field: "width", severity: "warning", says: ["228 × 249 mm"], bad: { ...aux, width: 229, depth: 229 }, good: { ...aux, width: 249, depth: 228 } },
  { name: "aux nozzle: long side over the standard plate", field: "depth", severity: "warning", says: ["228 × 249 mm", "スカートのループ数"], bad: { ...aux, width: 100, depth: 250 }, good: { ...aux, width: 100, depth: 249 } },
  { name: "colour not #RRGGBB", field: "color", severity: "error", says: ["#RRGGBB"], bad: { color: "#12345" }, good: { color: "#12345a" } },
  { name: "divider behind the handle", field: "handle", severity: "warning", says: ["仕切り板が見えます", "手前・奥の面"], bad: { handle: handle({}), dividersY: even(1) }, good: { handle: handle({}) } },
  // 穴の底は z = 80 - 15 - 25 = 40。板の上端がそこまでなら見えない。
  { name: "divider behind a handle on one face only", field: "handle", severity: "warning", says: ["仕切り板が見えます", "手前・奥の面"], bad: { handle: handle({ faces: ["right"] }), dividersY: even(1) }, good: { handle: handle({ faces: ["back"] }), dividersY: even(1) } },
  { name: "dividers behind handles on both pairs of faces", field: "handle", severity: "warning", says: ["仕切り板が見えます。仕切り板の位置か高さ"], bad: { handle: handle({ faces: ["left", "front"] }), dividersX: even(1), dividersY: even(1) }, good: { handle: handle({ faces: ["left", "front"] }) } },
  { name: "lowered divider just above the hole bottom", field: "handle", severity: "warning", says: ["仕切り板が見えます"], bad: { handle: handle({}), dividersY: even(1), dividerHeight: 38.1 }, good: { handle: handle({}), dividersY: even(1), dividerHeight: 38 } },
  // 取手穴の縁 y = -30 に板の面が重なる。穴の内側に板があれば見え、外側なら見えない。
  { name: "divider face flush with the hole edge", field: "handle", severity: "warning", says: ["仕切り板が見えます"], bad: { handle: handle({ width: 60 }), dividersY: custom(18) }, good: { handle: handle({ width: 60 }), dividersY: custom(16) } },
  // 板は y = 35〜37、上端 z = 45。半円の穴の底はそこで z ≈ 52.9 なので見えないが、角丸長方形 (底 z = 40) なら見える。
  { name: "divider behind the low part of a rounded rectangle but not of a half ellipse", field: "handle", severity: "warning", says: ["仕切り板が見えます"], bad: { handle: handle({ shape: "roundedRect" }), dividersY: custom(83), dividerHeight: 43 }, good: { handle: handle({ shape: "half" }), dividersY: custom(83), dividerHeight: 43 } },
  // 六角形 (幅 80、高さ 25、v = 40〜65) の左下の斜辺は 45°。板 y = 35〜37 の後ろでの穴の下端は v ≈ 45.4。
  { name: "divider below the hexagon's slanted lower edge", field: "handle", severity: "warning", says: ["仕切り板が見えます"], bad: { handle: handle({ shape: "hexagon" }), dividersY: custom(83), dividerHeight: 44 }, good: { handle: handle({ shape: "hexagon" }), dividersY: custom(83), dividerHeight: 43 } },
  { name: "flat-topped oval may sag", field: "handleShape", severity: "note", says: ["たわむ"], bad: { handle: handle({ shape: "oval", width: 41, height: 40 }) }, good: { handle: handle({ shape: "oval", width: 40, height: 40 }) } },
  { name: "pattern size not a number", field: "patternSize", severity: "error", says: ["数値"], bad: { pattern: { kind: "square", size: NaN } }, good: { pattern: { kind: "none", size: NaN } } },
  { name: "pattern size below range", field: "patternSize", severity: "error", says: ["5〜30 mm"], bad: { pattern: { kind: "circle", size: 4 } }, good: { pattern: { kind: "circle", size: 5 } } },
  { name: "pattern size off step", field: "patternSize", severity: "error", says: ["1 mm 単位"], bad: { pattern: { bottom: true, size: 5.5 } }, good: { pattern: { bottom: true, size: 5 } } },
  { name: "pattern gap above range", field: "patternGap", severity: "error", says: ["2〜10 mm"], bad: { pattern: { kind: "hexagon", gap: 11 } }, good: { pattern: { kind: "hexagon", gap: 10 } } },
  { name: "pattern fits no face", field: "pattern", severity: "warning", says: ["どの面にも"], bad: { width: 30, depth: 30, height: 20, pattern: { kind: "square", size: 30 } }, good: { width: 30, depth: 30, height: 20, pattern: { kind: "square", size: 5 } } },
  // 取手穴が左右の面をほぼ埋める。前後の面には入る。
  { name: "pattern misses the handle faces", field: "pattern", severity: "warning", says: ["左・右"], bad: { handle: handle({ width: 84, height: 60, top: 10 }), pattern: { kind: "square" } }, good: { handle: handle({ width: 40, height: 20, top: 10 }), pattern: { kind: "square" } } },
  { name: "no hole fits the floor", field: "patternBottom", severity: "warning", says: ["底"], bad: { width: 30, depth: 30, height: 20, pattern: { bottom: true, size: 30 } }, good: { width: 30, depth: 30, height: 20, pattern: { bottom: true, size: 5 } } },
];

const find = (params: BoxParams, rule: Rule) => validate(params).filter((i) => i.field === rule.field && i.severity === rule.severity);

describe("validate", () => {
  test("the default box has no issues", () => {
    expect(validate(box())).toEqual([]);
  });

  test("with only the main nozzle, a box up to 260 mm tall or 247 × 229 mm has no issues", () => {
    expect(validate(box({ height: 260 }))).toEqual([]);
    expect(validate(box({ width: 247, depth: 229, height: 70 }))).toEqual([]);
  });

  test.each(RULES)("$name", (rule) => {
    const bad = find(box(rule.bad), rule);
    expect(bad).toHaveLength(1);
    for (const word of rule.says) expect(bad[0].message).toContain(word);
    expect(find(box(rule.good), rule)).toEqual([]);
  });

  test("square, half, trapezoid and hexagon handles have a flat top that may sag; the arch does not", () => {
    for (const shape of ["roundedRect", "half", "trapezoid", "hexagon"] as const) {
      const notes = validate(box({ handle: handle({ shape }) })).filter((i) => i.severity === "note");
      expect(notes.map((i) => i.field)).toEqual(["handleShape"]);
    }
    expect(validate(box({ handle: handle({ shape: "arch", faces: ["front", "back"], width: 150, height: 10 }), width: 240 }))).toEqual([]);
  });

  test("a disabled handle is not checked", () => {
    expect(validate(box({ handle: { enabled: false, width: NaN, height: 999, top: -5 } }))).toEqual([]);
  });

  test("divider height is not checked without dividers", () => {
    expect(validate(box({ dividerHeight: NaN }))).toEqual([]);
  });

  test("a smaller bottom radius is suggested only when it makes room for the handle", () => {
    // 高さ 20、壁 4 では、底の角 R が 0 でも取手穴は入らない。
    const [issue] = validate(box({ height: 20, wall: 4, bottomRadius: 10, handle: handle({ height: 10, top: 10 }) }));
    expect(issue.field).toBe("handle");
    expect(issue.message).not.toContain("底の角 R");
  });

  test("stackable boxes get the same issues whatever the bottom radius is", () => {
    const patch: Patch = { stackable: true, handle: handle({ top: 50 }), dividersX: even(99) };
    const expected = validate(box(patch));
    expect(expected.length).toBeGreaterThan(0);
    for (const bottomRadius of [10, 99, NaN]) expect(validate(box({ ...patch, bottomRadius }))).toEqual(expected);
  });

  test("an invalid height hides the bottom radius check, and an invalid bottom radius hides the checks that depend on it", () => {
    expect(validate(box({ height: NaN, bottomRadius: 99 })).map((i) => i.field)).toEqual(["height"]);
    expect(validate(box({ bottomRadius: 99, dividersX: even(99), handle: handle({ width: 999 }) })).map((i) => i.field)).toEqual(["bottomRadius"]);
  });

  test("an invalid outer size hides the checks that depend on it", () => {
    const issues = validate(box({ width: NaN, radius: 999, dividersX: even(99), handle: handle({ width: 999 }) }));
    expect(issues.map((i) => i.field)).toEqual(["width"]);
  });

  test("never throws, even when every number is NaN", () => {
    const n = NaN;
    const params = box({
      width: n,
      depth: n,
      height: n,
      wall: n,
      radius: n,
      bottomRadius: n,
      dividersX: custom(n, n),
      dividersY: even(n),
      dividerHeight: n,
      handle: { enabled: true, width: n, height: n, top: n },
      pattern: { kind: "yagasuri", size: n, gap: n, bottom: true },
    });
    expect(() => validate(params)).not.toThrow();
    expect(validate(params).every((i) => i.severity === "error")).toBe(true);
  });
});
