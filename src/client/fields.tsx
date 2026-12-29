import { useId, useState, type InputHTMLAttributes, type ReactNode } from "react";
import type { FieldId, Issue } from "../core/api";

export const fieldDomId = (field: FieldId) => `f-${field}`;
const issuesId = (id: string) => `${id}-issues`;

const SEVERITY_LABEL: Record<Issue["severity"], string> = { error: "エラー", warning: "注意", note: "" };

/** 全角の数字も読む。空や数でない文字は NaN。範囲外でもそのまま返す。 */
export function parseNumber(text: string): number {
  const s = text.replace(/[０-９．－]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).trim();
  return s === "" ? NaN : Number(s);
}

export const formatNumber = (v: number) => (Number.isFinite(v) ? String(Math.round(v * 100) / 100) : "");
const sameNumber = (a: number, b: number) => a === b || (Number.isNaN(a) && Number.isNaN(b));

export function focusField(field: FieldId): void {
  const el = document.getElementById(fieldDomId(field));
  if (!el) return;
  const target = el.matches("input, button")
    ? el
    : ["input[type=text]:not(:disabled)", "input:checked", "input:not(:disabled)"]
        .map((s) => el.querySelector<HTMLElement>(s))
        .find(Boolean);
  target?.scrollIntoView({ block: "center" });
  target?.focus({ preventScroll: true });
}

export function IssueList({ id, issues }: { id: string; issues: Issue[] }) {
  if (!issues.length) return null;
  return (
    <ul id={id} className="issues">
      {issues.map((issue, i) => (
        <li key={i} className={`issue ${issue.severity}`}>
          {SEVERITY_LABEL[issue.severity] && <strong>{SEVERITY_LABEL[issue.severity]} </strong>}
          {issue.message}
        </li>
      ))}
    </ul>
  );
}

const describedBy = (...ids: (string | false | undefined)[]) => ids.filter(Boolean).join(" ") || undefined;
const hasError = (issues: Issue[]) => issues.some((i) => i.severity === "error") || undefined;

type NumberInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "step"> & {
  value: number;
  step: number;
  onValue(value: number): void;
};

/** 打った文字をそのまま残す数値欄。"12." や範囲外の値も直さない。 */
export function NumberInput({ value, step, onValue, ...rest }: NumberInputProps) {
  const [text, setText] = useState(() => formatNumber(value));
  // 外から値が変わったとき (スライダー・初期化・URL) だけ表示を書き換える。
  const shown = sameNumber(parseNumber(text), value) ? text : formatNumber(value);
  return (
    <input
      {...rest}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      spellCheck={false}
      value={shown}
      onChange={(e) => {
        setText(e.target.value);
        onValue(parseNumber(e.target.value));
      }}
      onKeyDown={(e) => {
        if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
        e.preventDefault();
        const base = Number.isFinite(value) ? value : 0;
        onValue(Math.round((base + (e.key === "ArrowUp" ? step : -step)) * 100) / 100);
      }}
    />
  );
}

interface NumberFieldProps {
  field: FieldId;
  /** 同じ欄が複数あるときだけ指定する。 */
  id?: string;
  label: string;
  value: number;
  onChange(value: number): void;
  min: number;
  /** 表示する範囲の上限。なければ「以上」と出す。 */
  max?: number;
  /** スライダーの上限。max と違うときだけ指定する。 */
  sliderMax?: number;
  step: number;
  unit: string;
  issues: Issue[];
  disabled?: boolean;
  hint?: ReactNode;
}

