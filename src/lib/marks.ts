// Marcas de corte y de registro, como geometría en mm (Y hacia abajo).
import type { Cell, ImposeResult } from './impose';
import type { Rect } from './units';

export interface Line {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface CropMarkOptions {
  /** Largo del trazo (mm). */
  length: number;
  /** Distancia entre el borde del sangrado y el comienzo del trazo (mm). */
  offset: number;
}

export const DEFAULT_CROP: CropMarkOptions = { length: 5, offset: 1 };

/** Espesor de las marcas de corte, en puntos. */
export const CROP_STROKE_PT = 0.25;

const key = (n: number) => Math.round(n * 100) / 100;

/**
 * Marcas de corte por fuera de la grilla, alineadas con cada línea de corte.
 * Las líneas compartidas entre celdas vecinas se dibujan una sola vez.
 */
export function cropMarks(layout: ImposeResult, opts: CropMarkOptions = DEFAULT_CROP): Line[] {
  if (!layout.fits || layout.cells.length === 0) return [];
  const cells = layout.cells;
  const left = Math.min(...cells.map((c) => c.x));
  const right = Math.max(...cells.map((c) => c.x + c.w));
  const top = Math.min(...cells.map((c) => c.y));
  const bottom = Math.max(...cells.map((c) => c.y + c.h));

  const xs = new Map<number, number>();
  const ys = new Map<number, number>();
  for (const c of cells) {
    for (const x of [c.trim.x, c.trim.x + c.trim.w]) xs.set(key(x), x);
    for (const y of [c.trim.y, c.trim.y + c.trim.h]) ys.set(key(y), y);
  }

  // Si el margen no alcanza, el trazo se acorta para no salirse del pliego.
  const room = (space: number) => Math.max(0, Math.min(opts.length, space - opts.offset));
  const lenTop = room(top);
  const lenBottom = room(layout.sheetH - bottom);
  const lenLeft = room(left);
  const lenRight = room(layout.sheetW - right);

  const lines: Line[] = [];
  for (const x of xs.values()) {
    if (lenTop > 0) lines.push({ x1: x, y1: top - opts.offset, x2: x, y2: top - opts.offset - lenTop });
    if (lenBottom > 0) lines.push({ x1: x, y1: bottom + opts.offset, x2: x, y2: bottom + opts.offset + lenBottom });
  }
  for (const y of ys.values()) {
    if (lenLeft > 0) lines.push({ x1: left - opts.offset, y1: y, x2: left - opts.offset - lenLeft, y2: y });
    if (lenRight > 0) lines.push({ x1: right + opts.offset, y1: y, x2: right + opts.offset + lenRight, y2: y });
  }
  return lines;
}

export type Corner = 'tl' | 'tr' | 'bl' | 'br';

/** Configuración de las marcas de registro del plotter de corte. */
export interface RegistrationConfig {
  /** Lado del cuadrado (mm). */
  size: number;
  /** Distancia desde el borde del pliego (mm). */
  offset: number;
  corners: Corner[];
}

export const DEFAULT_REGISTRATION: RegistrationConfig = {
  size: 5,
  offset: 5,
  corners: ['tl', 'tr', 'bl'],
};

export function registrationMarks(sheetW: number, sheetH: number, cfg: RegistrationConfig): Rect[] {
  return cfg.corners.map((corner) => {
    const x = corner.endsWith('l') ? cfg.offset : sheetW - cfg.offset - cfg.size;
    const y = corner.startsWith('t') ? cfg.offset : sheetH - cfg.offset - cfg.size;
    return { x, y, w: cfg.size, h: cfg.size };
  });
}

/** Largo de cada trazo de las marcas internas (mm). */
export const INNER_MARK_LENGTH = 3;

/**
 * Marcas en los vértices entre tarjetas: desde cada esquina del corte salen dos trazos cortos
 * hacia afuera de la tarjeta, sobre la prolongación de sus líneas de corte.
 * Nunca entran en el área final de otra tarjeta (pueden ir sobre un borde de corte o sobre la demasía).
 */
export function innerCropMarks(cells: Cell[], length = INNER_MARK_LENGTH): Line[] {
  if (cells.length < 2) return [];
  const trims = cells.map((c) => c.trim);
  const left = Math.min(...cells.map((c) => c.x));
  const right = Math.max(...cells.map((c) => c.x + c.w));
  const top = Math.min(...cells.map((c) => c.y));
  const bottom = Math.max(...cells.map((c) => c.y + c.h));
  const E = 1e-6;
  const lines: Line[] = [];
  const seen = new Set<string>();

  const add = (x1: number, y1: number, x2: number, y2: number) => {
    if (Math.hypot(x2 - x1, y2 - y1) < 0.2) return;
    const k = [x1, y1, x2, y2].map((n) => Math.round(n * 100)).join(',');
    if (!seen.has(k)) {
      seen.add(k);
      lines.push({ x1, y1, x2, y2 });
    }
  };

  // Trazo horizontal desde (x, y) hacia dir (±1): se corta al entrar en otra tarjeta o al salir de la grilla.
  const horizontal = (x: number, y: number, dir: 1 | -1) => {
    let end = x + dir * length;
    for (const r of trims) {
      if (!(y > r.y + E && y < r.y + r.h - E)) continue; // en el borde de otra tarjeta, se permite
      if (dir > 0 && r.x >= x - E && r.x < end) end = r.x;
      if (dir < 0 && r.x + r.w <= x + E && r.x + r.w > end) end = r.x + r.w;
    }
    end = Math.min(right, Math.max(left, end));
    add(x, y, end, y);
  };
  const vertical = (x: number, y: number, dir: 1 | -1) => {
    let end = y + dir * length;
    for (const r of trims) {
      if (!(x > r.x + E && x < r.x + r.w - E)) continue;
      if (dir > 0 && r.y >= y - E && r.y < end) end = r.y;
      if (dir < 0 && r.y + r.h <= y + E && r.y + r.h > end) end = r.y + r.h;
    }
    end = Math.min(bottom, Math.max(top, end));
    add(x, y, x, end);
  };

  for (const t of trims) {
    const x0 = t.x, x1 = t.x + t.w, y0 = t.y, y1 = t.y + t.h;
    // Cada esquina: un trazo horizontal y uno vertical, hacia afuera de la tarjeta.
    horizontal(x0, y0, -1); vertical(x0, y0, -1);
    horizontal(x1, y0, 1); vertical(x1, y0, -1);
    horizontal(x0, y1, -1); vertical(x0, y1, 1);
    horizontal(x1, y1, 1); vertical(x1, y1, 1);
  }
  return lines;
}

/** Largo de cada brazo de las cruces (mm desde el centro). */
export const CROSS_ARM = 3;

/**
 * Marcas en cruz: una "+" centrada en cada esquina de corte (sin repetir las compartidas entre
 * piezas pegadas). Se recortan al borde del pliego.
 * Con `inner` en false, sólo van en las esquinas del contorno de la grilla.
 */
export function crossMarks(cells: Cell[], sheetW: number, sheetH: number, arm = CROSS_ARM, inner = true): Line[] {
  if (!cells.length) return [];
  const left = Math.min(...cells.map((c) => c.trim.x));
  const right = Math.max(...cells.map((c) => c.trim.x + c.trim.w));
  const top = Math.min(...cells.map((c) => c.trim.y));
  const bottom = Math.max(...cells.map((c) => c.trim.y + c.trim.h));
  const near = (a: number, b: number) => Math.abs(a - b) < 1e-3;
  const onBorder = (px: number, py: number) => near(px, left) || near(px, right) || near(py, top) || near(py, bottom);
  const seen = new Set<string>();
  const out: Line[] = [];
  const clampX = (v: number) => Math.min(sheetW, Math.max(0, v));
  const clampY = (v: number) => Math.min(sheetH, Math.max(0, v));
  for (const c of cells) {
    const { x, y, w, h } = c.trim;
    for (const [px, py] of [[x, y], [x + w, y], [x, y + h], [x + w, y + h]]) {
      const key = `${px.toFixed(3)},${py.toFixed(3)}`;
      if (seen.has(key) || (!inner && !onBorder(px, py))) continue;
      seen.add(key);
      out.push({ x1: clampX(px - arm), y1: py, x2: clampX(px + arm), y2: py });
      out.push({ x1: px, y1: clampY(py - arm), x2: px, y2: clampY(py + arm) });
    }
  }
  return out;
}
