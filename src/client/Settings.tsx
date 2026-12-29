import type { Dispatch, ReactNode } from "react";
import type { FieldId, Issue } from "../core/api";
import type { Layout } from "../core/layout";
import {
  BUILD_VOLUMES,
  buildVolume,
  DIVIDER_STEP,
  LIMITS,
  MATERIALS,
  maxSide,
  RADIUS_STEP,
  WALLS,
  type BoxParams,
  type HandleFace,
  type HandleShape,
  type PatternKind,
} from "../core/params";
import { Check, Choice, fieldDomId, formatNumber, IssueList, MultiChoice, NumberField, NumberInput, type Option } from "./fields";
import { HANDLE_ICONS, PATTERN_ICONS } from "./icons";
import { dividerField, dividerPositions, type Action, type Axis, type ParamsPatch } from "./state";

interface Props {
  params: BoxParams;
  layout: Layout;
  issuesFor(field: FieldId): Issue[];
  dispatch: Dispatch<Action>;
}

const PATTERNS: Option<PatternKind>[] = [
  { value: "none", label: "なし", icon: PATTERN_ICONS.none },
  { value: "square", label: "四角", icon: PATTERN_ICONS.square },
  { value: "circle", label: "丸", icon: PATTERN_ICONS.circle },
  { value: "hexagon", label: "ヘキサゴン", icon: PATTERN_ICONS.hexagon },
  { value: "yagasuri", label: "矢絣", icon: PATTERN_ICONS.yagasuri },
];

const HANDLE_SHAPES: Option<HandleShape>[] = [
  { value: "roundedRect", label: "角丸", icon: HANDLE_ICONS.roundedRect },
  { value: "oval", label: "長円", icon: HANDLE_ICONS.oval },
  { value: "half", label: "半円", icon: HANDLE_ICONS.half },
  { value: "arch", label: "アーチ", icon: HANDLE_ICONS.arch },
  { value: "trapezoid", label: "台形", icon: HANDLE_ICONS.trapezoid },
  { value: "hexagon", label: "六角形", icon: HANDLE_ICONS.hexagon },
];

const HANDLE_FACES: Option<HandleFace>[] = [
  { value: "left", label: "左" },
  { value: "right", label: "右" },
  { value: "front", label: "手前" },
  { value: "back", label: "奥" },
];

const WALL_OPTIONS: Option<number>[] = WALLS.map((w) => ({ value: w, label: `${w} mm` }));
const MATERIAL_OPTIONS = MATERIALS.map((m) => ({ value: m, label: m }));

const PALETTE = [
  { name: "白", hex: "#F2F2F0" },
  { name: "黒", hex: "#1B1B1B" },
  { name: "グレー", hex: "#8E8E8C" },
  { name: "ベージュ", hex: "#D9C7A3" },
  { name: "赤", hex: "#C8102E" },
  { name: "オレンジ", hex: "#F28C28" },
  { name: "黄", hex: "#F5D33B" },
  { name: "緑", hex: "#2E9E4F" },
  { name: "水色", hex: "#5BB8E8" },
  { name: "青", hex: "#1F5FBF" },
  { name: "紫", hex: "#7653B5" },
  { name: "ピンク", hex: "#F29CB5" },
];

/** 寸法から決まる上限 (cap を超えない)。入力途中などで計算できなければ undefined。刻みに乗る値へ切り下げる。 */
function upTo(computed: number, cap: number, min: number, step = 1): number | undefined {
  if (!Number.isFinite(computed) || computed < min) return undefined;
  return Math.min(cap, Math.floor(computed / step + 1e-6) * step);
}

