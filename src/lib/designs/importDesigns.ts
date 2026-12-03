// Importa diseños (marcos) desde un PDF o PNG.
//
// En un PDF cada página es un diseño con una foto de muestra. Para separar el marco de la foto:
//  1. Se busca la imagen que es la foto: se prueba reemplazar cada imagen grande por un
//     píxel negro y por uno blanco, y se mira qué zona cambia. La foto es la que cambia una
//     zona "de foto" (ni todo el diseño, como un fondo, ni un adorno chico).
//  2. Con las dos versiones (foto negra y foto blanca) se calcula el marco con transparencia:
//     donde no cambia nada es marco (incluidos los adornos que van ENCIMA de la foto);
//     donde cambia, es el hueco de la foto.
//  3. La ventana de la foto es el rectángulo que ocupa ese hueco.
// En una imagen (PNG/JPG): si trae el hueco transparente se usa ese; si no, se busca la foto
// de muestra (o se propone el lugar de siempre) y ese rectángulo se recorta del marco al usarlo.
import { PDFDict, PDFDocument, PDFName, PDFNumber, PDFRef, PDFStream } from 'pdf-lib';
import { openPdf } from '../pdf/render';
import { ptToMm } from '../units';
import type { Rect } from '../units';
import type { Design } from './store';

/** Resolución del marco guardado (ppp). */
export const FRAME_PPI = 450;
/** Ancho de las imágenes de prueba para encontrar la foto (px). */
const DETECT_PX = 160;
/** Cuántas imágenes (las más grandes) se prueban como candidatas a foto. */
const MAX_CANDIDATES = 5;
/** La foto ocupa entre estas fracciones del diseño. */
const MIN_PHOTO = 0.08;
const MAX_PHOTO = 0.92;
/** A partir de esta fracción se da la foto por encontrada. */
const SURE_PHOTO = 0.3;
const SURE_FILL = 0.9;
/** Opacidad del marco por debajo de la cual se considera hueco de la foto (admite texturas suaves encima). */
const HOLE_ALPHA = 0.9;

export interface ImportProgress {
  done: number;
  total: number;
  name: string;
}

export interface ImportResult {
  designs: Design[];
  /** Páginas que no se pudieron importar, con el motivo. */
  failed: { name: string; reason: string }[];
  /** Diseños que conviene revisar (ventana detectada o propuesta). */
  notes: { id: string; name: string; note: string }[];
}

const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

/** Imágenes de la página (también dentro de formularios anidados), con su cantidad de píxeles. */
function collectImages(doc: PDFDocument, resources: unknown, out: Map<string, { ref: PDFRef; px: number }>, depth = 0) {
  const dict = resources instanceof PDFRef ? doc.context.lookup(resources) : resources;
  if (!(dict instanceof PDFDict) || depth > 8) return;
  const xobjs = dict.lookup(PDFName.of('XObject'));
  if (!(xobjs instanceof PDFDict)) return;
  for (const [, ref] of xobjs.entries()) {
    if (!(ref instanceof PDFRef) || out.has(ref.toString())) continue;
    const obj = doc.context.lookup(ref);
    if (!(obj instanceof PDFStream)) continue;
    const subtype = obj.dict.lookup(PDFName.of('Subtype'));
    if (subtype === PDFName.of('Image')) {
      const w = obj.dict.lookup(PDFName.of('Width'));
      const h = obj.dict.lookup(PDFName.of('Height'));
      const px = (w instanceof PDFNumber ? w.asNumber() : 0) * (h instanceof PDFNumber ? h.asNumber() : 0);
      out.set(ref.toString(), { ref, px });
    } else if (subtype === PDFName.of('Form')) {
      collectImages(doc, obj.dict.get(PDFName.of('Resources')), out, depth + 1);
    }
  }
}

