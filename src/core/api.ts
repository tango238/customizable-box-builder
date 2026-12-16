// core が画面へ公開する契約。実装は各ファイルにあり、画面はこの型に沿って使う。
import type { BoxParams } from "./params";

/** 入力欄と対応づける識別子。URL のキーの検証結果もこの単位で返す。 */
export type FieldId =
  | "width" | "depth" | "height" | "wall" | "radius"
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
