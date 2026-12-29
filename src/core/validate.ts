// 入力の検証。メッセージは理由と、実際の数値での有効範囲を示す。
import type { FieldId, Issue } from "./api";
import { cellExtents, deriveLayout, type Layout } from "./layout";
import { type BoxParams, buildVolume, type DividerLayout, DIVIDER_STEP, LIMITS, maxSide, RADIUS_STEP, WALLS } from "./params";
import { type Face, handleHasFlatTop, handleOutline, placePattern, SIDE_FACES, type Vec2 } from "./pattern";

const EPS = 1e-9;

export function validate(params: BoxParams): Issue[] {
  const issues: Issue[] = [];
  const add = (severity: Issue["severity"], field: FieldId, message: string | null) => {
    if (message) issues.push({ severity, field, message });
  };
  const error = (field: FieldId, message: string | null) => add("error", field, message);

  const { width: W, depth: D, height: H, wall: t, radius: R } = params;
  const volume = buildVolume(params.auxNozzle);
  const side = (value: number, label: string, min: number, other: number) => {
    const max = maxSide(volume, other);
    const reason = max < volume.long ? `補助ノズルを使うと、幅と奥行きの短い方は ${volume.short} mm まで` : undefined;
    return checkNumber(value, label, min, max, 1, reason);
  };
  const widthMsg = side(W, "幅", LIMITS.width.min, D);
  const depthMsg = side(D, "奥行き", LIMITS.depth.min, W);
  const heightMsg = checkNumber(H, "高さ", LIMITS.height.min, volume.height, 1);
  const wallOk = (WALLS as readonly number[]).includes(t);
  error("width", widthMsg);
  error("depth", depthMsg);
  error("height", heightMsg);
  error("wall", wallOk ? null : `壁の厚さは ${WALLS.join("・")} mm のどれかにしてください`);
  if (!/^#[0-9a-fA-F]{6}$/.test(params.color)) error("color", "色は #RRGGBB の形で指定してください");
  if (widthMsg || depthMsg) return issues;
  if (!fitsStandardPlate(params)) {
    const plate = volume.standardPlate;
    add(
      "warning",
      W >= D ? "width" : "depth",
      `BambuStudio の X2D 標準設定で置けるのは ${plate.short} × ${plate.long} mm までです。この大きさは、BambuStudio の「その他」にある「スカートのループ数」を 0 にしてください`,
    );
  }

  const radiusMsg = checkNumber(R, "角 R", 0, Math.min(W, D) / 2, RADIUS_STEP, "短辺の半分まで");
  error("radius", radiusMsg);
  const layout = deriveLayout(params);
  // 高さが誤りなら上限が決まらない。スタック可なら使わない。
  const bottomRadiusMsg =
    heightMsg || params.stackable
      ? null
      : checkNumber(
          params.bottomRadius,
          "底の角 R",
          LIMITS.bottomRadius.min,
          layout.maxBottomRadius,
          RADIUS_STEP,
          `${LIMITS.bottomRadius.max} mm、高さの半分、短辺の 1/3 のうち最も小さい値まで`,
        );
  error("bottomRadius", bottomRadiusMsg);
  if (heightMsg || !wallOk || radiusMsg || bottomRadiusMsg) return issues;

  checkDividers(params, layout, error);
  if (layout.dividerPositionsX.length + layout.dividerPositionsY.length > 0 && params.dividerHeight !== null) {
    error(
      "dividerHeight",
      checkNumber(
        params.dividerHeight,
        "仕切り板の高さ",
        LIMITS.dividerHeight.min,
        layout.maxDividerHeight,
        DIVIDER_STEP,
        layout.stackable ? "スタックしたとき上の箱に当たらない高さまで" : "箱の高さまで",
      ),
    );
  }
  if (params.handle.enabled && layout.handle) checkHandle(params, layout, error);
  const usesPattern = params.pattern.kind !== "none" || params.pattern.bottom;
  if (usesPattern) {
    error("patternSize", checkNumber(params.pattern.size, "柄の大きさ", LIMITS.patternSize.min, LIMITS.patternSize.max, 1));
    error("patternGap", checkNumber(params.pattern.gap, "柄の間隔", LIMITS.patternGap.min, LIMITS.patternGap.max, 1));
  }

  // 以下は形が成り立つときだけ意味のある助言。
  if (issues.some((i) => i.severity === "error")) return issues;
  const h = layout.handle;
  if (h) {
    // 左・右の面の後ろには横方向の板、手前・奥の面の後ろには縦方向の板が通る。
    const pairs = [
      { faces: ["left", "right"], at: layout.dividerYAt, other: "手前・奥" },
      { faces: ["front", "back"], at: layout.dividerXAt, other: "左・右" },
    ] as const;
    const blocked = pairs.filter((p) => p.faces.some((f) => h.faces.includes(f)) && handleBlockers(layout, p.at).length > 0);
    if (blocked.length > 0) {
      const move = blocked.length === 1 ? `取手穴を${blocked[0].other}の面に移すか、` : "";
      add("warning", "handle", `取手穴の後ろに仕切り板が見えます。${move}仕切り板の位置か高さを変えてください`);
    }
    if (handleHasFlatTop(h)) add("note", "handleShape", "取手穴の上辺が水平なので、印刷で上辺が少したわむことがあります");
  }
  if (usesPattern) {
    const placed = placePattern(layout, params.pattern);
    const empty = SIDE_FACES.filter((f) => placed[f] && placed[f].holes.length === 0);
    if (empty.length === SIDE_FACES.length) {
      add("warning", "pattern", "柄がどの面にも入りません。大きさか間隔を小さくしてください");
    } else if (empty.length > 0) {
      add("warning", "pattern", `柄が入らない面があります(${empty.map((f) => FACE_NAMES[f]).join("・")})`);
    }
    if (placed.floor && placed.floor.holes.length === 0) {
      add("warning", "patternBottom", "底に穴が入りません。大きさか間隔を小さくしてください");
    }
  }
  return issues;
}

export function fitsStandardPlate(p: Pick<BoxParams, "width" | "depth" | "auxNozzle">): boolean {
  const plate = buildVolume(p.auxNozzle).standardPlate;
  return Math.min(p.width, p.depth) <= plate.short && Math.max(p.width, p.depth) <= plate.long;
}

const FACE_NAMES: Record<Face, string> = { left: "左", right: "右", front: "手前", back: "奥", floor: "底" };

/** 数値の欄の検証。問題があればメッセージを返す。範囲は刻みに乗る値で示す。 */
function checkNumber(value: number | null, label: string, min: number, max: number, step: number, reason?: string): string | null {
  if (value === null || !Number.isFinite(value)) return `${spaced(label)}を数値で入力してください`;
  const lo = Math.ceil(min / step - EPS) * step;
  const hi = Math.floor(max / step + 1e-6) * step;
  if (value < min - EPS || value > max + 1e-6) {
    return `${spaced(label)}は ${fmt(lo)}〜${fmt(hi)} mm にしてください${reason ? `(${reason})` : ""}`;
  }
  if (!onStep(value, step)) return `${spaced(label)}は ${fmt(step)} mm 単位にしてください`;
  return null;
}

/** 「角 R」のように英字で終わる語は、助詞の前に空白を入れる。 */
const spaced = (label: string) => (/[A-Za-z0-9]$/.test(label) ? `${label} ` : label);

const onStep = (value: number, step: number) => Math.abs(value / step - Math.round(value / step)) < 1e-6;

/** 範囲の端は 0.1 mm まで。 */
const fmt = (n: number) => String(Math.round(n * 10) / 10);
/** 測った値は 0.1 mm 単位で切り捨てて示す。10 mm 未満の区画が「10 mm」と出ないように。 */
const fmtDown = (n: number) => String(Math.floor(n * 10 + 1e-6) / 10);

type ErrorFn = (field: FieldId, message: string | null) => void;

const AXES = [
  { key: "dividersX", label: "縦の仕切り板", extent: "x" },
  { key: "dividersY", label: "横の仕切り板", extent: "y" },
] as const;

function checkDividers(params: BoxParams, layout: Layout, error: ErrorFn) {
  const inner = { dividersX: layout.inner.width, dividersY: layout.inner.depth };
  const basic = {
    dividersX: dividerBasics(params.dividersX, inner.dividersX, params.wall, AXES[0].label),
    dividersY: dividerBasics(params.dividersY, inner.dividersY, params.wall, AXES[1].label),
  };
  for (const axis of AXES) {
    error(axis.key, basic[axis.key]);
    if (basic[axis.key]) continue;
    // もう一方の軸に誤りがあれば、その仕切りはないものとして区画を測る。
    const other = axis.key === "dividersX" ? "dividersY" : "dividersX";
    const base: BoxParams = basic[other] ? { ...params, [other]: { mode: "even", count: 0 } } : params;
    const smallest = (p: BoxParams) => {
      const l = deriveLayout(p);
      const cells = cellExtents(l);
      const plain = Math.min(...(axis.extent === "x" ? l.compartmentsX : l.compartmentsY));
      const cut = Math.min(...cells.map((c) => c[axis.extent]));
      return { plain, cut };
    };
    const { plain, cut } = smallest(base);
    if (cut >= LIMITS.compartment.min - EPS) continue;
    const where = cut < plain - EPS && plain >= LIMITS.compartment.min - EPS ? "角 R で削られる角の区画" : "区画";
    const layoutParam = params[axis.key];
    let fix = `区画を ${LIMITS.compartment.min} mm 以上にしてください`;
    if (layoutParam.mode === "even") {
      let n = layoutParam.count - 1;
      while (n >= 0 && smallest({ ...base, [axis.key]: { mode: "even", count: n } }).cut < LIMITS.compartment.min - EPS) n--;
      fix = n >= 0 ? `${axis.label}は ${n} 枚までです` : "箱を大きくしてください";
    }
    error(axis.key, `${where}が ${LIMITS.compartment.min} mm 未満です(最小 ${fmtDown(cut)} mm)。${fix}`);
  }
}

function dividerBasics(layout: DividerLayout, inner: number, t: number, label: string): string | null {
  const max = LIMITS.dividerCount.max;
  if (layout.mode === "even") {
    const n = layout.count;
    return Number.isInteger(n) && n >= 0 && n <= max ? null : `${label}の枚数は 0〜${max} の整数にしてください`;
  }
  const ps = layout.positions;
  if (ps.length > max) return `${label}は ${max} 枚までにしてください(今は ${ps.length} 枚)`;
  if (!ps.every(Number.isFinite)) return `${label}の位置を数値で入力してください`;
  if (!ps.every((p) => onStep(p, DIVIDER_STEP))) return `${label}の位置は ${DIVIDER_STEP} mm 単位にしてください`;
  if (ps.some((p, i) => i > 0 && p < ps[i - 1])) return `${label}の位置は小さい順に並べてください`;
  const hi = inner - t;
  if (ps.some((p) => p < -EPS || p > hi + 1e-6)) {
    return `${label}の位置は 0〜${fmt(Math.floor(hi * 10 + 1e-6) / 10)} mm にしてください(内寸 ${fmt(inner)} mm − 板の厚さ ${t} mm)`;
  }
  return null;
}

function checkHandle(params: BoxParams, layout: Layout, error: ErrorFn) {
  const { width, height, top } = params.handle;
  const h = layout.handle!;
  if (h.faces.length === 0) error("handleFaces", "取手穴を開ける面を 1 つ以上選んでください");
  const H = layout.height;
  const faceMax = 2 * h.maxHalfWidth;
  const sideReason = layout.radius >= layout.wall ? "角 R にかからない範囲" : "壁にかからない範囲";
  if (faceMax < LIMITS.handleWidth.min) {
    error(
      "handleWidth",
      `選んだ面は平らな部分が ${fmtDown(faceMax)} mm しかなく、取手穴が入りません。角 R を小さくするか、取手穴の面を変えてください`,
    );
  } else {
    const max = Math.min(LIMITS.handleWidth.max, faceMax);
    error("handleWidth", checkNumber(width, "取手穴の幅", LIMITS.handleWidth.min, max, 1, max < LIMITS.handleWidth.max ? sideReason : undefined));
  }
  const base = layout.wallBase;
  const overBottomRadius = layout.bottomRadius > layout.wall;
  const baseReason = layout.stackable ? "スタックの足にかからない範囲" : overBottomRadius ? "底の角 R にかからない範囲" : "底にかからない範囲";
  const heightMax = Math.min(LIMITS.handleHeight.max, H - base - LIMITS.handleTop.min);
  if (heightMax < LIMITS.handleHeight.min) {
    const room = LIMITS.handleTop.min + LIMITS.handleHeight.min;
    const need = Math.ceil(base + room - 1e-6);
    // 底の角 R がなければ入る高さなら、小さくする方法も示す。
    const orSmaller = overBottomRadius && H - room >= layout.wall ? `。底の角 R を ${fmt(H - room)} mm 以下にしても入ります` : "";
    error("handle", `箱が低く、取手穴が入りません(高さ ${need} mm 以上が必要)${orSmaller}`);
    return;
  }
  const heightMsg = checkNumber(
    height,
    "取手穴の高さ",
    LIMITS.handleHeight.min,
    heightMax,
    1,
    heightMax < LIMITS.handleHeight.max ? baseReason : undefined,
  );
  error("handleHeight", heightMsg);
  if (heightMsg) return;
  error("handleTop", checkNumber(top, "取手穴の位置(上端から)", LIMITS.handleTop.min, H - base - height, 1, baseReason));
}

/** 取手穴の後ろに見える仕切り板の手前側の面の座標。at は穴のある面に突き当たる板。 */
function handleBlockers(layout: Layout, at: readonly number[]): number[] {
  const h = layout.handle!;
  const outline = handleOutline(h);
  return at.filter((p) => {
    // 穴は u = 0 を中心に左右対称なので、面の向きによらず座標をそのまま u として測れる。
    const a = Math.max(p, -h.width / 2);
    const b = Math.min(p + layout.wall, h.width / 2);
    return b - a > EPS && layout.dividerTop > lowestIn(outline, a, b) + EPS;
  });
}

/** 凸多角形の、u ∈ [a, b] の範囲での v の最小値。 */
function lowestIn(poly: Vec2[], a: number, b: number): number {
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const [pu, pv] = poly[i];
    const [qu, qv] = poly[(i + 1) % poly.length];
    if (pu >= a && pu <= b) best = Math.min(best, pv);
    for (const u of [a, b]) {
      if ((pu - u) * (qu - u) < 0) best = Math.min(best, pv + ((u - pu) / (qu - pu)) * (qv - pv));
    }
  }
  return best;
}