/** Guarda una copia del documento con la imagen `ref` cambiada por un píxel gris `value` (0 negro, 255 blanco). */
async function withFlatImage(doc: PDFDocument, ref: PDFRef, value: number): Promise<Uint8Array> {
  const original = doc.context.lookup(ref)!;
  const flat = doc.context.stream(new Uint8Array([value]), {
    Type: 'XObject',
    Subtype: 'Image',
    Width: 1,
    Height: 1,
    ColorSpace: 'DeviceGray',
    BitsPerComponent: 8,
  });
  doc.context.assign(ref, flat);
  try {
    return await doc.save({ useObjectStreams: false });
  } finally {
    doc.context.assign(ref, original);
  }
}

async function renderPixels(bytes: Uint8Array, widthPx: number): Promise<ImageData> {
  const pdf = await openPdf(bytes);
  try {
    const page = await pdf.getPage(1);
    const base = page.getViewport({ scale: 1, rotation: 0 });
    const vp = page.getViewport({ scale: widthPx / base.width, rotation: 0 });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(vp.width);
    canvas.height = Math.round(vp.height);
    await page.render({ canvas, viewport: vp }).promise;
    return canvas.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, canvas.width, canvas.height);
  } finally {
    void pdf.loadingTask.destroy();
  }
}

/** Fracción de píxeles que cambian entre las dos versiones y el rectángulo que ocupan. */
function diffArea(black: ImageData, white: ImageData) {
  const d1 = black.data;
  const d2 = white.data;
  let n = 0;
  let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
  for (let i = 0, p = 0; i < d1.length; i += 4, p++) {
    const diff = d2[i] - d1[i] + (d2[i + 1] - d1[i + 1]) + (d2[i + 2] - d1[i + 2]);
    if (diff > 90) {
      n++;
      const x = p % black.width;
      const y = (p / black.width) | 0;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  const boxArea = x1 < 0 ? 1 : (x1 - x0 + 1) * (y1 - y0 + 1);
  // fill: qué tan "llena" está la zona que cambia. Una foto es un rectángulo casi lleno;
  // un fondo cambia alrededor de todo lo demás y deja muchos huecos.
  return { fraction: n / (black.width * black.height), fill: n / boxArea, box: { x0, y0, x1, y1 } };
}

/**
 * Separa el marco: con la foto en negro (B) y en blanco (W),
 * alfa = 1 − (W − B) y color = B / alfa. Devuelve el marco y la ventana en píxeles.
 */
function matte(black: ImageData, white: ImageData): { frame: ImageData; hole: { x0: number; y0: number; x1: number; y1: number } } {
  const { width, height } = black;
  const out = new ImageData(width, height);
  const b = black.data;
  const w = white.data;
  const o = out.data;
  let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
  for (let i = 0, p = 0; i < b.length; i += 4, p++) {
    const diff = (w[i] - b[i] + (w[i + 1] - b[i + 1]) + (w[i + 2] - b[i + 2])) / 3;
    const a = Math.min(1, Math.max(0, 1 - diff / 255));
    if (a > 0.02) {
      o[i] = Math.min(255, b[i] / a);
      o[i + 1] = Math.min(255, b[i + 1] / a);
      o[i + 2] = Math.min(255, b[i + 2] / a);
    }
    o[i + 3] = Math.round(a * 255);
    if (a < HOLE_ALPHA) {
      const x = p % width;
      const y = (p / width) | 0;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  return { frame: out, hole: { x0, y0, x1, y1 } };
}

async function toPng(img: ImageData): Promise<Blob> {
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  c.getContext('2d')!.putImageData(img, 0, 0);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('No se pudo guardar el marco'))), 'image/png'));
}

/** Miniatura: el marco con un gris que simula la foto (debajo, o encima si el marco se recorta). */
export async function makeThumb(frame: Blob, hole: Rect | null, wMm: number, hMm: number, punch = false): Promise<string> {
  const bmp = await createImageBitmap(frame);
  const W = 160;
  const H = Math.round((W * hMm) / wMm);
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, W, H);
  const gray = () => {
    if (!hole) return;
    const k = W / wMm;
    const grad = g.createLinearGradient(0, hole.y * k, 0, (hole.y + hole.h) * k);
    grad.addColorStop(0, '#b9c6cf');
    grad.addColorStop(1, '#8a9aa6');
    g.fillStyle = grad;
    g.fillRect(hole.x * k, hole.y * k, hole.w * k, hole.h * k);
  };
  if (!punch) gray();
  g.drawImage(bmp, 0, 0, W, H);
  if (punch) gray();
  bmp.close();
  return c.toDataURL('image/jpeg', 0.85);
}

