// Borrador de fondo: toma el color del borde de la imagen y borra, desde afuera hacia adentro,
// todo lo que se le parezca hasta chocar con el dibujo. Lo de adentro del dibujo no se toca
// (ej.: el blanco de los ojos). Lo usan Stickers y Stickers surtidos.
// Sirve para fondos lisos y para el cuadriculado gris y blanco de "transparencia falsa"
// (imágenes bajadas de internet que muestran los cuadraditos pero no son transparentes).

type RGB = [number, number, number];

/**
 * Colores del fondo según el borde: uno (liso) o dos (cuadriculado: el gris más oscuro y el más claro
 * de un borde hecho sólo de grises y blancos que se alternan).
 */
export function backgroundColors(d: Uint8ClampedArray, W: number, H: number): RGB[] {
  const px: number[] = [];
  for (let x = 0; x < W; x++) px.push(x, (H - 1) * W + x);
  for (let y = 1; y < H - 1; y++) px.push(y * W, y * W + W - 1);
  const rgb = (p: number): RGB => [d[p * 4], d[p * 4 + 1], d[p * 4 + 2]];
  const l1 = (a: RGB, b: RGB) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
  // Color más frecuente (en cajas de 16 niveles por canal) y el promedio de lo que se le parece.
  const dominant = (list: RGB[]): { c: RGB; n: number } | null => {
    if (!list.length) return null;
    const bins = new Map<number, number>();
    for (const c of list) {
      const k = ((c[0] >> 4) << 8) | ((c[1] >> 4) << 4) | (c[2] >> 4);
      bins.set(k, (bins.get(k) ?? 0) + 1);
    }
    let best = 0, bestN = -1;
    for (const [k, n] of bins) if (n > bestN) (best = k), (bestN = n);
    const center: RGB = [((best >> 8) << 4) + 8, (((best >> 4) & 15) << 4) + 8, ((best & 15) << 4) + 8];
    const near = list.filter((c) => l1(c, center) <= 36);
    const avg = (i: number) => Math.round(near.reduce((a, c) => a + c[i], 0) / near.length);
    return { c: [avg(0), avg(1), avg(2)], n: near.length };
  };
  const all = px.map(rgb);
  // Hasta 4 tonos que se repiten en el borde (cada uno con al menos el 8 %).
  const clusters: RGB[] = [];
  let rest = all;
  for (let k = 0; k < 4; k++) {
    const dom = dominant(rest);
    if (!dom || dom.n < all.length * 0.08) break;
    clusters.push(dom.c);
    rest = rest.filter((c) => l1(c, dom.c) > 36);
  }
  // Cuadriculado: varios tonos, todos grises o blancos (sin color), que juntos son casi todo el borde.
  const neutral = (c: RGB) => Math.max(...c) - Math.min(...c) <= 24;
  if (clusters.length >= 2 && clusters.every(neutral) && rest.length <= all.length * 0.12) {
    const byLight = [...clusters].sort((x, y) => x[0] + x[1] + x[2] - (y[0] + y[1] + y[2]));
    return [byLight[0], byLight[byLight.length - 1]];
  }
  // Liso: mediana del borde (aguanta mejor un borde con algo de ruido).
  const med = (i: number) => all.map((c) => c[i]).sort((a, b) => a - b)[all.length >> 1];
  return [[med(0), med(1), med(2)]];
}

/**
 * Borra el fondo sobre los píxeles (RGBA) y devuelve cuántos borró.
 * `tolerance`: 0–100, cuánto puede variar el color del fondo.
 */
export function eraseBackgroundPixels(d: Uint8ClampedArray, W: number, H: number, tolerance: number): number {
  const colors = backgroundColors(d, W, H);
  const [a, b] = colors;
  // Con dos colores, cuenta como fondo todo lo que está "entre" ellos (los bordes de cada cuadradito,
  // que con la compresión JPG quedan en un gris intermedio).
  const ab = b ? [b[0] - a[0], b[1] - a[1], b[2] - a[2]] : null;
  const abLen2 = ab ? ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2] || 1 : 1;
  const dist = (p: number) => {
    const r = d[p * 4], g = d[p * 4 + 1], bl = d[p * 4 + 2];
    if (!ab) return Math.abs(r - a[0]) + Math.abs(g - a[1]) + Math.abs(bl - a[2]);
    const t = Math.min(1, Math.max(0, ((r - a[0]) * ab[0] + (g - a[1]) * ab[1] + (bl - a[2]) * ab[2]) / abLen2));
    return Math.abs(r - (a[0] + t * ab[0])) + Math.abs(g - (a[1] + t * ab[1])) + Math.abs(bl - (a[2] + t * ab[2]));
  };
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
  return removed;
}

/**
 * Devuelve un canvas del mismo tamaño con el fondo transparente.
 * `tolerance`: 0–100, cuánto puede variar el color del fondo. Tira un error si no hay fondo para quitar.
 */
export function eraseFlatBackground(img: CanvasImageSource, W: number, H: number, tolerance: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(img, 0, 0);
  const data = g.getImageData(0, 0, W, H);
  const removed = eraseBackgroundPixels(data.data, W, H, tolerance);
  if (removed < W * H * 0.01) throw new Error('No se encontró un fondo liso o cuadriculado para quitar.');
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

/** Quita el fondo (liso o cuadriculado) de un archivo de imagen y devuelve un PNG transparente del mismo tamaño. */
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
