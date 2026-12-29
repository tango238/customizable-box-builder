// params と URL のクエリ文字列の変換。初期値を後で変えても古いリンクの形が変わらないよう、常に全項目を書く。
// 例外は補助ノズル (an) で、オンのときだけ書く。オフのリンクは、この設定ができる前と同じ文字列になる。
import type { DecodedUrl, FieldId, Issue } from "./api";
import {
  type BoxParams,
  DEFAULT_PARAMS,
  type DividerLayout,
  type HandleFace,
  HANDLE_FACES,
  HANDLE_SHAPES,
  LIMITS,
  MATERIALS,
  PATTERN_KINDS,
} from "./params";

/** URL から読む仕切り位置の上限。上限を 1 つ超える分まで読み、枚数の誤りは validate が示す。 */
const MAX_POSITIONS = LIMITS.dividerCount.max + 1;

export function encodeParams(p: BoxParams): string {
  const pairs: [string, string][] = [
    ["w", num(p.width)],
    ["d", num(p.depth)],
    ["h", num(p.height)],
    ...(p.auxNozzle ? [["an", "1"] as [string, string]] : []),
    ["t", num(p.wall)],
    ["r", num(p.radius)],
    ["br", num(p.bottomRadius)],
    ["dxm", p.dividersX.mode],
    ["dx", dividers(p.dividersX)],
    ["dym", p.dividersY.mode],
    ["dy", dividers(p.dividersY)],
    ["dh", p.dividerHeight === null ? "auto" : num(p.dividerHeight)],
    ["he", flag(p.handle.enabled)],
    ["hs", p.handle.shape],
    ["hf", handleFaces(p.handle.faces)],
    ["hw", num(p.handle.width)],
    ["hh", num(p.handle.height)],
    ["ht", num(p.handle.top)],
    ["pk", p.pattern.kind],
    ["ps", num(p.pattern.size)],
    ["pg", num(p.pattern.gap)],
    ["pb", flag(p.pattern.bottom)],
    ["st", flag(p.stackable)],
    ["c", p.color.replace(/^#/, "")],
    ["m", p.material],
  ];
  return pairs.map(([k, v]) => `${k}=${encodeURIComponent(v).replace(/%2C/g, ",")}`).join("&");
}

const num = (n: number) => (Number.isFinite(n) ? String(n) : "");
const flag = (b: boolean) => (b ? "1" : "0");
const dividers = (l: DividerLayout) => (l.mode === "even" ? num(l.count) : l.positions.map(num).join(","));

/** 面を個別に選べるようになる前の値。この 2 組は今も同じ文字列で書き、古いリンクと同じ形を保つ。 */
const FACE_PAIRS: Record<string, HandleFace[]> = { leftRight: ["left", "right"], frontBack: ["front", "back"] };
const handleFaces = (faces: HandleFace[]) => Object.keys(FACE_PAIRS).find((k) => FACE_PAIRS[k].join() === faces.join()) ?? faces.join(",");

export function decodeParams(search: string): DecodedUrl {
  const q = new URLSearchParams(search);
  const issues: Issue[] = [];
  const d = DEFAULT_PARAMS;

  const number = (key: string, fallback: number) => {
    const v = q.get(key);
    return v === null ? fallback : parseNumber(v);
  };
  const choice = <T extends string>(key: string, field: FieldId, label: string, options: readonly T[], fallback: T): T => {
    const v = q.get(key);
    if (v === null) return fallback;
    if ((options as readonly string[]).includes(v)) return v as T;
    issues.push(unreadable(field, label, v));
    return fallback;
  };
  const bool = (key: string, field: FieldId, label: string, fallback: boolean) =>
    choice(key, field, label, ["1", "0"], fallback ? "1" : "0") === "1";
  const divider = (modeKey: string, key: string, field: FieldId, label: string, fallback: DividerLayout): DividerLayout => {
    const rawMode = q.get(modeKey);
    if (rawMode !== null && rawMode !== "even" && rawMode !== "custom") {
      issues.push(unreadable(field, `${label}の並べ方`, rawMode));
      return fallback;
    }
    const mode = rawMode ?? fallback.mode;
    const v = q.get(key);
    if (v === null && mode === fallback.mode) return fallback;
    if (mode === "even") return { mode, count: v === null ? 0 : parseNumber(v) };
    if (v === null || v === "") return { mode, positions: [] };
    const parts = v.split(",", MAX_POSITIONS + 1);
    if (parts.length > MAX_POSITIONS) {
      issues.push({
        severity: "error",
        field,
        message: `URL の${label}の位置が多すぎるため、先頭の ${MAX_POSITIONS} 個だけ読みました`,
      });
    }
    return { mode, positions: parts.slice(0, MAX_POSITIONS).map(parseNumber) };
  };

  const faces = (fallback: HandleFace[]): HandleFace[] => {
    const v = q.get("hf");
    if (v === null) return fallback;
    if (v === "") return [];
    const parts = v.split(",");
    const known = FACE_PAIRS[v] ?? HANDLE_FACES.filter((f) => parts.includes(f));
    if (!FACE_PAIRS[v] && (known.length !== parts.length || new Set(parts).size !== parts.length)) {
      issues.push(unreadable("handleFaces", "取手穴の面", v));
      return fallback;
    }
    return [...known];
  };

  const dh = q.get("dh");
  const color = q.get("c");
  const colorOk = color === null || /^#?[0-9a-fA-F]{6}$/.test(color);
  if (!colorOk) issues.push(unreadable("color", "色", color));

  const params: BoxParams = {
    width: number("w", d.width),
    depth: number("d", d.depth),
    height: number("h", d.height),
    // オフは書かないので、an がなければ初期値によらずオフ。
    auxNozzle: bool("an", "auxNozzle", "補助ノズル", false),
    wall: number("t", d.wall),
    radius: number("r", d.radius),
    // br のない古いリンクは底が角のまま。初期値を変えても形が変わらないよう、初期値ではなく 0 と読む。
    bottomRadius: number("br", 0),
    dividersX: divider("dxm", "dx", "dividersX", "縦の仕切り板", d.dividersX),
    dividersY: divider("dym", "dy", "dividersY", "横の仕切り板", d.dividersY),
    dividerHeight: dh === null ? d.dividerHeight : dh === "auto" ? null : parseNumber(dh),
    handle: {
      enabled: bool("he", "handle", "取手穴", d.handle.enabled),
      shape: choice("hs", "handleShape", "取手穴の形", HANDLE_SHAPES, d.handle.shape),
      faces: faces(d.handle.faces),
      width: number("hw", d.handle.width),
      height: number("hh", d.handle.height),
      top: number("ht", d.handle.top),
    },
    pattern: {
      kind: choice("pk", "pattern", "柄", PATTERN_KINDS, d.pattern.kind),
      size: number("ps", d.pattern.size),
      gap: number("pg", d.pattern.gap),
      bottom: bool("pb", "patternBottom", "底の穴", d.pattern.bottom),
    },
    stackable: bool("st", "stackable", "スタック", d.stackable),
    color: color !== null && colorOk ? `#${color.replace(/^#/, "")}` : d.color,
    material: choice("m", "material", "素材", MATERIALS, d.material),
  };
  return { params, issues };
}

/** 10 進の数だけを数として読む。空や読めない値は NaN にして、validate に誤りとして示させる。 */
function parseNumber(s: string): number {
  if (!/^-?\d+(\.\d+)?$/.test(s)) return NaN;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

function unreadable(field: FieldId, label: string, value: string): Issue {
  const shown = value.length > 20 ? `${value.slice(0, 20)}…` : value;
  return { severity: "error", field, message: `URL の${label}「${shown}」を読めませんでした。初期値にしています` };
}