export function Settings({ params: p, layout, issuesFor, dispatch }: Props) {
  const edit = (field: FieldId, patch: ParamsPatch) => dispatch({ type: "edit", field, patch });
  const mm = (field: FieldId, label: string, value: number, set: (v: number) => void, min: number, max: number | undefined, extra: Partial<Parameters<typeof NumberField>[0]> = {}) => (
    <NumberField field={field} label={label} value={value} onChange={set} min={min} max={max} step={1} unit="mm" issues={issuesFor(field)} {...extra} />
  );
  const hasIssues = (fields: FieldId[]) => fields.some((f) => issuesFor(f).length > 0);

  const count = (axis: Axis) => dividerPositions(p, axis).length;
  const patternInUse = p.pattern.kind !== "none" || p.pattern.bottom;
  const h = p.handle;
  const handleRoom = layout.height - layout.wallBase - LIMITS.handleTop.min;
  const topMax = upTo(handleRoom + LIMITS.handleTop.min - h.height, Infinity, LIMITS.handleTop.min);
  const volume = buildVolume(p.auxNozzle);

  return (
    <div className="settings">
      <Section title="箱">
        {mm("width", "横幅", p.width, (width) => edit("width", { width }), LIMITS.width.min, maxSide(volume, p.depth))}
        {mm("depth", "奥行き", p.depth, (depth) => edit("depth", { depth }), LIMITS.depth.min, maxSide(volume, p.width))}
        {mm("height", "高さ", p.height, (height) => edit("height", { height }), LIMITS.height.min, volume.height)}
        <Check
          field="auxNozzle"
          label="補助ノズルを使う(サポート材など)"
          hint={p.auxNozzle ? `上限が ${BUILD_VOLUMES.aux.short} × ${BUILD_VOLUMES.aux.long} × ${BUILD_VOLUMES.aux.height} mm になります。` : undefined}
          checked={p.auxNozzle}
          onChange={(auxNozzle) => edit("auxNozzle", { auxNozzle })}
          issues={issuesFor("auxNozzle")}
        />
        <Choice field="wall" label="壁の厚さ" options={WALL_OPTIONS} value={p.wall} onChange={(wall) => edit("wall", { wall })} issues={issuesFor("wall")} />
        {mm("radius", "角 R", p.radius, (radius) => edit("radius", { radius }), 0, upTo(Math.min(p.width, p.depth) / 2, Infinity, 0, RADIUS_STEP) ?? volume.long / 2, {
          step: RADIUS_STEP,
        })}
        {mm("bottomRadius", "底の角 R", p.bottomRadius, (bottomRadius) => edit("bottomRadius", { bottomRadius }), LIMITS.bottomRadius.min, upTo(layout.maxBottomRadius, Infinity, 0, RADIUS_STEP) ?? LIMITS.bottomRadius.max, {
          step: RADIUS_STEP,
          disabled: p.stackable,
          hint: p.stackable ? "底が積むための足の形になるので、スタックとは同時に使えません。値は残ります。" : "底と側面の境目を丸めます。",
        })}
      </Section>

      <Section title="仕切り板">
        <Dividers axis="X" title="縦方向" description="前後に通し、左右に区切ります" from="左の内壁から板の左の面まで" params={p} layout={layout} issues={issuesFor("dividersX")} dispatch={dispatch} />
        <Dividers axis="Y" title="横方向" description="左右に通し、前後に区切ります" from="手前の内壁から板の手前の面まで" params={p} layout={layout} issues={issuesFor("dividersY")} dispatch={dispatch} />
        {(count("X") + count("Y") > 0 || hasIssues(["dividerHeight"])) && <DividerHeight params={p} layout={layout} issues={issuesFor("dividerHeight")} edit={edit} />}
      </Section>

      <Section title="取手穴">
        <Check field="handle" label="取手穴を開ける" checked={h.enabled} onChange={(enabled) => edit("handle", { handle: { enabled } })} issues={issuesFor("handle")} />
        {(h.enabled || hasIssues(["handleShape", "handleFaces", "handleWidth", "handleHeight", "handleTop"])) && (
          <>
            <Choice field="handleShape" label="形" options={HANDLE_SHAPES} value={h.shape} onChange={(shape) => edit("handleShape", { handle: { shape } })} issues={issuesFor("handleShape")} />
            <MultiChoice field="handleFaces" label="開ける面(いくつでも)" options={HANDLE_FACES} value={h.faces} onChange={(faces) => edit("handleFaces", { handle: { faces } })} issues={issuesFor("handleFaces")} />
            {mm("handleWidth", "幅", h.width, (width) => edit("handleWidth", { handle: { width } }), LIMITS.handleWidth.min, upTo(2 * (layout.handle?.maxHalfWidth ?? NaN), LIMITS.handleWidth.max, LIMITS.handleWidth.min) ?? LIMITS.handleWidth.max)}
            {mm("handleHeight", "高さ", h.height, (height) => edit("handleHeight", { handle: { height } }), LIMITS.handleHeight.min, upTo(handleRoom, LIMITS.handleHeight.max, LIMITS.handleHeight.min) ?? LIMITS.handleHeight.max)}
            {mm("handleTop", "箱の上端から穴まで", h.top, (top) => edit("handleTop", { handle: { top } }), LIMITS.handleTop.min, topMax, { sliderMax: topMax ?? 60 })}
          </>
        )}
      </Section>

      <Section title="柄">
        <Choice field="pattern" label="側面の柄" options={PATTERNS} value={p.pattern.kind} onChange={(kind) => edit("pattern", { pattern: { kind } })} issues={issuesFor("pattern")} />
        <Check
          field="patternBottom"
          label="底にも穴を開ける"
          hint="柄が「なし」のときは丸い穴になります。"
          checked={p.pattern.bottom}
          onChange={(bottom) => edit("patternBottom", { pattern: { bottom } })}
          issues={issuesFor("patternBottom")}
        />
        {mm("patternSize", "穴の大きさ", p.pattern.size, (size) => edit("patternSize", { pattern: { size } }), LIMITS.patternSize.min, LIMITS.patternSize.max, {
          disabled: !patternInUse,
          hint: "穴 1 つの横幅です。",
        })}
        {mm("patternGap", "穴の間隔", p.pattern.gap, (gap) => edit("patternGap", { pattern: { gap } }), LIMITS.patternGap.min, LIMITS.patternGap.max, { disabled: !patternInUse })}
      </Section>

      <Section title="スタック">
        <Check
          field="stackable"
          label="積み重ねられるようにする"
          hint="底に足を付け、下の箱の口にはめて積みます。"
          checked={p.stackable}
          onChange={(stackable) => edit("stackable", { stackable })}
          issues={issuesFor("stackable")}
        />
        {layout.stack && (
          <p className="hint">
            足の高さは {formatNumber(layout.stack.footHeight)} mm です。1 段積むごとに {formatNumber(layout.stack.pitch)} mm 高くなります。
          </p>
        )}
      </Section>

      <Section title="色と素材">
        <ColorField value={p.color} onChange={(color) => edit("color", { color })} issues={issuesFor("color")} />
        <Choice field="material" label="素材" options={MATERIAL_OPTIONS} value={p.material} onChange={(material) => edit("material", { material })} issues={issuesFor("material")} />
      </Section>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="section">
      <h2>{title}</h2>
      {children}
    </section>
  );
}

