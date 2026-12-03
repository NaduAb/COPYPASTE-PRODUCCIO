// El acomodo corre en segundo plano para que la pantalla no se trabe con muchos stickers.
import { NestOptions, NestShape, nestBest } from './nest';

self.onmessage = (e: MessageEvent<{ job: number; shapes: NestShape[]; options: NestOptions }>) => {
  const { job, shapes, options } = e.data;
  try {
    (self as unknown as Worker).postMessage({ job, result: nestBest(shapes, options) });
  } catch (err) {
    (self as unknown as Worker).postMessage({ job, error: err instanceof Error ? err.message : String(err) });
  }
};
