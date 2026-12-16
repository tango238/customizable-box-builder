// 寸法から導く値をすべてここで計算する。検証・画面・形状計算はこの結果だけを使う。
import type { LayoutSummary } from "./api";
import {
  type BoxParams,
  type DividerLayout,
  type HandleFaces,
  type HandleShape,
  LIMITS,
  STACK_CLEARANCE,
} from "./params";

/** 高さ z で、外形を内側へ d 寄せた輪郭。外形と内側の立体は、この段を下から順に結んで作る。 */
export interface Level {
  z: number;
  d: number;
}

export interface HandleLayout {
  shape: HandleShape;
  faces: HandleFaces;
  width: number;
  height: number;
  /** 穴の上端と下端の z。 */
  top: number;
  bottom: number;
  /** 穴がある面の横の長さ。leftRight なら奥行き。 */
  faceLength: number;
  /** 面の中央から穴の横の端までの上限。 */
  maxHalfWidth: number;
}

export interface Layout extends LayoutSummary {
  width: number;
  depth: number;
  height: number;
  wall: number;
  radius: number;
  stackable: boolean;
  /** 底の上面の z。 */
  floorTop: number;
  /** 底の上面の輪郭の寄せ量。スタック可なら足の分だけ大きい。 */
  floorInset: number;
  /** これより上では壁が厚さ t の垂直な板になる。取手穴と柄の下限。 */
  wallBase: number;
  /** 仕切り板の上端の z。 */
  dividerTop: number;
  /** 仕切り板の高さの上限 (底の上面から)。スタック可なら下げた位置まで。 */
  maxDividerHeight: number;
  /** 仕切り板の手前側の面の座標。X は x、Y は y。 */
  dividerXAt: number[];
  dividerYAt: number[];
  /** 外形と内側 (箱の上端より上まで) の段。 */
  outerLevels: Level[];
  innerLevels: Level[];
  handle: HandleLayout | null;
}

/** 内側の立体を箱の上端からはみ出させる量。上面と同じ高さの面を作らないため。 */
const CAVITY_OVERSHOOT = 1;

export function deriveLayout(params: BoxParams): Layout {
  const { width: W, depth: D, height: H, wall: t, radius: R, stackable } = params;
  const c = STACK_CLEARANCE;
  const innerW = W - 2 * t;
  const innerD = D - 2 * t;
  const footInner = 2 * t + c;
  const wallBase = stackable ? t + c + Math.SQRT2 * t : t;
  const topLimit = stackable ? H - (t + 2 * c) : H;

  const dividerPositionsX = dividerPositions(params.dividersX, innerW, t);
  const dividerPositionsY = dividerPositions(params.dividersY, innerD, t);
  // 上限ちょうどの指定は、浮動小数の誤差で上限より僅かに低くならないよう上限そのものにする。
  const wanted = params.dividerHeight === null ? topLimit : t + params.dividerHeight;
  const dividerTop = wanted > topLimit - 1e-6 ? topLimit : wanted;

  const outerLevels: Level[] = stackable
    ? [
        { z: 0, d: t + c },
        { z: t, d: t + c },
        { z: 2 * t + c, d: 0 },
        { z: H, d: 0 },
      ]
    : [
        { z: 0, d: 0 },
        { z: H, d: 0 },
      ];
  const innerLevels: Level[] = stackable
    ? [
        { z: t, d: footInner },
        { z: Math.SQRT2 * t, d: footInner },
        { z: wallBase, d: t },
        { z: H + CAVITY_OVERSHOOT, d: t },
      ]
    : [
        { z: t, d: t },
        { z: H + CAVITY_OVERSHOOT, d: t },
      ];

  return {
    width: W,
    depth: D,
    height: H,
    wall: t,
    radius: R,
    stackable,
    inner: { width: innerW, depth: innerD, height: H - t },
    innerAtFloor: stackable ? { width: W - 2 * footInner, depth: D - 2 * footInner } : null,
    dividerPositionsX,
    dividerPositionsY,
    compartmentsX: compartments(dividerPositionsX, innerW, t),
    compartmentsY: compartments(dividerPositionsY, innerD, t),
    dividerHeight: dividerTop - t,
    stack: stackable ? { footHeight: 2 * t + c, pitch: H - (t + c) } : null,
    floorTop: t,
    floorInset: stackable ? footInner : t,
    wallBase,
    dividerTop,
    maxDividerHeight: topLimit - t,
    dividerXAt: dividerPositionsX.map((p) => -W / 2 + t + p),
    dividerYAt: dividerPositionsY.map((p) => -D / 2 + t + p),
    outerLevels: splitAtRadius(outerLevels, R),
    innerLevels: splitAtRadius(innerLevels, R),
    handle: params.handle.enabled ? handleLayout(params) : null,
  };
}

