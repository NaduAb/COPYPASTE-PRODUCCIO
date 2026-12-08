// El acomodo corre en segundo plano para que la pantalla no se trabe con muchos stickers.
import { NestOptions, NestShape, nestBest, spreadLastSheet } from './nest';

function place(shapes: NestShape[], options: NestOptions) {
  const r = nestBest(shapes, options);
  return options.spread ? spreadLastSheet(shapes, options, r) : r;
}

self.onmessage = (e: MessageEvent<{ job: number; shapes: NestShape[]; options: NestOptions }>) => {
  const { job, shapes, options } = e.data;
  try {
    (self as unknown as Worker).postMessage({ job, result: place(shapes, options) });
  } catch (err) {
    (self as unknown as Worker).postMessage({ job, error: err instanceof Error ? err.message : String(err) });
  }
};
