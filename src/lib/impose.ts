// Algoritmo de imposición: función pura, sin React ni PDF.
// Recibe la medida final, el pliego y los ajustes, y devuelve dónde va cada celda.
import { SheetSpec, isRoll } from './sheets';
import { Rect } from './units';

export interface ImposeInput {
  sheet: SheetSpec;
  /** Medida final (sin sangrado), en mm. */
  w: number;
  h: number;
  bleed: number;
  gap: number;
  margin: number;
  /** Cantidad total de unidades a imponer. */
  qty: number;
  /** Permitir probar el diseño rotado 90°. Por defecto, sí. */
  allowRotate?: boolean;
}

export interface Cell extends Rect {
  /** Celda completa (con sangrado). `trim` es el corte final. */
  trim: Rect;
  col: number;
  row: number;
}

export interface ImposeResult {
  fits: boolean;
  /** true = el diseño va girado 90° en el pliego. */
  rotated: boolean;
  roll: boolean;
  cellW: number;
  cellH: number;
  cols: number;
  rows: number;
  /** Unidades por pliego (en rollo: por fila). */
  perSheet: number;
  /** Pliegos necesarios (en rollo, siempre 1: una sola página larga). */
  sheets: number;
  sheetW: number;
  /** Alto del pliego; en rollo es el largo calculado. */
  sheetH: number;
  /** Celdas de UN pliego completo (en rollo: todas las unidades). */
  cells: Cell[];
  /** Aprovechamiento del papel, 0 a 1. */
  utilization: number;
  /** Lugares vacíos en el último pliego (en rollo: en la última fila). */
  leftover: number;
  /** Largo del rollo en metros (solo rollo). */
  meters: number;
  /** Sugerencia cuando no entra. */
  suggestion?: string;
}

const EPS = 1e-6;

/** Cuántas celdas de tamaño `cell` entran en `space`, con separación `gap`. */
export function fitCount(space: number, cell: number, gap: number): number {
  if (cell <= 0) return 0;
  return Math.max(0, Math.floor((space + gap + EPS) / (cell + gap)));
}

interface Option {
  rotated: boolean;
  cellW: number;
  cellH: number;
  cols: number;
  rows: number;
  per: number;
  length: number; // solo rollo
}

export function impose(input: ImposeInput): ImposeResult {
  const { sheet, bleed, gap, margin } = input;
  const qty = Math.max(0, Math.floor(input.qty));
  const roll = isRoll(sheet);
  const allowRotate = input.allowRotate ?? true;

  const usableW = sheet.w - 2 * margin;
  const usableH = roll ? Infinity : (sheet.h as number) - 2 * margin;

  const build = (rotated: boolean): Option => {
    const fw = rotated ? input.h : input.w;
    const fh = rotated ? input.w : input.h;
    const cellW = fw + 2 * bleed;
    const cellH = fh + 2 * bleed;
    const cols = fitCount(usableW, cellW, gap);
    if (roll) {
      const rows = cols > 0 ? Math.max(1, Math.ceil(qty / cols)) : 0;
      const length = 2 * margin + rows * cellH + Math.max(0, rows - 1) * gap;
      return { rotated, cellW, cellH, cols, rows, per: cols, length };
    }
    const rows = fitCount(usableH, cellH, gap);
    return { rotated, cellW, cellH, cols, rows, per: cols * rows, length: 0 };
  };

  const normal = build(false);
  let best = normal;
  if (allowRotate) {
    const rot = build(true);
    if (rot.per > normal.per) best = rot;
    // En el rollo, si empatan por fila, gana el que gasta menos metros.
    else if (roll && rot.per === normal.per && rot.per > 0 && rot.length < normal.length - EPS) best = rot;
  }

  const fw = best.rotated ? input.h : input.w;
  const fh = best.rotated ? input.w : input.h;

  if (best.per === 0) {
    return {
      fits: false,
      rotated: false,
      roll,
      cellW: best.cellW,
      cellH: best.cellH,
      cols: 0,
      rows: 0,
      perSheet: 0,
      sheets: 0,
      sheetW: sheet.w,
      sheetH: roll ? 0 : (sheet.h as number),
      cells: [],
      utilization: 0,
      leftover: 0,
      meters: 0,
      suggestion: suggest(input),
    };
  }

  const sheetW = sheet.w;
  const sheetH = roll ? best.length : (sheet.h as number);
  const cols = best.cols;
  const rows = best.rows;

  // Centrar la grilla. En el rollo se centra a lo ancho y arranca en el margen.
  const gridW = cols * best.cellW + (cols - 1) * gap;
  const gridH = rows * best.cellH + (rows - 1) * gap;
  const x0 = (sheetW - gridW) / 2;
  const y0 = roll ? margin : (sheetH - gridH) / 2;

  const count = roll ? qty : cols * rows;
  const cells: Cell[] = [];
  for (let i = 0; i < count; i++) {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x = x0 + col * (best.cellW + gap);
    const y = y0 + row * (best.cellH + gap);
    cells.push({
      x,
      y,
      w: best.cellW,
      h: best.cellH,
      col,
      row,
      trim: { x: x + bleed, y: y + bleed, w: fw, h: fh },
    });
  }

  const unitArea = input.w * input.h;
  let sheets: number;
  let utilization: number;
  let leftover: number;
  if (roll) {
    sheets = qty > 0 ? 1 : 0;
    utilization = qty > 0 ? (qty * unitArea) / (sheetW * sheetH) : 0;
    leftover = rows * cols - qty;
  } else {
    const per = cols * rows;
    sheets = Math.ceil(qty / per);
    utilization = (per * unitArea) / (sheetW * sheetH);
    leftover = sheets * per - qty;
  }

  return {
    fits: true,
    rotated: best.rotated,
    roll,
    cellW: best.cellW,
    cellH: best.cellH,
    cols,
    rows,
    perSheet: best.per,
    sheets,
    sheetW,
    sheetH,
    cells,
    utilization,
    leftover,
    meters: roll ? sheetH / 1000 : 0,
  };
}

function suggest(input: ImposeInput): string {
  const cw = input.w + 2 * input.bleed;
  const ch = input.h + 2 * input.bleed;
  const big = Math.max(cw, ch) + 2 * input.margin;
  const small = Math.min(cw, ch) + 2 * input.margin;
  if (input.sheet.id === 'A4' && small <= 297 && big <= 420) return 'Probá con A3.';
  if (input.sheet.id !== 'ROLL610' && small <= 610) return 'Probá en el rollo de 61 cm.';
  return 'Reducí el margen, el sangrado o la medida.';
}