function Dividers(props: { axis: Axis; title: string; description: string; from: string; params: BoxParams; layout: Layout; issues: Issue[]; dispatch: Dispatch<Action> }) {
  const { axis, params, layout, issues, dispatch } = props;
  const field = dividerField(axis);
  const d = params[field];
  const positions = dividerPositions(params, axis);
  const count = d.mode === "even" ? d.count : d.positions.length;
  const plates = positions.length > 0 && positions.length <= LIMITS.dividerCount.max;
  const compartments = axis === "X" ? layout.compartmentsX : layout.compartmentsY;
  const inner = axis === "X" ? layout.inner.width : layout.inner.depth;
  const id = fieldDomId(field);
  const platesIssues = `${id}-plates-issues`;
  const invalid = issues.some((x) => x.severity === "error") || undefined;
  return (
    <div className="divider-axis">
      <NumberField
        field={field}
        label={`${props.title}の枚数`}
        hint={props.description}
        value={count}
        onChange={(n) => dispatch({ type: "dividerCount", axis, count: n })}
        min={LIMITS.dividerCount.min}
        max={LIMITS.dividerCount.max}
        step={1}
        unit="枚"
        issues={plates ? [] : issues}
      />
      {plates && (
        <div className="plates" role="group" aria-labelledby={`${id}-plates-title`}>
          <p className="plates-title" id={`${id}-plates-title`}>
            {props.from}
            {Number.isFinite(inner) && <span className="range"> 0〜{formatNumber(Math.floor((inner - params.wall) * 10 + 1e-6) / 10)} mm</span>}
          </p>
          <ol className="plate-list">
            {positions.map((v, i) => (
              <li key={i} className="plate">
                <label htmlFor={`${id}-${i}`}>{i + 1} 枚目</label>
                <span className="with-unit">
                  <NumberInput
                    id={`${id}-${i}`}
                    value={v}
                    step={DIVIDER_STEP}
                    onValue={(value) => dispatch({ type: "dividerPosition", axis, index: i, value })}
                    aria-invalid={invalid}
                    aria-describedby={issues.length ? platesIssues : undefined}
                  />
                  <span className="unit">mm</span>
                </span>
              </li>
            ))}
          </ol>
          <div className="plates-footer">
            <p className="compartments">
              区画の幅{" "}
              {compartments.map((w, i) => (
                <span key={i} className={w < LIMITS.compartment.min ? "too-small" : undefined}>
                  {i > 0 && " / "}
                  {Number.isFinite(w) ? formatNumber(Math.round(w * 10) / 10) : "—"}
                </span>
              ))}{" "}
              mm
            </p>
            <button type="button" className="button small" disabled={d.mode === "even"} onClick={() => dispatch({ type: "dividersEven", axis })}>
              等間隔に戻す
            </button>
          </div>
          <IssueList id={platesIssues} issues={issues} />
        </div>
      )}
    </div>
  );
}

