// 3MF (コア仕様)。単位は mm、色は basematerials の displaycolor。
import { strToU8, zipSync } from "fflate";
import type { BoxMesh } from "./api";
import type { Material } from "./params";

export interface ThreeMfOptions {
  /** #RRGGBB */
  color: string;
  material: Material;
  name: string;
}

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>`;

const RELS = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>`;

export function to3mf(mesh: BoxMesh, { color, material, name }: ThreeMfOptions): Uint8Array {
  const { positions: p, indices: t } = mesh;
  const parts: string[] = [
    `<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="ja-JP" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">`,
    `<metadata name="Title">${escapeXml(name)}</metadata><metadata name="Application">Box Builder</metadata>`,
    `<resources><basematerials id="1"><base name="${material}" displaycolor="${color.toUpperCase()}FF"/></basematerials>`,
    `<object id="2" type="model" pid="1" pindex="0" name="${escapeXml(name)}"><mesh><vertices>`,
  ];
  for (let i = 0; i < p.length; i += 3) parts.push(`<vertex x="${num(p[i])}" y="${num(p[i + 1])}" z="${num(p[i + 2])}"/>`);
  parts.push("</vertices><triangles>");
  for (let i = 0; i < t.length; i += 3) parts.push(`<triangle v1="${t[i]}" v2="${t[i + 1]}" v3="${t[i + 2]}"/>`);
  parts.push(`</triangles></mesh></object></resources><build><item objectid="2"/></build></model>`);
  return zipSync({
    "[Content_Types].xml": strToU8(CONTENT_TYPES),
    "_rels/.rels": strToU8(RELS),
    "3D/3dmodel.model": strToU8(parts.join("")),
  });
}

/** float32 の値に戻る最短の 10 進表記。STL と同じ座標を読ませるため。 */
function num(v: number): string {
  for (let digits = 7; digits < 9; digits++) {
    const s = trim(v.toPrecision(digits));
    if (Math.fround(Number(s)) === v) return s;
  }
  return trim(v.toPrecision(9));
}

const trim = (s: string) => (s.includes("e") || !s.includes(".") ? s : s.replace(/\.?0+$/, ""));

const escapeXml = (s: string) =>
  s.replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[c]!);