function dividerPositions(layout: DividerLayout, inner: number, t: number): number[] {
  if (layout.mode === "custom") return layout.positions.slice(0, LIMITS.dividerCount.max + 1);
  const n = layout.count;
  if (!Number.isInteger(n) || n < 0 || n > LIMITS.dividerCount.max) return [];
  // 割り算を最後にすると、割り切れるときに誤差のない値になる。
  return Array.from({ length: n }, (_, k) => ((k + 1) * (inner - n * t)) / (n + 1) + k * t);
}

function compartments(positions: number[], inner: number, t: number): number[] {
  return intervals(positions, inner, t).map(([a, b]) => b - a);
}

/** 寄せ量が R をまたぐ区間を、寄せ量が R になる高さで分ける。角の面も 45° のまま結べる。 */
function splitAtRadius(levels: Level[], R: number): Level[] {
  const out: Level[] = [levels[0]];
  for (let i = 1; i < levels.length; i++) {
    const a = levels[i - 1];
    const b = levels[i];
    if (R > Math.min(a.d, b.d) && R < Math.max(a.d, b.d)) {
      out.push({ z: a.z + ((R - a.d) / (b.d - a.d)) * (b.z - a.z), d: R });
    }
    out.push(b);
  }
  return out;
}

function handleLayout(params: BoxParams): HandleLayout {
  const { shape, faces, width, height, top } = params.handle;
  const faceLength = faces === "leftRight" ? params.depth : params.width;
  return {
    shape,
    faces,
    width,
    height,
    top: params.height - top,
    bottom: params.height - top - height,
    faceLength,
    maxHalfWidth: faceLength / 2 - Math.max(params.radius, params.wall),
  };
}

/** 角 R で削られる分も含めた、各区画の左右と前後の長さ (開口部の高さで測る)。 */
export function cellExtents(layout: Layout): { x: number; y: number }[] {
  const r = Math.max(layout.radius - layout.wall, 0);
  const Wi = layout.inner.width;
  const Di = layout.inner.depth;
  const xs = intervals(layout.dividerPositionsX, Wi, layout.wall);
  const ys = intervals(layout.dividerPositionsY, Di, layout.wall);
  const cut = (s: number) => (s < r ? r - Math.sqrt(r * r - (r - s) * (r - s)) : 0);
  // 区画の中で壁から最も離れた位置の、角による削れ。
  const farthest = ([a, b]: [number, number], len: number) => (a <= len / 2 && b >= len / 2 ? len / 2 : b < len / 2 ? b : len - a);
  const out: { x: number; y: number }[] = [];
  for (const xi of xs) {
    for (const yi of ys) {
      const cx = cut(farthest(yi, Di));
      const cy = cut(farthest(xi, Wi));
      out.push({
        x: Math.min(xi[1], Wi - cx) - Math.max(xi[0], cx),
        y: Math.min(yi[1], Di - cy) - Math.max(yi[0], cy),
      });
    }
  }
  return out;
}

function intervals(positions: number[], inner: number, t: number): [number, number][] {
  const edges = [0, ...positions.flatMap((p) => [p, p + t]), inner];
  const out: [number, number][] = [];
  for (let i = 0; i < edges.length; i += 2) out.push([edges[i], edges[i + 1]]);
  return out;
}
