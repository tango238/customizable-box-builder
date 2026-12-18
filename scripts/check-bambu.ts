// 代表的な箱を 3MF と STL に書き出し、BambuStudio の CLI で読み込みとスライスを確かめる。
// 使い方: pnpm check:bambu [名前の一部 ...]
// 壊した箱 (三角形を 1 枚抜いたもの、1 枚裏返したもの) も必ず流し、検査が失敗を見つけることを確かめる。
// BambuStudio の CLI は裏返った三角形を報告しないので、同じファイルを meshcheck でも調べる。
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import Module from "manifold-3d";
import type { BoxMesh } from "../src/core/api.ts";
import { checkMesh, parse3mf, parseStl } from "../src/core/meshcheck.ts";
import type { BoxParams, Material } from "../src/core/params.ts";
import { SAMPLES } from "../src/core/samples.ts";
import { buildBox } from "../src/core/solid.ts";
import { toStl } from "../src/core/stl.ts";
import { to3mf } from "../src/core/threemf.ts";
import { fitsStandardPlate } from "../src/core/validate.ts";

const APP = "/Applications/BambuStudio.app/Contents";
const BIN = `${APP}/MacOS/BambuStudio`;
const PROFILES = `${APP}/Resources/profiles/BBL`;
const MACHINE = `${PROFILES}/machine/Bambu Lab X2D 0.4 nozzle.json`;
const PROCESS = `${PROFILES}/process/0.20mm Standard @BBL X2D.json`;
const FILAMENTS: Record<Material, string> = {
  PLA: `${PROFILES}/filament/Bambu PLA Basic @BBL X2D 0.4 nozzle.json`,
  PETG: `${PROFILES}/filament/Bambu PETG Basic @BBL X2D 0.4 nozzle.json`,
  TPU: `${PROFILES}/filament/Bambu TPU 95A @BBL X2D 0.4 nozzle.json`,
};

interface Row {
  name: string;
  format: "3mf" | "stl";
  triangles: number;
  problems: string[];
  sliceSeconds: number;
  /** スライサーが使うフィラメントの体積と、箱の体積の比。重さの目安の確かめ用。 */
  fillRatio: number | null;
}

const filter = process.argv.slice(2);
const samples = SAMPLES.filter((s) => filter.length === 0 || filter.some((f) => s.name.includes(f)));
const dir = mkdtempSync(join(tmpdir(), "box-bambu-"));
console.log(`files: ${dir}`);

// 標準設定で置けない大きさの箱は、画面の警告が勧めるとおりスカートをなしにする。プリンターの設定は変えない。
const STANDARD = [MACHINE, PROCESS].join(";");
const noSkirt = join(dir, "process-no-skirt.json");
writeFileSync(noSkirt, JSON.stringify({ ...JSON.parse(readFileSync(PROCESS, "utf8")), skirt_loops: "0" }));
const NO_SKIRT = [MACHINE, noSkirt].join(";");
/** プレートの中央。 */
const PLATE_CENTER = [128, 128] as const;

const wasm = await Module();
wasm.setup();

const rows: Row[] = [];
for (const { name, params } of samples) {
  const mesh = buildBox(wasm, params);
  for (const format of ["3mf", "stl"] as const) rows.push(check(name, format, params, mesh));
}

// 壊した箱: 検査がこれを通したら、検査そのものが壊れている。
const plain = SAMPLES[0];
const whole = buildBox(wasm, plain.params);
const flipped = whole.indices.slice();
[flipped[0], flipped[1]] = [flipped[1], flipped[0]];
const brokenRows = [
  ["broken: 1 triangle removed", { ...whole, indices: whole.indices.slice(3) }],
  ["broken: 1 triangle flipped", { ...whole, indices: flipped }],
].flatMap(([name, mesh]) => (["3mf", "stl"] as const).map((format) => check(name as string, format, plain.params, mesh as BoxMesh)));

console.log("\n| sample | format | triangles | slice s | filament / solid volume | result |");
console.log("| --- | --- | ---: | ---: | ---: | --- |");
for (const r of [...rows, ...brokenRows]) {
  const result = r.problems.length === 0 ? "pass" : `FAIL: ${r.problems.join("; ")}`;
  console.log(`| ${r.name} | ${r.format} | ${r.triangles} | ${r.sliceSeconds.toFixed(1)} | ${r.fillRatio?.toFixed(2) ?? "-"} | ${result} |`);
}
const failed = rows.filter((r) => r.problems.length > 0);
const brokenCaught = brokenRows.every((r) => r.problems.length > 0);
console.log(`\n${rows.length - failed.length}/${rows.length} pass. Broken mesh ${brokenCaught ? "caught" : "NOT caught"}.`);
if (failed.length > 0 || !brokenCaught) process.exit(1);

