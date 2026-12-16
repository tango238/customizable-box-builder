import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DirectionalLight,
  GridHelper,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Object3D,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
  type Material,
} from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";
import { LineSegments2 } from "three/addons/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/addons/lines/LineSegmentsGeometry.js";
import type { Model } from "./state";

export type View = "iso" | "front" | "top" | "bottom";

/** 注視点からカメラへの向き。y は奥が正なので、手前から見るときは -y。 */
const DIRECTIONS: Record<View, Vector3> = {
  iso: new Vector3(0.9, -1.5, 1.1).normalize(),
  front: new Vector3(0, -1, 0),
  top: new Vector3(0, -1e-4, 1).normalize(),
  bottom: new Vector3(0, -1e-4, -1).normalize(),
};

const THEMES = {
  light: { grid: 0xd2cec6, axis: 0xa39e94, label: "#6b675f" },
  dark: { grid: 0x403d38, axis: 0x5f5b53, label: "#a8a49c" },
};

const LABEL_FONT = '600 96px system-ui, -apple-system, "Hiragino Sans", "Yu Gothic UI", Meiryo, sans-serif';

/** three.js の表示。描くのは何かが変わったときだけ。 */
export class Viewer {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(35, 1, 1, 20000);
  private readonly controls: OrbitControls;
  private readonly box = new Group();
  private readonly ground = new Group();
  private readonly surface = new MeshLambertMaterial({ flatShading: true, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
  /** 1 px の線は高解像度の画面で細すぎるので、太さを CSS px で指定できる線を使う。 */
  private readonly lines = new LineMaterial({ linewidth: 1.2 });
  private readonly size = new Vector3();
  private readonly center = new Vector3();
  private fittedRadius: number | null = null;
  private theme: keyof typeof THEMES = "light";
  private frame = 0;
  private readonly observer: ResizeObserver;
  private unwatchDpr = () => {};

  /** WebGL が使えなければ例外を投げる。 */
  constructor(private readonly container: HTMLElement) {
    this.renderer = new WebGLRenderer({ antialias: true, alpha: true });
    container.append(this.renderer.domElement);

    this.camera.up.set(0, 0, 1);
    const sky = new HemisphereLight(0xffffff, 0x7a7670, 1.7);
    sky.position.set(0, 0, 1);
    // カメラに付けた光。どの向きから見ても、面ごとの明暗が付く。
    const head = new DirectionalLight(0xffffff, 1.5);
    head.position.set(-1, 1.5, 1);
    const aim = new Object3D();
    aim.position.set(0, 0, -1);
    head.target = aim;
    this.camera.add(head, aim);
    this.scene.add(sky, this.camera, this.box, this.ground);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.minDistance = 5;
    this.controls.maxDistance = 5000;
    this.controls.addEventListener("change", this.invalidate);

    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(container);
    this.watchDpr();
  }

  setModel(model: Model | null): void {
    clear(this.box, false);
    if (model) {
      const geometry = new BufferGeometry();
      geometry.setAttribute("position", new BufferAttribute(model.mesh.positions, 3));
      geometry.setIndex(new BufferAttribute(model.mesh.indices, 1));
      geometry.computeBoundingBox();
      geometry.boundingBox!.getSize(this.size);
      geometry.boundingBox!.getCenter(this.center);
      const edges = new LineSegmentsGeometry();
      edges.setPositions(model.edges);
      this.box.add(new Mesh(geometry, this.surface), new LineSegments2(edges, this.lines));
      this.buildGround();
      // 大きさが大きく変わったときだけ合わせ直す。少しの変更ではカメラを動かさない。
      const r = this.radius();
      if (this.fittedRadius === null) this.fit(DIRECTIONS.iso);
      else if (r > this.fittedRadius * 1.35 || r < this.fittedRadius / 1.8) this.fit(this.direction());
    }
    this.invalidate();
  }

  setColor(hex: string): void {
    this.surface.color.set(hex);
    const c = this.surface.color;
    const luminance = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
    // 明るい色には暗い線、暗い色には明るい線。どちらでも稜線が読めるように。
    this.lines.color.copy(luminance > 0.2 ? c.clone().multiplyScalar(0.22) : c.clone().lerp(new Color(1, 1, 1), 0.62));
    this.invalidate();
  }

  setTheme(dark: boolean): void {
    this.theme = dark ? "dark" : "light";
    if (this.box.children.length) this.buildGround();
    this.invalidate();
  }

  setView(view: View): void {
    if (!this.box.children.length) return;
    this.fit(DIRECTIONS[view]);
    this.invalidate();
  }

  dispose(): void {
    cancelAnimationFrame(this.frame);
    this.observer.disconnect();
    this.unwatchDpr();
    this.controls.dispose();
    clear(this.box, false);
    clear(this.ground, true);
    this.surface.dispose();
    this.lines.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }

  private readonly invalidate = () => {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.render();
    });
  };

