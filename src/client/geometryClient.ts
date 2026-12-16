import type { BuildRequest, GeometryResponse } from "./geometry.worker";
import type { Model } from "./state";

export interface GeometryEvents {
  ready(): void;
  failed(message: string): void;
  built(model: Model): void;
  buildFailed(key: string, message: string): void;
}

/** 実行中の計算がこれより長く、しかも古くなったら、終わるのを待たずに Worker を作り直す。 */
export const RESTART_AFTER_MS = 800;

export type WorkerLike = Pick<Worker, "postMessage" | "terminate"> & {
  onmessage: ((e: MessageEvent<GeometryResponse>) => void) | null;
  onerror: ((e: ErrorEvent) => void) | null;
};

/**
 * 形状計算の Worker を 1 つ持ち、最新の依頼だけを流す。
 * 計算中に届いた依頼は最後の 1 つだけを残し、終わってから送る。重い計算が古くなったら Worker ごと捨てる。
 */
export class GeometryClient {
  private worker: WorkerLike | null = null;
  private inFlight: { key: string; startedAt: number } | null = null;
  private latest: BuildRequest | null = null;

  constructor(
    private readonly createWorker: () => WorkerLike,
    private readonly on: GeometryEvents,
    private readonly now: () => number = () => performance.now(),
  ) {}

  start(): void {
    this.stop();
    try {
      this.worker = this.createWorker();
    } catch (e) {
      this.on.failed(String(e));
      return;
    }
    this.worker.onmessage = (e) => this.receive(e.data);
    this.worker.onerror = (e) => {
      e.preventDefault?.();
      this.stop();
      this.on.failed(e.message || "Worker を読み込めませんでした");
    };
    this.send();
  }

  /** null は「いまは何も要らない」。計算中のものは止めずに、次を送らないだけ。 */
  request(job: BuildRequest | null): void {
    this.latest = job;
    if (!job || !this.worker || this.inFlight?.key === job.key) return;
    if (!this.inFlight) this.send();
    else if (this.now() - this.inFlight.startedAt >= RESTART_AFTER_MS) this.start();
  }

  stop(): void {
    this.worker?.terminate();
    this.worker = null;
    this.inFlight = null;
  }

  private send(): void {
    if (!this.worker || !this.latest) return;
    this.inFlight = { key: this.latest.key, startedAt: this.now() };
    this.worker.postMessage(this.latest);
  }

  private receive(msg: GeometryResponse): void {
    switch (msg.type) {
      case "ready":
        this.on.ready();
        return;
      case "failed":
        this.stop();
        this.on.failed(msg.message);
        return;
      case "built":
        this.inFlight = null;
        this.on.built({ key: msg.key, mesh: msg.mesh, edges: msg.edges });
        break;
      case "buildFailed":
        this.inFlight = null;
        this.on.buildFailed(msg.key, msg.message);
        break;
    }
    if (this.latest && this.latest.key !== msg.key) this.send();
  }
}