function check(name: string, format: "3mf" | "stl", params: BoxParams, mesh: BoxMesh): Row {
  const file = join(dir, `${name.replace(/\W+/g, "_")}.${format}`);
  const bytes = format === "3mf" ? to3mf(mesh, { color: params.color, material: params.material, name }) : toStl(mesh);
  writeFileSync(file, bytes);
  const problems: string[] = [];
  const row: Row = { name, format, triangles: mesh.indices.length / 3, problems, sliceSeconds: 0, fillRatio: null };

  const parsed = format === "3mf" ? parse3mf(bytes) : parseStl(bytes);
  const mc = checkMesh(parsed);
  if (mc.badEdges > 0) problems.push(`meshcheck: ${mc.badEdges} bad edges`);
  if (mc.degenerate > 0) problems.push(`meshcheck: ${mc.degenerate} degenerate`);
  if (mc.components !== 1) problems.push(`meshcheck: ${mc.components} components`);
  if ("uniqueVertices" in parsed && !parsed.uniqueVertices) problems.push("meshcheck: duplicate vertices");

  const info = Object.fromEntries(
    [...run(["--info", file]).matchAll(/^(\w+) = +(.+)$/gm)].map(([, k, v]) => [k, v.trim()]),
  );
  const size = [info.size_x, info.size_y, info.size_z].map(Number);
  const want = [params.width, params.depth, params.height];
  if (size.some((v, i) => !(Math.abs(v - want[i]) < 1e-3))) problems.push(`bambu: size ${size.join("×")} != ${want.join("×")}`);
  // manifold = yes は開いた辺があっても出る。open_edges は 0 のとき出力されない。
  if (info.manifold !== "yes") problems.push(`bambu: manifold = ${info.manifold}`);
  if ((info.open_edges ?? "0") !== "0") problems.push(`bambu: open_edges = ${info.open_edges}`);
  if (info.number_of_parts !== "1") problems.push(`bambu: parts = ${info.number_of_parts}`);
  if (!(Math.abs(Number(info.volume) - mesh.volume) < mesh.volume * 1e-3)) problems.push(`bambu: volume ${info.volume} != ${mesh.volume.toFixed(1)}`);

  const out = join(dir, `${name.replace(/\W+/g, "_")}-${format}`);
  mkdirSync(out, { recursive: true });
  // CLI の自動配置は、主ノズルだけで刷るときも両ノズルが届く範囲に箱を置く。主ノズルだけなら、プレートの中央に置いて自動配置を止める。
  const sliced = params.auxNozzle ? file : `${out}-centered.${format}`;
  if (!params.auxNozzle) writeFileSync(sliced, centered(format, bytes, mesh));
  const arrange = params.auxNozzle ? [] : ["--arrange", "0"];
  const settings = fitsStandardPlate(params) ? STANDARD : NO_SKIRT;
  const start = performance.now();
  run(["--load-settings", settings, "--load-filaments", FILAMENTS[params.material], ...arrange, "--slice", "0", "--debug", "2", "--outputdir", out, "--export-3mf", "o.3mf", sliced], true);
  row.sliceSeconds = (performance.now() - start) / 1000;

  let result: { return_code: number; error_string: string; sliced_plates?: { warning_message: string }[] };
  try {
    result = JSON.parse(readFileSync(join(out, "result.json"), "utf8"));
  } catch {
    problems.push("bambu: no result.json");
    return row;
  }
  if (result.return_code !== 0) problems.push(`bambu: return_code ${result.return_code}: ${result.error_string}`);
  for (const plate of result.sliced_plates ?? []) {
    if (plate.warning_message) problems.push(`bambu: warning: ${plate.warning_message}`);
  }
  if (result.return_code !== 0) return row;

  const files = unzipSync(readFileSync(join(out, "o.3mf")));
  const text = (path: string) => (files[path] ? strFromU8(files[path]) : "");
  const stat = text("Metadata/model_settings.config").match(/<mesh_stat [^>]*\/>/)?.[0] ?? "";
  if (!stat) problems.push("bambu: no mesh_stat");
  for (const key of ["edges_fixed", "degenerate_facets", "facets_removed", "facets_reversed", "backwards_edges"]) {
    const v = stat.match(new RegExp(`${key}="(\\d+)"`))?.[1];
    if (v !== "0") problems.push(`bambu: ${key}=${v}`);
  }
  const slice = text("Metadata/slice_info.config");
  if (!slice.includes('key="support_used" value="false"')) problems.push("bambu: support used");
  for (const w of slice.matchAll(/<warning [^>]*>/g)) problems.push(`bambu: slice warning ${w[0]}`);

  const fullGcode = readFileSync(join(out, "plate_1.gcode"), "utf8");
  // result.json の objects は自動配置をしないと出ないので、高さも G-code で測る。
  const slicedHeight = Number(fullGcode.match(/^; max_z_height: ([\d.]+)/m)?.[1]);
  if (!(Math.abs(slicedHeight - params.height) < 1e-2)) problems.push(`bambu: sliced height ${slicedHeight}`);
  // 外周の線の中心は外形より線幅の半分 (約 0.2 mm) 内側を通る。スライサーは置くときに 90° 回すことがある。
  const printed = outerWallExtent(fullGcode);
  const [lo, hi] = [Math.min(params.width, params.depth), Math.max(params.width, params.depth)];
  const [plo, phi] = [Math.min(printed.x, printed.y), Math.max(printed.x, printed.y)];
  if (!(plo > lo - 0.6 && plo < lo && phi > hi - 0.6 && phi < hi)) problems.push(`bambu: printed outer wall ${printed.x.toFixed(2)}×${printed.y.toFixed(2)}`);
  const gcode = fullGcode.slice(0, 200_000);
  const setting = (key: string) => gcode.match(new RegExp(`^; ${key} = (.*)$`, "m"))?.[1];
  if (setting("printer_model") !== "Bambu Lab X2D") problems.push(`bambu: printer ${setting("printer_model")}`);
  if (setting("enable_support") !== "0") problems.push(`bambu: enable_support ${setting("enable_support")}`);
  if (!setting("nozzle_diameter")?.split(",").every((d) => d === "0.4")) problems.push(`bambu: nozzle ${setting("nozzle_diameter")}`);
  // BambuStudio は「cm^3」と書くが値は mm³。
  const filament = Number(gcode.match(/^; total filament volume \[cm\^3\] : ([\d.]+)/m)?.[1]);
  if (filament > 0) row.fillRatio = filament / mesh.volume;
  return row;
}

