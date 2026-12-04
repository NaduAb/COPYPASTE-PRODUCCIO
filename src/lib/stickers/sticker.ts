// Stickers surtidos: lectura de cada sticker, su forma (máscara) y el dibujo de la hoja.
// La forma sale de la transparencia del archivo: PNG o PDF con fondo transparente siguen el
// contorno del dibujo; una imagen sin transparencia (JPG) es un rectángulo.
import { eraseFlatBackground } from '../image/background';
import { openPdf } from '../pdf/render';
import { ptToMm } from '../units';
import type { NestShape, Placement } from './nest';

export interface StickerSrc {
  id: string;
  name: string;
  /** Dibujo recortado a lo que se ve (sin bordes transparentes de sobra). */
  image: ImageBitmap;
  /** Tiene fondo transparente (si no, la forma es un rectángulo). */
  shaped: boolean;
  /** Ancho / alto del dibujo. */
  aspect: number;
  /** Lado mayor sugerido en mm (PDF: su medida real). */
  sideMm?: number;
}

/** Tamaño de celda de la grilla de acomodo (mm). */
export const CELL_MM = 0.5;
/** Resolución de salida (para AnyCut y la impresión). */
export const OUT_PPI = 300;
export const OUT_PX_PER_MM = OUT_PPI / 25.4;
/** Lado mayor máximo con el que se guarda cada dibujo (px), para no llenar la memoria. */
const MAX_SRC_PX = 3000;

const uid = () => Math.random().toString(36).slice(2, 10);

/** Recorta los bordes transparentes y dice si la imagen tiene forma (transparencia). */
async function trim(source: CanvasImageSource, w: number, h: number): Promise<{ image: ImageBitmap; shaped: boolean }> {
  const k = Math.min(1, MAX_SRC_PX / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * k));
  c.height = Math.max(1, Math.round(h * k));
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(source, 0, 0, c.width, c.height);
  const d = g.getImageData(0, 0, c.width, c.height).data;
  let x0 = c.width, y0 = c.height, x1 = -1, y1 = -1, clear = 0;
  for (let i = 3, p = 0; i < d.length; i += 4, p++) {
    if (d[i] < 250) clear++;
    if (d[i] > 8) {
      const x = p % c.width, y = (p / c.width) | 0;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  if (x1 < 0) throw new Error('está vacío (todo transparente).');
  const shaped = clear > c.width * c.height * 0.005;
  const image = await createImageBitmap(c, x0, y0, x1 - x0 + 1, y1 - y0 + 1);
  return { image, shaped };
}

/** Lee los archivos: cada imagen es un sticker; cada página de un PDF, también. */
export async function loadStickers(files: File[], onError: (name: string, msg: string) => void): Promise<StickerSrc[]> {
  const out: StickerSrc[] = [];
  for (const file of files) {
    const base = file.name.replace(/\.[^.]+$/, '');
    try {
      if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
        const doc = await openPdf(new Uint8Array(await file.arrayBuffer()));
        try {
          for (let i = 1; i <= doc.numPages; i++) {
            const page = await doc.getPage(i);
            const vp1 = page.getViewport({ scale: 1 });
            const scale = Math.min(OUT_PPI / 72, MAX_SRC_PX / Math.max(vp1.width, vp1.height));
            const vp = page.getViewport({ scale });
            const c = document.createElement('canvas');
            c.width = Math.round(vp.width);
            c.height = Math.round(vp.height);
            // Fondo transparente: así se ve la forma del sticker.
            await page.render({ canvas: c, viewport: vp, background: 'rgba(0,0,0,0)' }).promise;
            const t = await trim(c, c.width, c.height);
            const mmPerPx = ptToMm(vp1.width) / c.width;
            out.push({
              id: uid(),
              name: doc.numPages > 1 ? `${base} ${i}` : base,
              ...t,
              aspect: t.image.width / t.image.height,
              sideMm: Math.round(Math.max(t.image.width, t.image.height) * mmPerPx),
            });
          }
        } finally {
          void doc.loadingTask.destroy();
        }
      } else {
        const bmp = await createImageBitmap(file);
        const t = await trim(bmp, bmp.width, bmp.height);
        bmp.close();
        out.push({ id: uid(), name: base, ...t, aspect: t.image.width / t.image.height });
      }
    } catch (e) {
      onError(file.name, e instanceof Error ? e.message : 'no se pudo leer.');
    }
  }
  return out;
}

/** Quita el fondo liso del sticker y lo recorta al dibujo (ver eraseFlatBackground). */
export async function removeBackground(s: StickerSrc, tolerance: number): Promise<StickerSrc> {
  const W = s.image.width, H = s.image.height;
  const c = eraseFlatBackground(s.image, W, H, tolerance);
  const t = await trim(c, W, H);
  return { ...s, id: uid(), image: t.image, shaped: true, aspect: t.image.width / t.image.height };
}

/** Medida del dibujo (sin borde) en mm, a partir del lado mayor. */
export const artSize = (s: StickerSrc, sideMm: number) =>
  s.aspect >= 1 ? { w: sideMm, h: sideMm / s.aspect } : { w: sideMm * s.aspect, h: sideMm };

/**
 * El sticker listo para la hoja: borde blanco (si hay) y el dibujo encima, a `pxPerMm`.
 * El borde se arma "estampando" la silueta en círculos alrededor y pintándola de blanco.
 */
