import { describe, expect, it } from "vitest";
import { DEFAULT_PARAMS } from "../core/params";
import type { BuildRequest, GeometryResponse } from "./geometry.worker";
import { GeometryClient, RESTART_AFTER_MS, type WorkerLike } from "./geometryClient";

class FakeWorker implements WorkerLike {
  sent: string[] = [];
  terminated = false;
  onmessage: WorkerLike["onmessage"] = null;
  onerror: WorkerLike["onerror"] = null;
  postMessage(msg: BuildRequest) {
    this.sent.push(msg.key);
  }
  terminate() {
    this.terminated = true;
  }
  reply(msg: GeometryResponse) {
    this.onmessage!({ data: msg } as MessageEvent<GeometryResponse>);
  }
}

const job = (key: string): BuildRequest => ({ key, params: DEFAULT_PARAMS });
const mesh = { positions: new Float32Array(), indices: new Uint32Array(), volume: 0 };

function setup() {
  const workers: FakeWorker[] = [];
  const events: string[] = [];
  let now = 0;
  const client = new GeometryClient(
    () => {
      const w = new FakeWorker();
      workers.push(w);
      return w;
    },
    {
      ready: () => events.push("ready"),
      failed: (m) => events.push(`failed:${m}`),
      built: (model) => events.push(`built:${model.key}`),
      buildFailed: (key) => events.push(`buildFailed:${key}`),
    },
    () => now,
  );
  client.start();
  return { client, workers, events, advance: (ms: number) => (now += ms) };
}

describe("GeometryClient", () => {
  it("計算中に届いた依頼は最後の 1 つだけを、終わってから送る", () => {
    const { client, workers, events } = setup();
    client.request(job("a"));
    client.request(job("b"));
    client.request(job("c"));
    expect(workers[0].sent).toEqual(["a"]);

    workers[0].reply({ type: "built", key: "a", mesh, edges: new Float32Array() });
    expect(workers[0].sent).toEqual(["a", "c"]);
    workers[0].reply({ type: "built", key: "c", mesh, edges: new Float32Array() });
    expect(workers[0].sent).toEqual(["a", "c"]);
    expect(events).toEqual(["built:a", "built:c"]);
  });

  it("重い計算が古くなったら、終わるのを待たずに Worker を作り直して最新を送る", () => {
    const { client, workers, advance } = setup();
    client.request(job("heavy"));
    advance(RESTART_AFTER_MS);
    client.request(job("next"));
    expect(workers[0].terminated).toBe(true);
    expect(workers[1].sent).toEqual(["next"]);
  });

  it("いま何も要らなくなったら、計算中のものが終わっても次を送らない", () => {
    const { client, workers } = setup();
    client.request(job("a"));
    client.request(job("b"));
    client.request(null);
    workers[0].reply({ type: "built", key: "a", mesh, edges: new Float32Array() });
    expect(workers[0].sent).toEqual(["a"]);
  });

  it("WASM を読み込めなければ failed を伝え、start で読み込み直せる", () => {
    const { client, workers, events } = setup();
    workers[0].reply({ type: "failed", message: "no wasm" });
    expect(events).toEqual(["failed:no wasm"]);
    expect(workers[0].terminated).toBe(true);

    client.request(job("a"));
    client.start();
    expect(workers[1].sent).toEqual(["a"]);
  });
});