const holeToMm = (hole: { x0: number; y0: number; x1: number; y1: number }, pxPerMm: number): Rect | null =>
  hole.x1 < 0
    ? null
    : { x: hole.x0 / pxPerMm, y: hole.y0 / pxPerMm, w: (hole.x1 - hole.x0 + 1) / pxPerMm, h: (hole.y1 - hole.y0 + 1) / pxPerMm };

/** Un diseño desde una página del PDF. */
async function designFromPage(src: PDFDocument, index: number, name: string, productId: string): Promise<Design> {
  const single = await PDFDocument.create();
  const [copied] = await single.copyPages(src, [index]);
  single.addPage(copied);
  const page = single.getPage(0);
  const box = page.getCropBox();
  const wMm = ptToMm(box.width);
  const hMm = ptToMm(box.height);

  const found = new Map<string, { ref: PDFRef; px: number }>();
  collectImages(single, page.node.Resources(), found);
  const candidates = [...found.values()].sort((a, b) => b.px - a.px).slice(0, MAX_CANDIDATES);
  if (!candidates.length) throw new Error('No tiene imágenes: no hay foto para reemplazar.');

  // 1. ¿Cuál es la foto?
  let best: { ref: PDFRef; score: number; fraction: number; fill: number } | null = null;
  for (const c of candidates) {
    // De a una: las dos versiones cambian el mismo documento.
    const bk = await withFlatImage(single, c.ref, 0);
    const wh = await withFlatImage(single, c.ref, 255);
    const [B, W] = await Promise.all([renderPixels(bk, DETECT_PX), renderPixels(wh, DETECT_PX)]);
    const { fraction, fill } = diffArea(B, W);
    // Puntaje: zona grande y bien rectangular.
    const score = fraction * fill * fill;
    if (fraction >= MIN_PHOTO && fraction <= MAX_PHOTO && (!best || score > best.score)) best = { ref: c.ref, score, fraction, fill };
    // Una zona grande y rectangular es, casi seguro, la foto: no hace falta probar más.
    if (best && best.fraction >= SURE_PHOTO && best.fill >= SURE_FILL) break;
  }
  if (!best) throw new Error('No se encontró la foto de muestra.');

  // 2. Marco con transparencia, en alta resolución.
  const widthPx = Math.round((wMm / 25.4) * FRAME_PPI);
  const bk = await withFlatImage(single, best.ref, 0);
  const wh = await withFlatImage(single, best.ref, 255);
  const [B, W] = await Promise.all([renderPixels(bk, widthPx), renderPixels(wh, widthPx)]);
  const { frame, hole } = matte(B, W);
  const window = holeToMm(hole, B.width / wMm);
  if (!window) throw new Error('No se encontró el hueco de la foto.');
  const png = await toPng(frame);
  const createdAt = Date.now();
  return { id: uid(), name, productId, w: wMm, h: hMm, window, frame: png, thumb: await makeThumb(png, window, wMm, hMm), createdAt };
}

/** Ancho de trabajo para buscar la foto dentro de una imagen sin transparencia (px). */
const SCAN_PX = 400;

/**
 * Busca la foto de muestra en una imagen opaca (ej.: PNG/JPG exportado con la foto pegada).
 * Toma el color del borde como fondo y se queda con la mancha más grande que no es fondo:
 * si es grande y bien rectangular, es la foto. Devuelve el rectángulo en fracciones (0 a 1).
 */