export function NumberField(p: NumberFieldProps) {
  const id = p.id ?? fieldDomId(p.field);
  const rangeId = `${id}-range`;
  const sliderMax = p.sliderMax ?? p.max ?? p.min;
  return (
    <div className="field number-field">
      <div className="field-row">
        <label htmlFor={id}>{p.label}</label>
        <span className="range" id={rangeId}>
          {p.max === undefined ? `${p.min} ${p.unit} 以上` : `${p.min}〜${formatNumber(p.max)} ${p.unit}`}
        </span>
        <span className="with-unit">
          <NumberInput
            id={id}
            value={p.value}
            step={p.step}
            onValue={p.onChange}
            disabled={p.disabled}
            aria-invalid={hasError(p.issues)}
            aria-describedby={describedBy(rangeId, p.hint !== undefined && `${id}-hint`, p.issues.length > 0 && issuesId(id))}
          />
          <span className="unit">{p.unit}</span>
        </span>
      </div>
      <input
        type="range"
        className="slider"
        aria-label={`${p.label} (スライダー)`}
        min={p.min}
        max={sliderMax}
        step={p.step}
        value={Number.isFinite(p.value) ? p.value : p.min}
        disabled={p.disabled}
        onChange={(e) => p.onChange(Number(e.target.value))}
      />
      {p.hint !== undefined && (
        <p className="hint" id={`${id}-hint`}>
          {p.hint}
        </p>
      )}
      <IssueList id={issuesId(id)} issues={p.issues} />
    </div>
  );
}

export interface Option<T> {
  value: T;
  label: string;
  icon?: ReactNode;
}

/** 横並びの選択肢。選び直しても onChange を呼ぶ (URL の問題を消すため)。 */
export function Choice<T extends string | number>(p: {
  field: FieldId;
  id?: string;
  label: string;
  options: readonly Option<T>[];
  value: T;
  onChange(value: T): void;
  issues: Issue[];
}) {
  const name = useId();
  const id = p.id ?? fieldDomId(p.field);
  return (
    <fieldset
      className="field choice"
      id={id}
      role="radiogroup"
      aria-labelledby={`${id}-legend`}
      aria-invalid={hasError(p.issues)}
      aria-describedby={describedBy(p.issues.length > 0 && issuesId(id))}
    >
      <legend id={`${id}-legend`}>{p.label}</legend>
      <div className={p.options.some((o) => o.icon) ? "segmented with-icons" : "segmented"}>
        {p.options.map((o) => (
          <label key={String(o.value)} className="segment">
            <input
              type="radio"
              name={name}
              checked={o.value === p.value}
              onChange={() => p.onChange(o.value)}
              onClick={() => o.value === p.value && p.onChange(o.value)}
            />
            <span>
              {o.icon}
              {o.label}
            </span>
          </label>
        ))}
      </div>
      <IssueList id={issuesId(id)} issues={p.issues} />
    </fieldset>
  );
}

/** 横並びの選択肢を、いくつでも選べるもの。選んだ値は options の順で返す。 */
export function MultiChoice<T extends string>(p: {
  field: FieldId;
  label: string;
  options: readonly Option<T>[];
  value: readonly T[];
  onChange(value: T[]): void;
  issues: Issue[];
}) {
  const id = fieldDomId(p.field);
  return (
    <fieldset
      className="field choice"
      id={id}
      aria-labelledby={`${id}-legend`}
      aria-invalid={hasError(p.issues)}
      aria-describedby={describedBy(p.issues.length > 0 && issuesId(id))}
    >
      <legend id={`${id}-legend`}>{p.label}</legend>
      <div className="segmented">
        {p.options.map((o) => (
          <label key={o.value} className="segment">
            <input
              type="checkbox"
              checked={p.value.includes(o.value)}
              onChange={(e) => p.onChange(p.options.map((x) => x.value).filter((v) => (v === o.value ? e.target.checked : p.value.includes(v))))}
            />
            <span>
              {o.icon}
              {o.label}
            </span>
          </label>
        ))}
      </div>
      <IssueList id={issuesId(id)} issues={p.issues} />
    </fieldset>
  );
}

export function Check(p: { field: FieldId; label: string; checked: boolean; onChange(checked: boolean): void; issues: Issue[]; hint?: ReactNode }) {
  const id = fieldDomId(p.field);
  return (
    <div className="field check">
      <label className="check-row">
        <input
          type="checkbox"
          id={id}
          checked={p.checked}
          onChange={(e) => p.onChange(e.target.checked)}
          aria-invalid={hasError(p.issues)}
          aria-describedby={describedBy(p.hint !== undefined && `${id}-hint`, p.issues.length > 0 && issuesId(id))}
        />
        <span>{p.label}</span>
      </label>
      {p.hint !== undefined && (
        <p className="hint" id={`${id}-hint`}>
          {p.hint}
        </p>
      )}
      <IssueList id={issuesId(id)} issues={p.issues} />
    </div>
  );
}
