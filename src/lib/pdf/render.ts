// pdfjs-dist: miniaturas para la vista previa y análisis de las imágenes (resolución).
import * as pdfjs from 'pdfjs-dist';
import workerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { PDFDocumentProxy } from 'pdfjs-dist';

pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;

export async function openPdf(bytes: Uint8Array): Promise<PDFDocumentProxy> {
  // pdfjs se queda con el buffer: le pasamos una copia.
  return pdfjs.getDocument({ data: bytes.slice() }).promise;
}

/** Renderiza cada página como imagen (lado mayor = maxPx) para la vista previa. */
export async function renderThumbs(doc: PDFDocumentProxy, maxPx = 700, limit = 200): Promise<string[]> {
  const out: string[] = [];
  const n = Math.min(doc.numPages, limit);
  for (let i = 1; i <= n; i++) {
    const page = await doc.getPage(i);
    const base = page.getViewport({ scale: 1, rotation: 0 });
    // Usamos rotación 0 para que coincida con lo que embebe pdf-lib.
    const scale = maxPx / Math.max(base.width, base.height);
    const vp = page.getViewport({ scale, rotation: 0 });
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(vp.width);
    canvas.height = Math.ceil(vp.height);
    await page.render({ canvas, viewport: vp }).promise;
    out.push(canvas.toDataURL('image/jpeg', 0.85));
    page.cleanup();
  }
  return out;
}

export interface ImageUse {
  /** Píxeles de la imagen. */
  pxW: number;
  pxH: number;
  /** Tamaño con que se dibuja en la página, en puntos. */
  wPt: number;
  hPt: number;
}

type M = number[];
const mul = (m1: M, m2: M): M => [
  m1[0] * m2[0] + m1[2] * m2[1],
  m1[1] * m2[0] + m1[3] * m2[1],
  m1[0] * m2[2] + m1[2] * m2[3],
  m1[1] * m2[2] + m1[3] * m2[3],
  m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
  m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
];

/** Recorre los operadores de la página y anota cada imagen con su tamaño dibujado. */
export async function analyzeImages(doc: PDFDocumentProxy, pageIndex: number): Promise<ImageUse[]> {
  const page = await doc.getPage(pageIndex + 1);
  const ops = await page.getOperatorList();
  const O = pdfjs.OPS;
  const stack: M[] = [];
  let ctm: M = [1, 0, 0, 1, 0, 0];
  const uses: ImageUse[] = [];
  const record = (pxW: number, pxH: number) => {
    // La imagen ocupa el cuadrado unidad transformado por la matriz actual.
    const wPt = Math.hypot(ctm[0], ctm[1]);
    const hPt = Math.hypot(ctm[2], ctm[3]);
    if (pxW > 0 && pxH > 0 && wPt > 1 && hPt > 1) uses.push({ pxW, pxH, wPt, hPt });
  };
  for (let i = 0; i < ops.fnArray.length; i++) {
    const fn = ops.fnArray[i];
    const args = ops.argsArray[i] as any[];
    if (fn === O.save) stack.push(ctm);
    else if (fn === O.restore) ctm = stack.pop() ?? [1, 0, 0, 1, 0, 0];
    else if (fn === O.transform) ctm = mul(ctm, Array.from(args as number[]));
    else if (fn === O.paintFormXObjectBegin) {
      stack.push(ctm);
      if (args?.[0]) ctm = mul(ctm, Array.from(args[0] as number[]));
    } else if (fn === O.paintFormXObjectEnd) ctm = stack.pop() ?? [1, 0, 0, 1, 0, 0];
    else if (fn === O.paintImageXObject) record(args[1], args[2]);
    else if (fn === O.paintInlineImageXObject) record(args[0]?.width ?? 0, args[0]?.height ?? 0);
  }
  page.cleanup();
  return uses;
}
