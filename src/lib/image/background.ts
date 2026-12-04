// Borrador de fondo liso: toma el color del borde de la imagen y borra, desde afuera hacia adentro,
// todo lo que se le parezca hasta chocar con el dibujo. Lo de adentro del dibujo no se toca
// (ej.: el blanco de los ojos). Lo usan Stickers y Stickers surtidos.

/**
 * Devuelve un canvas del mismo tamaño con el fondo transparente.
 * `tolerance`: 0–100, cuánto puede variar el color del fondo. Tira un error si no hay fondo liso.
 */
export function eraseFlatBackground(img: CanvasImageSource, W: number, H: number, tolerance: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(img, 0, 0);
  const data = g.getImageData(0, 0, W, H);
  const d = data.data;
  // Color de fondo: mediana del borde.
  const rs: number[] = [], gs: number[] = [], bs: number[] = [];
  const edge = (x: number, y: number) => {
    const i = (y * W + x) * 4;
    rs.push(d[i]);
    gs.push(d[i + 1]);
    bs.push(d[i + 2]);
  };
  for (let x = 0; x < W; x++) edge(x, 0), edge(x, H - 1);
  for (let y = 0; y < H; y++) edge(0, y), edge(W - 1, y);
  const med = (v: number[]) => v.sort((a, b) => a - b)[v.length >> 1];
  const br = med(rs), bg = med(gs), bb = med(bs);
  const dist = (p: number) => Math.abs(d[p * 4] - br) + Math.abs(d[p * 4 + 1] - bg) + Math.abs(d[p * 4 + 2] - bb);
  const tol = 6 + tolerance * 2.4; // 0–100 → 6–246 (suma de las 3 diferencias)
  const SOFT = 30; // franja de borde suave, para que el contorno no quede serruchado

  // Relleno desde los bordes.
  const bgMask = new Uint8Array(W * H);
  const stack = new Int32Array(W * H);
  let top = 0;
  const seed = (p: number) => {
    if (!bgMask[p] && dist(p) <= tol) (bgMask[p] = 1), (stack[top++] = p);
  };
  for (let x = 0; x < W; x++) seed(x), seed((H - 1) * W + x);
  for (let y = 0; y < H; y++) seed(y * W), seed(y * W + W - 1);
  while (top) {
    const p = stack[--top];
    const x = p % W;
    if (x > 0) seed(p - 1);
    if (x < W - 1) seed(p + 1);
    if (p >= W) seed(p - W);
    if (p < W * (H - 1)) seed(p + W);
  }
  let removed = 0;
  for (let p = 0; p < W * H; p++) {
    if (bgMask[p]) {
      d[p * 4 + 3] = 0;
      removed++;
      continue;
    }
    // Píxeles del dibujo que tocan el fondo: transparencia parcial según cuánto se parecen al fondo.
    const x = p % W;
    const touches = (x > 0 && bgMask[p - 1]) || (x < W - 1 && bgMask[p + 1]) || (p >= W && bgMask[p - W]) || (p < W * (H - 1) && bgMask[p + W]);
    if (touches) d[p * 4 + 3] = Math.round(d[p * 4 + 3] * Math.min(1, Math.max(0, (dist(p) - tol) / SOFT)));
  }
  if (removed < W * H * 0.01) throw new Error('No se encontró un fondo liso para quitar.');
  if (removed > W * H * 0.97) throw new Error('Se borraba casi todo: bajá la sensibilidad.');
  g.putImageData(data, 0, 0);
  return c;
}

/** ¿La imagen ya tiene partes transparentes? (entonces no hace falta quitar el fondo) */
export async function hasTransparency(file: Blob): Promise<boolean> {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, 400 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bmp.width * k));
  c.height = Math.max(1, Math.round(bmp.height * k));
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  const d = g.getImageData(0, 0, c.width, c.height).data;
  let clear = 0;
  for (let i = 3; i < d.length; i += 4) if (d[i] < 250) clear++;
  return clear > c.width * c.height * 0.005;
}

/** Quita el fondo liso de un archivo de imagen y devuelve un PNG transparente del mismo tamaño. */
export async function removeBackgroundFile(file: File, tolerance: number): Promise<File> {
  const bmp = await createImageBitmap(file);
  try {
    const c = eraseFlatBackground(bmp, bmp.width, bmp.height, tolerance);
    const blob = await new Promise<Blob>((res, rej) => c.toBlob((x) => (x ? res(x) : rej(new Error('No se pudo guardar la imagen.'))), 'image/png'));
    const base = file.name.replace(/.[^.]+$/, '');
    return new File([blob], `${base}-sin-fondo.png`, { type: 'image/png', lastModified: Date.now() });
  } finally {
    bmp.close();
  }
}