export function detectPhoto(img: ImageData): { x: number; y: number; w: number; h: number } | null {
  const { width: W, height: H, data } = img;
  // Color de fondo: mediana de un anillo en el borde.
  const ring = Math.max(1, Math.round(Math.min(W, H) * 0.02));
  const rs: number[] = [], gs: number[] = [], bs: number[] = [];
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (x >= ring && x < W - ring && y >= ring && y < H - ring) continue;
      const i = (y * W + x) * 4;
      rs.push(data[i]);
      gs.push(data[i + 1]);
      bs.push(data[i + 2]);
    }
  }
  const med = (v: number[]) => v.sort((p, q) => p - q)[v.length >> 1];
  const br = med(rs), bg = med(gs), bb = med(bs);
  const mask = new Uint8Array(W * H);
  for (let p = 0, i = 0; p < W * H; p++, i += 4) {
    const d = Math.abs(data[i] - br) + Math.abs(data[i + 1] - bg) + Math.abs(data[i + 2] - bb);
    mask[p] = data[i + 3] > 128 && d > 45 ? 1 : 0;
  }
  // Manchas (componentes conexos): se queda con la más grande.
  const seen = new Uint8Array(W * H);
  const stack = new Int32Array(W * H);
  let best = { n: 0, x0: 0, y0: 0, x1: -1, y1: -1 };
  for (let start = 0; start < W * H; start++) {
    if (!mask[start] || seen[start]) continue;
    let top = 0, n = 0, x0 = W, y0 = H, x1 = -1, y1 = -1;
    stack[top++] = start;
    seen[start] = 1;
    while (top) {
      const p = stack[--top];
      n++;
      const x = p % W, y = (p / W) | 0;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      if (x > 0 && mask[p - 1] && !seen[p - 1]) (seen[p - 1] = 1), (stack[top++] = p - 1);
      if (x < W - 1 && mask[p + 1] && !seen[p + 1]) (seen[p + 1] = 1), (stack[top++] = p + 1);
      if (y > 0 && mask[p - W] && !seen[p - W]) (seen[p - W] = 1), (stack[top++] = p - W);
      if (y < H - 1 && mask[p + W] && !seen[p + W]) (seen[p + W] = 1), (stack[top++] = p + W);
    }
    if (n > best.n) best = { n, x0, y0, x1, y1 };
  }
  if (best.x1 < 0) return null;
  const bw = best.x1 - best.x0 + 1, bh = best.y1 - best.y0 + 1;
  const fraction = (bw * bh) / (W * H);
  const fill = best.n / (bw * bh);
  // Muy chica (un adorno), casi todo el diseño (no hay marco) o poco rectangular: no es una foto.
  if (fraction < 0.15 || fraction > MAX_PHOTO || fill < 0.75) return null;
  // Un píxel de más por lado, para que no quede un filo de la foto de muestra.
  const x0 = Math.max(0, best.x0 - 1), y0 = Math.max(0, best.y0 - 1);
  const x1 = Math.min(W - 1, best.x1 + 1), y1 = Math.min(H - 1, best.y1 + 1);
  return { x: x0 / W, y: y0 / H, w: (x1 - x0 + 1) / W, h: (y1 - y0 + 1) / H };
}

/**
 * Un diseño desde una imagen (PNG o JPG). Se toma con la medida del producto.
 * - Si trae un hueco transparente, la foto va ahí (debajo del marco).
 * - Si no, se busca la foto de muestra y se recorta ese lugar; si no se encuentra,
 *   se propone el lugar de siempre del producto, para ajustar a mano.
 */
