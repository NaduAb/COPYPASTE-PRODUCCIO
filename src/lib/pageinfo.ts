// Información de cada página del PDF del cliente, en mm.
import type { Rect } from './units';

export interface PageInfo {
  index: number;
  /** Tamaño visible (CropBox/MediaBox) en mm. */
  w: number;
  h: number;
  /** La misma caja en puntos, tal como está en el PDF (para embedPage). */
  boxPt: { left: number; bottom: number; right: number; top: number };
  /** TrimBox relativa a la caja visible (mm, Y hacia abajo), si el PDF la trae distinta. */
  trimBox?: Rect;
}

export interface TrimResolution {
  /** Zona de corte dentro de la página (mm, Y hacia abajo). */
  trim: Rect;
  /** true = la página ya trae sangrado alrededor del corte. */
  hasBleed: boolean;
  /** Cómo se detectó. */
  via: 'trimbox' | 'medida' | 'ninguno';
}

const near = (a: number, b: number, tol = 1) => Math.abs(a - b) <= tol;

/** Máximo sangrado que se reconoce automáticamente en un archivo (mm por lado). */
const MAX_FILE_BLEED = 10;

/**
 * Detecta si la página trae sangrado: primero por TrimBox,
 * después comparando su tamaño con medida final + 2×sangrado (en cualquier orientación).
 */
export function resolveTrim(page: PageInfo, w: number, h: number, bleed: number): TrimResolution {
  if (page.trimBox) {
    const t = page.trimBox;
    const inset = Math.min(t.x, t.y, page.w - t.x - t.w, page.h - t.y - t.h);
    return { trim: t, hasBleed: inset > 0.4, via: 'trimbox' };
  }
  if (bleed > 0) {
    const bw = w + 2 * bleed;
    const bh = h + 2 * bleed;
    if ((near(page.w, bw) && near(page.h, bh)) || (near(page.w, bh) && near(page.h, bw))) {
      return {
        trim: { x: bleed, y: bleed, w: page.w - 2 * bleed, h: page.h - 2 * bleed },
        hasBleed: true,
        via: 'medida',
      };
    }
  }
  // El archivo trae su propio sangrado (aunque el ajuste sea otro, incluso 0):
  // la página es la medida final + un borde parejo de 0,5 a 10 mm por lado.
  for (const [fw, fh] of [
    [w, h],
    [h, w],
  ]) {
    const dx = (page.w - fw) / 2;
    const dy = (page.h - fh) / 2;
    if (dx >= 0.5 && dx <= MAX_FILE_BLEED && Math.abs(dx - dy) <= 0.5) {
      return { trim: { x: dx, y: dy, w: fw, h: fh }, hasBleed: true, via: 'medida' };
    }
  }
  return { trim: { x: 0, y: 0, w: page.w, h: page.h }, hasBleed: false, via: 'ninguno' };
}

export const isLandscape = (w: number, h: number) => w > h + 0.5;
export const isPortrait = (w: number, h: number) => h > w + 0.5;