export function stickerTile(s: StickerSrc, sideMm: number, borderMm: number, pxPerMm: number, borderColor = '#fff'): HTMLCanvasElement {
  const { w, h } = artSize(s, sideMm);
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil((w + 2 * borderMm) * pxPerMm));
  c.height = Math.max(1, Math.ceil((h + 2 * borderMm) * pxPerMm));
  const g = c.getContext('2d')!;
  const ox = borderMm * pxPerMm, oy = borderMm * pxPerMm, dw = w * pxPerMm, dh = h * pxPerMm;
  if (borderMm > 0) {
    const steps = Math.max(1, Math.ceil(borderMm / 0.35));
    for (let k = 1; k <= steps; k++) {
      const r = (borderMm * pxPerMm * k) / steps;
      const n = Math.max(8, Math.ceil((2 * Math.PI * r) / Math.max(1, 0.3 * pxPerMm)));
      for (let a = 0; a < n; a++) g.drawImage(s.image, ox + r * Math.cos((2 * Math.PI * a) / n), oy + r * Math.sin((2 * Math.PI * a) / n), dw, dh);
    }
    g.drawImage(s.image, ox, oy, dw, dh);
    g.globalCompositeOperation = 'source-in';
    g.fillStyle = borderColor;
    g.fillRect(0, 0, c.width, c.height);
    g.globalCompositeOperation = 'source-over';
  }
  g.drawImage(s.image, ox, oy, dw, dh);
  tileRes.set(c, pxPerMm);
  return c;
}

/** Máscara de celdas del sticker (con su borde), para el acomodo. Conservadora: una celda con algo, ocupada. */
export function stickerShape(s: StickerSrc, sideMm: number, borderMm: number, qty: number): NestShape {
  const PX = 4; // px por celda al medir
  const tile = stickerTile(s, sideMm, borderMm, PX / CELL_MM);
  const w = Math.ceil(tile.width / PX);
  const h = Math.ceil(tile.height / PX);
  const c = document.createElement('canvas');
  c.width = w * PX;
  c.height = h * PX;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(tile, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height).data;
  const mask = new Uint8Array(w * h);
  for (let y = 0; y < c.height; y++) {
    for (let x = 0; x < c.width; x++) {
      if (d[(y * c.width + x) * 4 + 3] > 16) mask[((y / PX) | 0) * w + ((x / PX) | 0)] = 1;
    }
  }
  return { id: s.id, w, h, mask, qty };
}

/**
 * Dibuja una hoja. Cada pieza va dentro de su caja de celdas con el mismo giro que su máscara,
 * así lo impreso coincide con lo que se acomodó.
 */
export function renderSheet(
  sheetMm: { w: number; h: number },
  placements: Placement[],
  tiles: (id: string) => HTMLCanvasElement,
  pxPerMm: number,
  background: string | null,
): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.round(sheetMm.w * pxPerMm);
  c.height = Math.round(sheetMm.h * pxPerMm);
  const g = c.getContext('2d')!;
  if (background) {
    g.fillStyle = background;
    g.fillRect(0, 0, c.width, c.height);
  }
  g.imageSmoothingQuality = 'high';
  const k = CELL_MM * pxPerMm; // px por celda
  for (const p of placements) {
    const tile = tiles(p.id);
    // Medida de la máscara sin girar, en px.
    const quarter = p.rot === 90 || p.rot === 270;
    const W = (quarter ? p.h : p.w) * k;
    const H = (quarter ? p.w : p.h) * k;
    const X = p.x * k, Y = p.y * k;
    // El tile puede estar armado con otra resolución que la hoja.
    const f = pxPerMm / tilePxPerMm(tile);
    g.save();
    if (p.rot === 90) g.translate(X + H, Y), g.rotate(Math.PI / 2);
    else if (p.rot === 180) g.translate(X + W, Y + H), g.rotate(Math.PI);
    else if (p.rot === 270) g.translate(X, Y + W), g.rotate(-Math.PI / 2);
    else g.translate(X, Y);
    g.drawImage(tile, 0, 0, tile.width * f, tile.height * f);
    g.restore();
  }
  return c;
}

/** Resolución con la que se armó cada tile (px/mm). */
const tileRes = new WeakMap<HTMLCanvasElement, number>();
const tilePxPerMm = (t: HTMLCanvasElement) => tileRes.get(t) ?? OUT_PX_PER_MM;

/** Agrega al PNG la resolución (pHYs), para que AnyCut lo abra con la medida real. */
export async function pngWithDpi(blob: Blob, dpi: number): Promise<Blob> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const ppm = Math.round(dpi / 0.0254);
  const chunk = new Uint8Array(21);
  const dv = new DataView(chunk.buffer);
  dv.setUint32(0, 9);
  chunk.set([0x70, 0x48, 0x59, 0x73], 4); // "pHYs"
  dv.setUint32(8, ppm);
  dv.setUint32(12, ppm);
  chunk[16] = 1; // unidad: metro
  dv.setUint32(17, crc32(chunk.subarray(4, 17)));
  // Después del IHDR (8 de firma + 25 del IHDR).
  const at = 33;
  const out = new Uint8Array(bytes.length + chunk.length);
  out.set(bytes.subarray(0, at), 0);
  out.set(chunk, at);
  out.set(bytes.subarray(at), at + chunk.length);
  return new Blob([out], { type: 'image/png' });
}

let crcTable: Uint32Array | null = null;
function crc32(data: Uint8Array): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (const b of data) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