function DividerHeight({ params: p, layout, issues, edit }: { params: BoxParams; layout: Layout; issues: Issue[]; edit(field: FieldId, patch: ParamsPatch): void }) {
  const id = fieldDomId("dividerHeight");
  const max = upTo(layout.maxDividerHeight, Infinity, LIMITS.dividerHeight.min, DIVIDER_STEP);
  return (
    <div className="divider-height" id={id}>
      <Choice
        field="dividerHeight"
        id={`${id}-mode`}
        label="仕切り板の高さ"
        options={[
          { value: "top", label: "上端まで" },
          { value: "custom", label: "高さを指定" },
        ]}
        value={p.dividerHeight === null ? "top" : "custom"}
        onChange={(mode) => edit("dividerHeight", { dividerHeight: mode === "top" ? null : Math.floor(max ?? LIMITS.dividerHeight.min) })}
        issues={p.dividerHeight === null ? issues : []}
      />
      {p.dividerHeight !== null && (
        <NumberField
          field="dividerHeight"
          id={`${id}-mm`}
          label="底の上面からの高さ"
          value={p.dividerHeight}
          onChange={(dividerHeight) => edit("dividerHeight", { dividerHeight })}
          min={LIMITS.dividerHeight.min}
          max={max}
          sliderMax={max ?? 100}
          step={1}
          unit="mm"
          issues={issues}
        />
      )}
      {p.dividerHeight === null && layout.stack && Number.isFinite(layout.dividerHeight) && (
        <p className="hint">積んだときに上の箱に当たらないよう低くします。実際の高さは {formatNumber(Math.round(layout.dividerHeight * 10) / 10)} mm です。</p>
      )}
    </div>
  );
}

function ColorField({ value, onChange, issues }: { value: string; onChange(hex: string): void; issues: Issue[] }) {
  const id = fieldDomId("color");
  const named = PALETTE.find((c) => c.hex === value.toUpperCase());
  const valid = /^#[0-9a-f]{6}$/i.test(value);
  return (
    <fieldset className="field color-field" aria-describedby={issues.length ? `${id}-issues` : undefined}>
      <legend>色</legend>
      <div className="swatches" role="radiogroup" aria-label="よく使う色">
        {PALETTE.map((c) => (
          <label key={c.hex} className="swatch" title={c.name}>
            <input type="radio" name="color" checked={c === named} onChange={() => onChange(c.hex)} onClick={() => c === named && onChange(c.hex)} />
            <span className="swatch-chip" style={{ background: c.hex }} />
            <span className="visually-hidden">{c.name}</span>
          </label>
        ))}
      </div>
      <div className="color-row">
        <input
          type="color"
          id={id}
          aria-label="色を自由に選ぶ"
          value={valid ? value.toLowerCase() : "#000000"}
          onChange={(e) => onChange(e.target.value.toUpperCase())}
          aria-invalid={issues.some((i) => i.severity === "error") || undefined}
        />
        <span>
          {named?.name ?? "指定の色"} <span className="hex">{value}</span>
        </span>
      </div>
      <IssueList id={`${id}-issues`} issues={issues} />
    </fieldset>
  );
}