async function designFromImage(
  file: File,
  productId: string,
  wMm: number,
  hMm: number,
  defaultWindow: Rect,
): Promise<{ design: Design; note?: string }> {
  const bmp = await createImageBitmap(file).catch(() => {
    throw new Error('No se pudo leer la imagen. Probá con PNG o JPG.');
  });
  const c = document.createElement('canvas');
  c.width = bmp.width;
  c.height = bmp.height;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(bmp, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height).data;
  let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1, n = 0;
  for (let i = 3, p = 0; i < d.length; i += 4, p++) {
    if (d[i] < 128) {
      n++;
      const x = p % c.width;
      const y = (p / c.width) | 0;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  const base = file.name.replace(/\.(png|jpe?g)$/i, '');
  const createdAt = Date.now();
  const make = async (window: Rect, punch: boolean, frame: Blob): Promise<Design> => ({
    id: uid(),
    name: base,
    productId,
    w: wMm,
    h: hMm,
    window,
    punch: punch || undefined,
    frame,
    thumb: await makeThumb(frame, window, wMm, hMm, punch),
    createdAt,
  });

  // Hueco transparente de verdad (no un borde suelto): ocupa una parte razonable y es casi lleno.
  const area = x1 < 0 ? 0 : (x1 - x0 + 1) * (y1 - y0 + 1);
  if (area / (c.width * c.height) >= MIN_PHOTO && n / area >= 0.75) {
    bmp.close();
    return { design: await make(holeToMm({ x0, y0, x1, y1 }, c.width / wMm)!, false, file) };
  }

  // Imagen opaca: el marco se guarda en PNG y el lugar de la foto se recorta al usarlo.
  const png = file.type === 'image/png' ? file : await toPng(g.getImageData(0, 0, c.width, c.height));
  const sw = Math.min(SCAN_PX, c.width);
  const sh = Math.round((sw * c.height) / c.width);
  const sc = document.createElement('canvas');
  sc.width = sw;
  sc.height = sh;
  const sg = sc.getContext('2d', { willReadFrequently: true })!;
  sg.drawImage(bmp, 0, 0, sw, sh);
  bmp.close();
  const found = detectPhoto(sg.getImageData(0, 0, sw, sh));
  if (found) {
    const win = { x: found.x * wMm, y: found.y * hMm, w: found.w * wMm, h: found.h * hMm };
    return { design: await make(win, true, png), note: 'Se encontró la foto de muestra y se va a reemplazar. Revisá con "Ajustar foto".' };
  }
  return {
    design: await make(defaultWindow, true, png),
    note: 'No tiene hueco transparente ni una foto clara: se puso el lugar de siempre. Ajustalo con "Ajustar foto".',
  };
}

/**
 * Importa diseños desde archivos PDF (cada página es un diseño) o imágenes PNG/JPG.
 * Las imágenes se toman con la medida del producto.
 */
export async function importDesigns(
  files: File[],
  productId: string,
  size: { w: number; h: number },
  onProgress: (p: ImportProgress) => void,
  defaultWindow: Rect = { x: 4, y: 5, w: size.w - 8, h: size.h - 23 },
): Promise<ImportResult> {
  const designs: Design[] = [];
  const failed: ImportResult['failed'] = [];
  const notes: ImportResult['notes'] = [];
  // Primero se cuentan las páginas para mostrar el progreso total.
  const jobs: { file: File; pdf?: PDFDocument; pages: number }[] = [];
  for (const file of files) {
    if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
      const pdf = await PDFDocument.load(new Uint8Array(await file.arrayBuffer()), { ignoreEncryption: true });
      jobs.push({ file, pdf, pages: pdf.getPageCount() });
    } else {
      jobs.push({ file, pages: 1 });
    }
  }
  const total = jobs.reduce((n, j) => n + j.pages, 0);
  let done = 0;
  for (const job of jobs) {
    const base = job.file.name.replace(/\.(pdf|png)$/i, '');
    for (let i = 0; i < job.pages; i++) {
      const name = job.pdf ? `${base} ${i + 1}` : base;
      onProgress({ done, total, name });
      try {
        if (job.pdf) designs.push(await designFromPage(job.pdf, i, name, productId));
        else {
          const r = await designFromImage(job.file, productId, size.w, size.h, defaultWindow);
          designs.push(r.design);
          if (r.note) notes.push({ id: r.design.id, name, note: r.note });
        }
      } catch (e) {
        failed.push({ name, reason: e instanceof Error ? e.message : 'Error desconocido' });
      }
      done++;
    }
  }
  onProgress({ done, total, name: '' });
  return { designs, failed, notes };
}