  private render(): void {
    // 下から見るときは地面を消し、底面の穴を見えるようにする。
    this.ground.visible = this.camera.position.z >= 0;
    this.renderer.render(this.scene, this.camera);
  }

  private resize(): void {
    const { clientWidth: w, clientHeight: h } = this.container;
    if (!w || !h) return;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setSize(w, h, false);
    this.lines.resolution.set(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.render();
  }

  private watchDpr(): void {
    const mq = matchMedia(`(resolution: ${devicePixelRatio}dppx)`);
    const onChange = () => {
      this.resize();
      this.watchDpr();
    };
    mq.addEventListener("change", onChange, { once: true });
    this.unwatchDpr = () => mq.removeEventListener("change", onChange);
  }

  private radius(): number {
    return Math.max(this.size.length() / 2, 10);
  }

  private direction(): Vector3 {
    return this.camera.position.clone().sub(this.controls.target).normalize();
  }

  private fit(dir: Vector3): void {
    const r = this.radius() * 1.12;
    const vfov = (this.camera.fov * Math.PI) / 180;
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * this.camera.aspect);
    const distance = r / Math.sin(Math.min(vfov, hfov) / 2);
    this.controls.target.copy(this.center);
    this.camera.position.copy(this.center).addScaledVector(dir, distance);
    this.controls.update();
    this.fittedRadius = this.radius();
  }

  private buildGround(): void {
    clear(this.ground, true);
    const theme = THEMES[this.theme];
    const span = Math.max(this.size.x, this.size.y);
    // 10 mm のマス。分割数を偶数にして、原点を線が通るようにする。
    const side = Math.ceil((span + 40) / 20) * 20;
    const grid = new GridHelper(side, side / 10, theme.axis, theme.grid);
    grid.rotation.x = Math.PI / 2;
    grid.position.z = -0.05;
    this.ground.add(grid);

    const h = Math.min(Math.max(span * 0.08, 5), 20);
    const front = label("手前", h, theme.label);
    front.position.set(0, -this.size.y / 2 - h, 0);
    const right = label("右", h, theme.label);
    right.position.set(this.size.x / 2 + h * 1.2, 0, 0);
    this.ground.add(front, right);
  }
}

/** 地面に寝かせた文字。上から見て、手前側が文字の下になる向き。 */
function label(text: string, height: number, color: string): Mesh {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d")!;
  ctx.font = LABEL_FONT;
  canvas.width = Math.ceil(ctx.measureText(text).width) + 24;
  canvas.height = 128;
  ctx.font = LABEL_FONT;
  ctx.fillStyle = color;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, canvas.width / 2, canvas.height / 2);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  const material = new MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false });
  return new Mesh(new PlaneGeometry((height * canvas.width) / canvas.height, height), material);
}

function clear(group: Group, disposeMaterials: boolean): void {
  for (const child of [...group.children]) {
    group.remove(child);
    if (!(child instanceof Mesh || child instanceof GridHelper)) continue;
    child.geometry.dispose();
    if (!disposeMaterials) continue;
    const material = child.material as Material & { map?: { dispose(): void } | null };
    material.map?.dispose();
    material.dispose();
  }
}
