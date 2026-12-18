// BambuStudio の CLI で、底面の大きさごとにスライスできるかを調べる。docs/design.md「印刷できる大きさ」の実測に使う。
// 使い方: pnpm probe:plate <case> <幅>x<奥行き>[x<高さ>] ...
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import Module from "manifold-3d";
import { box } from "../src/core/samples.ts";
import { buildBox } from "../src/core/solid.ts";
import { to3mf } from "../src/core/threemf.ts";

const APP = "/Applications/BambuStudio.app/Contents";
const BIN = `${APP}/MacOS/BambuStudio`;
const PROFILES = `${APP}/Resources/profiles/BBL`;
const MACHINE = `${PROFILES}/machine/Bambu Lab X2D 0.4 nozzle.json`;
const PROCESS = `${PROFILES}/process/0.20mm Standard @BBL X2D.json`;
const PLA = `${PROFILES}/filament/Bambu PLA Basic @BBL X2D 0.4 nozzle.json`;

const dir = mkdtempSync(join(tmpdir(), "box-probe-"));
const override = (path: string, name: string, values: object) => {
  const out = join(dir, name);
  writeFileSync(out, JSON.stringify({ ...JSON.parse(readFileSync(path, "utf8")), ...values }));
  return out;
};

interface Case {
  machine?: object;
  process?: object;
  /** 箱の中央を置くプレート上の位置。指定すると自動配置をしない。 */
  at?: [number, number];
}
const NO_SKIRT = { skirt_loops: "0" };
const FULL = "0x0,256x0,256x256,0x256";
const AUX = "20.5x0,256x0,256x256,20.5x256";
// CLI は箱を補助ノズルに割り当てられないので、印刷に使う 1 番のノズルの範囲を補助ノズルのものに入れ替えて確かめる。
const AUX_REACH = { extruder_printable_area: [AUX, FULL], extruder_printable_height: ["256", "261"] };
const CASES: Record<string, Case> = {
  center: { at: [128, 128] },
  "center-no-skirt": { at: [128, 128], process: NO_SKIRT },
  arrange: {},
  "arrange-no-skirt": { process: NO_SKIRT },
  "aux-center": { at: [128, 128], machine: AUX_REACH },
  "aux-right": { at: [138.25, 128], machine: AUX_REACH, process: NO_SKIRT },
};

const [caseName, ...sizes] = process.argv.slice(2);
const c = CASES[caseName];
if (!c) throw new Error(`case: ${Object.keys(CASES).join(", ")}`);
const settings = [
  c.machine ? override(MACHINE, "machine.json", c.machine) : MACHINE,
  c.process ? override(PROCESS, "process.json", c.process) : PROCESS,
].join(";");

const wasm = await Module();
wasm.setup();
for (const size of sizes) {
  const [width, depth, height = 20] = size.split("x").map(Number);
  const params = box({ width, depth, height });
  const file = join(dir, `${size}.3mf`);
  writeFileSync(file, placed(to3mf(buildBox(wasm, params), { color: params.color, material: params.material, name: size }), c.at));
  const out = join(dir, size);
  mkdirSync(out);
  try {
    execFileSync(
      BIN,
      ["--load-settings", settings, "--load-filaments", PLA, ...(c.at ? ["--arrange", "0"] : []), "--slice", "0", "--debug", "2", "--outputdir", out, "--export-3mf", "o.3mf", file],
      { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 15 * 60_000, maxBuffer: 1 << 28 },
    );
  } catch {
    // 失敗の理由は result.json に出る。
  }
  let line = "no result.json";
  try {
    const r = JSON.parse(readFileSync(join(out, "result.json"), "utf8"));
    line = r.return_code === 0 ? `ok ${extent(readFileSync(join(out, "plate_1.gcode"), "utf8"))}` : `FAIL ${r.return_code}: ${r.error_string}`;
    const warn = (r.sliced_plates ?? []).map((p: { warning_message: string }) => p.warning_message).filter(Boolean);
    if (warn.length) line += ` warning: ${warn.join("; ")}`;
  } catch {}
  console.log(`${caseName} ${size}: ${line}`);
}
console.log(`files: ${dir}`);

function placed(bytes: Uint8Array, at?: [number, number]): Uint8Array {
  if (!at) return bytes;
  const files = unzipSync(bytes);
  const model = strFromU8(files["3D/3dmodel.model"]).replace('<item objectid="2"/>', `<item objectid="2" transform="1 0 0 0 1 0 0 0 1 ${at[0]} ${at[1]} 0"/>`);
  return zipSync({ ...files, "3D/3dmodel.model": strToU8(model) });
}

/** 外周を押し出した範囲。 */
function extent(gcode: string): string {
  let feature = "";
  let [x, y] = [NaN, NaN];
  let [minX, maxX, minY, maxY] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const l of gcode.split("\n")) {
    if (l.startsWith("; FEATURE: ")) feature = l.slice(11).trim();
    const m = l.match(/^G[0-3] ([^;]*)/);
    if (!m) continue;
    const w = (k: string) => Number(m[1].match(new RegExp(`(?:^|\\s)${k}(-?[\\d.]+)`))?.[1] ?? NaN);
    const [nx, ny] = [Number.isNaN(w("X")) ? x : w("X"), Number.isNaN(w("Y")) ? y : w("Y")];
    if (feature === "Outer wall" && w("E") > 0) {
      minX = Math.min(minX, x, nx);
      maxX = Math.max(maxX, x, nx);
      minY = Math.min(minY, y, ny);
      maxY = Math.max(maxY, y, ny);
    }
    [x, y] = [nx, ny];
  }
  const head = gcode.slice(0, 300_000);
  const s = (k: string) => head.match(new RegExp(`^; ${k} = (.*)$`, "m"))?.[1];
  return `x ${minX.toFixed(1)}..${maxX.toFixed(1)} y ${minY.toFixed(1)}..${maxY.toFixed(1)} skirt_loops=${s("skirt_loops")}`;
}
