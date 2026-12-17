import { describe, expect, test } from "vitest";
import { deriveLayout } from "./layout";
import { box } from "./samples";

describe("deriveLayout", () => {
  test("inner size is the outer size minus the walls, measured at the opening", () => {
    const l = deriveLayout(box({ width: 150, depth: 100, height: 80, wall: 3 }));
    expect(l.inner).toEqual({ width: 144, depth: 94, height: 77 });
    expect(l.innerAtFloor).toBeNull();
    expect(l.stack).toBeNull();
  });

  test("stackable: foot height 2t + c, pitch H - (t + c), floor narrower by the foot", () => {
    const l = deriveLayout(box({ width: 150, depth: 100, height: 80, wall: 2, stackable: true }));
    expect(l.stack!.footHeight).toBeCloseTo(4.3, 12);
    expect(l.stack!.pitch).toBeCloseTo(77.7, 12);
    expect(l.innerAtFloor!.width).toBeCloseTo(150 - 2 * 4.3, 12);
    expect(l.innerAtFloor!.depth).toBeCloseTo(100 - 2 * 4.3, 12);
  });

  test("even dividers split the inner width into equal compartments", () => {
    const l = deriveLayout(box({ width: 150, wall: 2, dividersX: { mode: "even", count: 3 } }));
    // (146 - 3·2) / 4 = 35
    expect(l.compartmentsX).toEqual([35, 35, 35, 35]);
    expect(l.dividerPositionsX).toEqual([35, 72, 109]);
  });

  test("custom positions are distances from the inner wall to the divider's near face", () => {
    const l = deriveLayout(box({ depth: 100, wall: 2, dividersY: { mode: "custom", positions: [20, 50] } }));
    expect(l.dividerPositionsY).toEqual([20, 50]);
    expect(l.compartmentsY).toEqual([20, 28, 44]);
  });

  test("full-height dividers reach the top, or t + 2c below it when stackable", () => {
    const params = box({ height: 80, wall: 2, dividersX: { mode: "even", count: 1 } });
    expect(deriveLayout(params).dividerHeight).toBe(78);
    expect(deriveLayout({ ...params, stackable: true }).dividerHeight).toBeCloseTo(80 - 2 - (2 + 0.6), 12);
  });

  test("a set divider height is measured from the floor and capped by the available height", () => {
    const params = box({ height: 80, wall: 2, dividersX: { mode: "even", count: 1 } });
    expect(deriveLayout({ ...params, dividerHeight: 30 }).dividerHeight).toBe(30);
    expect(deriveLayout({ ...params, dividerHeight: 100 }).dividerHeight).toBe(78);
  });

  test("the bottom radius is limited by 20 mm, half the height and a third of the short side", () => {
    expect(deriveLayout(box({ width: 150, depth: 100, height: 80 })).maxBottomRadius).toBe(20);
    expect(deriveLayout(box({ width: 150, depth: 100, height: 30 })).maxBottomRadius).toBe(15);
    expect(deriveLayout(box({ width: 45, depth: 100, height: 80 })).maxBottomRadius).toBe(15);
  });

  test("the bottom radius does not change the inner size or the compartments", () => {
    const params = box({ dividersX: { mode: "even", count: 3 }, dividersY: { mode: "custom", positions: [10, 50] } });
    const [square, round] = [0, 15].map((bottomRadius) => deriveLayout({ ...params, bottomRadius }));
    expect(round.inner).toEqual(square.inner);
    expect(round.compartmentsX).toEqual(square.compartmentsX);
    expect(round.compartmentsY).toEqual(square.compartmentsY);
    expect(round.dividerHeight).toBe(square.dividerHeight);
  });

  test("an arc level that lands on the corner radius leaves no sliver between levels", () => {
    // 内側の円弧は半径 8。cos 60° = 1/2 の段は寄せ 10 - 4 = 6、高さ 10 - 4√3。
    const l = deriveLayout(box({ wall: 2, radius: 6, bottomRadius: 10 }));
    expect(l.innerLevels.filter(({ d }) => Math.abs(d - 6) < 1e-6)).toEqual([{ z: expect.closeTo(10 - 4 * Math.sqrt(3), 9), d: 6 }]);
    for (const levels of [l.outerLevels, l.innerLevels]) {
      for (let i = 1; i < levels.length; i++) expect(levels[i].z - levels[i - 1].z).toBeGreaterThan(1e-3);
    }
  });

  test("returns quickly with few levels for hostile bottom radii and walls", () => {
    const start = performance.now();
    for (const bottomRadius of [999999999999999, 1e300, Infinity, -Infinity, -5, NaN]) {
      for (const wall of [2, 0, -999999999999999, NaN]) {
        const l = deriveLayout(box({ bottomRadius, wall }));
        expect(l.outerLevels.length + l.innerLevels.length).toBeLessThan(100);
      }
    }
    expect(performance.now() - start).toBeLessThan(500);
  });

  test("does not throw on broken numbers", () => {
    const l = deriveLayout(box({ width: NaN, wall: NaN, dividersX: { mode: "even", count: 1e9 } }));
    expect(l.dividerPositionsX).toEqual([]);
    expect(Number.isNaN(l.inner.width)).toBe(true);
  });
});
