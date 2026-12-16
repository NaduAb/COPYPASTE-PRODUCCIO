// Worker del upscale: corre el modelo de IA (ONNX) en la placa de video (WebGPU) o, si no hay, en el procesador.
// Todo pasa en este dispositivo: la imagen no se sube a ningún lado.
import * as ort from 'onnxruntime-web/webgpu';
import { bleedTransparent, hasAlpha, placeTile, tileGrid, toPlanar } from './tiles';

export type ModelId = 'foto' | 'dibujo';
export type Backend = 'webgpu' | 'wasm';

export interface UpscaleRequest {
  job: number;
  rgba: ArrayBuffer;
  w: number;
  h: number;
  scale: 2 | 4;
  model: ModelId;
}
export type UpscaleMessage =
  | { job: number; stage: 'modelo' | 'procesando'; done: number; total: number; backend?: Backend }
  | { job: number; result: ArrayBuffer; w: number; h: number; backend: Backend; ms: number }
  | { job: number; error: string };

const MODEL_URL: Record<ModelId, string> = {
  foto: '/models/realesr-general-x4v3.onnx',
  dibujo: '/models/realesr-anime-x4.onnx',
};
const CACHE = 'cp-modelos-ia-v2';
const PAD = 16;

let current: { model: ModelId; session: ort.InferenceSession; backend: Backend } | null = null;

/** Baja el modelo una sola vez y lo guarda en el navegador. */
async function loadModel(url: string): Promise<ArrayBuffer> {
  try {
    const cache = await caches.open(CACHE);
    let res = await cache.match(url);
    if (!res) {
      const net = await fetch(url);
      if (!net.ok) throw new Error(`No se pudo bajar el modelo (${net.status}).`);
      await cache.put(url, net.clone());
      res = net;
    }
    return await res.arrayBuffer();
  } catch {
    // Sin Cache API (o modo privado): se baja directo.
    const net = await fetch(url);
    if (!net.ok) throw new Error(`No se pudo bajar el modelo (${net.status}).`);
    return net.arrayBuffer();
  }
}

async function getSession(model: ModelId) {
  if (current?.model === model) return current;
  const buf = new Uint8Array(await loadModel(MODEL_URL[model]));
  const tryCreate = async (b: Backend) => ({ session: await ort.InferenceSession.create(buf, { executionProviders: [b], graphOptimizationLevel: 'all' }), backend: b });
  let s: { session: ort.InferenceSession; backend: Backend };
  try {
    if (!('gpu' in navigator) || !(await (navigator as any).gpu.requestAdapter())) throw new Error('sin WebGPU');
    s = await tryCreate('webgpu');
  } catch (err) {
    console.warn('IA: sin placa de video, se usa el procesador.', err);
    s = await tryCreate('wasm');
  }
  await current?.session.release().catch(() => {});
  current = { model, ...s };
  return current;
}

self.onmessage = async (e: MessageEvent<UpscaleRequest>) => {
  const { job, w, h, scale, model } = e.data;
  const post = (m: UpscaleMessage, transfer?: Transferable[]) => (self as unknown as Worker).postMessage(m, transfer ?? []);
  try {
    const t0 = performance.now();
    post({ job, stage: 'modelo', done: 0, total: 1 });
    const { session, backend } = await getSession(model);
    const rgba = new Uint8ClampedArray(e.data.rgba);
    const transparente = hasAlpha(rgba);
    // La transparencia también pasa por la IA (como imagen gris): así el contorno queda nítido.
    let alfa: Uint8ClampedArray | null = null;
    if (transparente) {
      alfa = new Uint8ClampedArray(rgba.length);
      for (let i = 0; i < rgba.length; i += 4) {
        alfa[i] = alfa[i + 1] = alfa[i + 2] = rgba[i + 3];
        alfa[i + 3] = 255;
      }
      bleedTransparent(rgba, w, h);
    }
    const tiles = tileGrid(w, h, backend === 'webgpu' ? 256 : 128, PAD);
    const W2 = w * scale, H2 = h * scale;
    const out = new Uint8ClampedArray(W2 * H2 * 4);
    const inName = session.inputNames[0], outName = session.outputNames[0];
    const pasadas = alfa ? [rgba, alfa] : [rgba];
    const total = tiles.length * pasadas.length;
    for (let p = 0; p < pasadas.length; p++) {
      for (let i = 0; i < tiles.length; i++) {
        post({ job, stage: 'procesando', done: p * tiles.length + i, total, backend });
        const t = tiles[i];
        const input = new ort.Tensor('float32', toPlanar(pasadas[p], w, t), [1, 3, t.ph, t.pw]);
        const res = await session.run({ [inName]: input });
        const o = res[outName];
        placeTile(out, W2, o.data as Float32Array, t, scale, p === 1);
        input.dispose();
        o.dispose();
      }
    }
    post({ job, result: out.buffer, w: W2, h: H2, backend, ms: performance.now() - t0 }, [out.buffer]);
  } catch (err) {
    post({ job, error: err instanceof Error ? err.message : String(err) });
  }
};