/** プレートの中央へ動かした写し。書き出したファイルは、箱の底の中央が原点にある。 */
function centered(format: "3mf" | "stl", bytes: Uint8Array, mesh: BoxMesh): Uint8Array {
  const [x, y] = PLATE_CENTER;
  if (format === "stl") return toStl({ ...mesh, positions: mesh.positions.map((v, i) => v + [x, y, 0][i % 3]) });
  const files = unzipSync(bytes);
  const model = strFromU8(files["3D/3dmodel.model"]).replace('<item objectid="2"/>', `<item objectid="2" transform="1 0 0 0 1 0 0 0 1 ${x} ${y} 0"/>`);
  return zipSync({ ...files, "3D/3dmodel.model": strToU8(model) });
}

/** G-code の外周 (Outer wall) を押し出す動きの x, y の幅。円弧 (G2 / G3) は膨らみも含める。 */
function outerWallExtent(gcode: string): { x: number; y: number } {
  let feature = "";
  let [x, y] = [NaN, NaN];
  let [minX, maxX, minY, maxY] = [Infinity, -Infinity, Infinity, -Infinity];
  const add = (px: number, py: number) => {
    minX = Math.min(minX, px);
    maxX = Math.max(maxX, px);
    minY = Math.min(minY, py);
    maxY = Math.max(maxY, py);
  };
  for (const line of gcode.split("\n")) {
    if (line.startsWith("; FEATURE: ")) feature = line.slice(11).trim();
    const cmd = line.match(/^G([0-3]) (.*)/);
    if (!cmd) continue;
    const word = (k: string) => {
      const m = cmd[2].split(";")[0].match(new RegExp(`(?:^|\\s)${k}(-?[\\d.]+)`));
      return m ? Number(m[1]) : undefined;
    };
    const [nx, ny, e] = [word("X") ?? x, word("Y") ?? y, word("E") ?? 0];
    if (feature === "Outer wall" && e > 0 && Number.isFinite(x)) {
      add(x, y);
      add(nx, ny);
      if (cmd[1] === "2" || cmd[1] === "3") {
        // 中心 (x + I, y + J) の円のうち、なぞった範囲にある上下左右の端。
        const [cx, cy] = [x + (word("I") ?? 0), y + (word("J") ?? 0)];
        const r = Math.hypot(x - cx, y - cy);
        const a0 = Math.atan2(y - cy, x - cx);
        let sweep = Math.atan2(ny - cy, nx - cx) - a0;
        if (cmd[1] === "3" && sweep <= 0) sweep += 2 * Math.PI;
        if (cmd[1] === "2" && sweep >= 0) sweep -= 2 * Math.PI;
        for (let k = -8; k <= 8; k++) {
          const a = (k * Math.PI) / 2;
          const t = (a - a0) / sweep;
          if (t > 0 && t < 1) add(cx + r * Math.cos(a), cy + r * Math.sin(a));
        }
      }
    }
    [x, y] = [nx, ny];
  }
  return { x: maxX - minX, y: maxY - minY };
}

function run(args: string[], allowFailure = false): string {
  try {
    // CLI は作業ディレクトリにも result.json を書くので、一時ディレクトリで動かす。
    return execFileSync(BIN, args, { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 15 * 60_000, maxBuffer: 1 << 28 });
  } catch (e) {
    if (!allowFailure) throw e;
    return "";
  }
}
