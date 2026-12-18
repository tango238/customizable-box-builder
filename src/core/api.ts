// core が画面へ公開する契約。実装は各ファイルにあり、画面はこの型に沿って使う。
import type { BoxParams } from "./params";

/** 入力欄と対応づける識別子。URL のキーの検証結果もこの単位で返す。 */
export type FieldId =
  | "width" | "depth" | "height" | "auxNozzle" | "wall" | "radius" | "bottomRadius"
  | "dividersX" | "dividersY" | "dividerHeight"
  | "handle" | "handleShape" | "handleFaces" | "handleWidth" | "handleHeight" | "handleTop"
  | "pattern" | "patternSize" | "patternGap" | "patternBottom"
  | "stackable" | "color" | "material";

/** error はダウンロードを止める。warning は許可する。note は補足。 */
export interface Issue {
  severity: "error" | "warning" | "note";
  field: FieldId;
  message: string;
}

/** 三角形は外側から見て反時計回り。頂点は共有済み。 */
export interface BoxMesh {
  positions: Float32Array;
  indices: Uint32Array;
  /** mm³ */
  volume: number;
}

/** URL から読めなかった選択肢。その欄を操作するまで error として残す。 */
export interface DecodedUrl {
  params: BoxParams;
  issues: Issue[];
}

/** deriveLayout の結果のうち画面が使う部分。error のある params でも例外を投げず、計算できた値を返す。 */
export interface LayoutSummary {
  /** 開口部の内寸。高さは底の上面から箱の上端まで。 */
  inner: { width: number; depth: number; height: number };
  /** スタック可のときの、足元での内寸 (足の分だけ狭い)。不可なら null。 */
  innerAtFloor: { width: number; depth: number } | null;
  /** 内壁から板の手前側の面までの距離。even も計算済みの値を返す。 */
  dividerPositionsX: number[];
  dividerPositionsY: number[];
  /** 区画の幅。板が n 枚なら n + 1 個。 */
  compartmentsX: number[];
  compartmentsY: number[];
  /** 実際の仕切り板の高さ (底の上面から)。スタックで下げた後の値。 */
  dividerHeight: number;
  /** スタック可のときの、足の高さと、1 段積むごとに増える高さ。不可なら null。 */
  stack: { footHeight: number; pitch: number } | null;
}
