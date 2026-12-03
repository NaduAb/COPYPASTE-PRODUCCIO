// Lectura rápida de cada archivo subido, con caché: cada archivo se procesa una sola vez.
// - Imágenes: tamaño y miniatura con el decodificador del navegador (sin pasar por PDF).
// - PDFs: tamaños con pdf-lib y miniaturas con pdfjs.
// El análisis lento (resolución y color) va en una segunda etapa que no frena la vista previa.
// El PDF combinado para exportar se arma recién cuando hace falta (ver filesToPdf).
import type { PageInfo } from '../pageinfo';
import { PT_PER_MM, ptToMm } from '../units';
import { analyzeColor, ColorReport } from './color';
import { IMAGE_ASSUMED_PPI, isPdf, readPages } from './read';
import { ImageUse, analyzeImages, openPdf, renderThumbs } from './render';

/** Lo que hace falta para la vista previa. */
export interface SourceBasic {
  pages: PageInfo[]; // índices desde 0, relativos a este archivo
  thumbs: string[];
  rotatedPages: number[];
}

/** Análisis lento, para el control previo. */
export interface SourceDeep {
  images: ImageUse[][];
  color: ColorReport;
}

interface Entry {
  basic: Promise<SourceBasic>;
  deep: Promise<SourceDeep>;
}

/** Lado mayor de las miniaturas, en píxeles. */
const THUMB_PX = 600;
/** Máximo de páginas de un PDF que se analizan en detalle. */
const DEEP_PAGE_LIMIT = 50;

const cache = new Map<string, Entry>();
const keyOf = (f: File) => `${f.name}|${f.size}|${f.lastModified}`;

export function getSource(file: File): Entry {
  const key = keyOf(file);
  let e = cache.get(key);
  if (!e) {
    e = isPdf(file) ? pdfEntry(file) : imageEntry(file);
    // Si falla, se saca de la caché para poder reintentar.
    e.basic.catch(() => cache.delete(key));
    cache.set(key, e);
  }
  return e;
}

// ---------- Imágenes ----------

/** Cantidad de componentes de color de un JPEG (3 = RGB, 4 = CMYK), leyendo su encabezado. */
function jpegComponents(bytes: Uint8Array): number | null {
  let i = 2;
  while (i + 9 < bytes.length) {
    if (bytes[i] !== 0xff) return null;
    const marker = bytes[i + 1];
    const len = (bytes[i + 2] << 8) | bytes[i + 3];
    // SOF0..SOF15 (menos DHT, JPG y DAC): ahí está la cantidad de componentes.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return bytes[i + 9];
    i += 2 + len;
  }
  return null;
}

function imageEntry(file: File): Entry {
  const basic = (async (): Promise<SourceBasic> => {
    const bmp = await createImageBitmap(file).catch(() => {
      throw new Error(`No se pudo leer "${file.name}". Probá con JPG o PNG.`);
    });
    const k = 72 / IMAGE_ASSUMED_PPI; // puntos por píxel
    const wPt = bmp.width * k;
    const hPt = bmp.height * k;
    const scale = THUMB_PX / Math.max(bmp.width, bmp.height);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bmp.width * Math.min(1, scale)));
    canvas.height = Math.max(1, Math.round(bmp.height * Math.min(1, scale)));
    const g = canvas.getContext('2d')!;
    // Los PNG conservan la transparencia (ej.: marcos con el hueco de la foto, pies sin fondo).
    const png = file.type === 'image/png';
    if (!png) {
      g.fillStyle = '#fff';
      g.fillRect(0, 0, canvas.width, canvas.height);
    }
    g.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close();
    return {
      pages: [{ index: 0, w: ptToMm(wPt), h: ptToMm(hPt), boxPt: { left: 0, bottom: 0, right: wPt, top: hPt } }],
      thumbs: [png ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', 0.85)],
      rotatedPages: [],
    };
  })();
  const deep = (async (): Promise<SourceDeep> => {
    const b = await basic;
    const p = b.pages[0];
    const pxW = Math.round((p.w * PT_PER_MM * IMAGE_ASSUMED_PPI) / 72);
    const pxH = Math.round((p.h * PT_PER_MM * IMAGE_ASSUMED_PPI) / 72);
    const head = new Uint8Array(await file.slice(0, 256 * 1024).arrayBuffer());
    const isJpeg = head[0] === 0xff && head[1] === 0xd8;
    const cmyk = isJpeg && jpegComponents(head) === 4;
    return {
      images: [[{ pxW, pxH, wPt: p.boxPt.right, hPt: p.boxPt.top }]],
      color: { rgbImages: cmyk ? 0 : 1, cmykImages: cmyk ? 1 : 0, rgbVectors: false },
    };
  })();
  return { basic, deep };
}

// ---------- PDFs ----------

function pdfEntry(file: File): Entry {
  const bytesP = file.arrayBuffer().then((b) => new Uint8Array(b));
  const docP = bytesP.then((b) => openPdf(b));
  const basic = (async (): Promise<SourceBasic> => {
    const bytes = await bytesP;
    const [{ pages, rotatedPages }, thumbs] = await Promise.all([readPages(bytes), docP.then((d) => renderThumbs(d, THUMB_PX))]);
    return { pages, thumbs, rotatedPages };
  })();
  const deep = (async (): Promise<SourceDeep> => {
    await basic; // primero la vista previa
    const [doc, bytes] = await Promise.all([docP, bytesP]);
    const images: ImageUse[][] = [];
    for (let i = 0; i < Math.min(doc.numPages, DEEP_PAGE_LIMIT); i++) images.push(await analyzeImages(doc, i));
    const color = await analyzeColor(bytes).catch(() => ({ rgbImages: 0, cmykImages: 0, rgbVectors: false }));
    void doc.loadingTask.destroy();
    return { images, color };
  })();
  return { basic, deep };
}
