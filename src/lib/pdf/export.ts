// Exportación con pdf-lib: cada página del cliente se embebe como XObject
// y se dibuja en el pliego con la matriz calculada en plan.ts.
import {
  PDFDocument,
  PDFEmbeddedPage,
  PDFPage,
  clip,
  cmyk,
  concatTransformationMatrix,
  endPath,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
} from 'pdf-lib';
import { Matrix, compose } from '../affine';
import { CROP_STROKE_PT } from '../marks';
import type { PageInfo } from '../pageinfo';
import type { Plan, SheetPlan } from '../plan';
import type { SheetId } from '../sheets';
import { PT_PER_MM as K } from '../units';

/** Color de registración (sale en todas las tintas). */
const REGISTRATION = cmyk(1, 1, 1, 1);
/** Negro puro para las marcas del plotter de corte. */
const BLACK_K = cmyk(0, 0, 0, 1);

function drawPlacement(page: PDFPage, emb: PDFEmbeddedPage, info: PageInfo, sheetH: number, m: Matrix, clipRect: { x: number; y: number; w: number; h: number }) {
  // Forma embebida (pt, Y arriba) → página en mm (Y abajo)
  const p2d: Matrix = [1 / K, 0, 0, -1 / K, 0, info.h];
  // Pliego en mm (Y abajo) → pliego en pt (Y arriba)
  const d2p: Matrix = [K, 0, 0, -K, 0, K * sheetH];
  const full = compose(d2p, compose(m, p2d));
  page.pushOperators(
    pushGraphicsState(),
    rectangle(clipRect.x * K, (sheetH - clipRect.y - clipRect.h) * K, clipRect.w * K, clipRect.h * K),
    clip(),
    endPath(),
    concatTransformationMatrix(...full),
  );
  page.drawPage(emb, { x: 0, y: 0, width: emb.width, height: emb.height });
  page.pushOperators(popGraphicsState());
}

function drawSheet(out: PDFDocument, sheet: SheetPlan, embeds: Map<number, PDFEmbeddedPage>, pages: PageInfo[]) {
  const page = out.addPage([sheet.w * K, sheet.h * K]);
  const H = sheet.h;
  for (const pl of sheet.placements) {
    const emb = embeds.get(pl.page)!;
    for (const mm of pl.mirrors) drawPlacement(page, emb, pages[pl.page], H, mm, pl.clip);
    drawPlacement(page, emb, pages[pl.page], H, pl.matrix, pl.clip);
  }
  for (const l of sheet.cropLines) {
    page.drawLine({
      start: { x: l.x1 * K, y: (H - l.y1) * K },
      end: { x: l.x2 * K, y: (H - l.y2) * K },
      thickness: CROP_STROKE_PT,
      color: REGISTRATION,
      opacity: sheet.markOpacity ?? 1,
    });
  }
  for (const r of sheet.regMarks) {
    page.drawRectangle({ x: r.x * K, y: (H - r.y - r.h) * K, width: r.w * K, height: r.h * K, color: BLACK_K });
  }
}

export async function exportPdf(bytes: Uint8Array, pages: PageInfo[], plan: Plan): Promise<Uint8Array> {
  const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const out = await PDFDocument.create();
  out.setTitle('Pliego Copy-Paste');
  out.setCreator('Copy-Paste Producción');

  const used = new Set(plan.sheets.flatMap((s) => s.placements.map((p) => p.page)));
  const embeds = new Map<number, PDFEmbeddedPage>();
  for (const i of used) {
    embeds.set(i, await out.embedPage(src.getPage(i), pages[i].boxPt));
  }
  for (const sheet of plan.sheets) drawSheet(out, sheet, embeds, pages);
  return out.save();
}

const SHEET_NAME: Record<SheetId, string> = { A4: 'A4', A3: 'A3', ROLL610: 'Rollo610' };

/** {producto}_{medida}_{pliego}_{cantidad}u_{fecha}.pdf */
export function exportName(productId: string, w: number, h: number, sheet: SheetId, qty: number, ext = 'pdf', date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const fecha = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  return `${productId}_${w}x${h}_${SHEET_NAME[sheet]}_${qty}u_${fecha}.${ext}`;
}

export function download(data: Uint8Array | string, name: string, type: string) {
  const blob = new Blob([data as BlobPart], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
