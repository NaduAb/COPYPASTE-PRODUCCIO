// Arma el "plan" de cada pliego: qué página va en qué celda, con qué giro y escala,
// y dónde van las marcas. Lo usan la vista previa (SVG) y la exportación (PDF),
// así lo que se ve es exactamente lo que se imprime.
import { Matrix, apply, compose, rotateVisual, scale, translate } from './affine';
import { Cell, ImposeResult, impose } from './impose';
import { Line, cropMarks, crossMarks, innerCropMarks, registrationMarks, DEFAULT_REGISTRATION } from './marks';
import { PhotoAdjust, adjustMatrix } from './photoAdjust';
import { PageInfo, resolveTrim } from './pageinfo';
import { SHEETS, SheetId } from './sheets';
import type { Rect } from './units';
import type { PreparedItem, PreparedJob, ProductConfig, Rotation, Shape, SizeOption } from '../products/types';

export type BleedFix = 'none' | 'scale' | 'mirror';

export interface JobSettings {
  /** Medida elegida de la lista del producto; −1 = medida personalizada (customSize). */
  sizeIndex: number;
  /** Medida escrita a mano, cuando sizeIndex es −1. */
  customSize?: SizeOption;
  sheet: SheetId;
  bleed: number;
  gap: number;
  margin: number;
  qty: number;
  marksOn: boolean;
  options: Record<string, string>;
  /** Qué hacer si el archivo no trae sangrado. */
  bleedFix: BleedFix;
  /** Demasía por cara (ej.: { Dorso: 'mirror' }). Si una cara no está, usa bleedFix. */
  bleedFixBySide?: Record<string, BleedFix>;
  /** En qué cara van las marcas cuando hay frente y dorso: nombre de la cara o 'ambas'. */
  marksSide?: string;
  /** Marcas también en los vértices entre tarjetas. Por defecto, sí. */
  innerMarks?: boolean;
  /** Pliego horizontal (se intercambian ancho y alto). No aplica al rollo. */
  landscape?: boolean;
  /** Fondo de más en el borde exterior de la grilla (mm), si el producto lo ofrece. */
  outerBleed?: number;
}

/** Demasía que se aplica a una cara. */
export const bleedFixFor = (s: JobSettings, side: string): BleedFix => s.bleedFixBySide?.[side] ?? s.bleedFix;

export interface Placement {
  page: number;
  /** Página (mm, Y abajo, origen en su esquina) → pliego (mm, Y abajo). */
  matrix: Matrix;
  /** Recorte en el pliego: lo que cae afuera no se dibuja. */
  clip: Rect;
  /** Copias espejadas para fabricar sangrado (se dibujan antes que la principal). */
  mirrors: Matrix[];
  /** Contorno exterior del producto (marco de polaroid), solo para la vista previa. */
  frame?: Rect;
}

export interface CutShape {
  rect: Rect;
  shape: Shape;
  radius: number;
}

export interface SheetPlan {
  side: string;
  /** Número de pliego dentro de su cara (desde 1). */
  number: number;
  w: number;
  h: number;
  placements: Placement[];
  cells: Cell[];
  cropLines: Line[];
  /** Opacidad de las marcas de corte (0–1). */
  markOpacity: number;
  regMarks: Rect[];
  cuts: CutShape[];
  /** Cuántas veces hay que imprimir este pliego. */
  copies: number;
}

export interface Plan {
  ok: boolean;
  error?: string;
  layout: ImposeResult;
  sheets: SheetPlan[];
  units: number;
  sides: string[];
  warnings: string[];
  /** Páginas del PDF que se usan en el trabajo (para el control previo). */
  usedPages: number[];
}

export function defaultSettings(p: ProductConfig): JobSettings {
  const options: Record<string, string> = {};
  for (const o of p.options ?? []) options[o.id] = o.default;
  return {
    sizeIndex: 0,
    sheet: p.defaultSheet,
    landscape: p.defaultLandscape ?? false,
    bleed: p.bleed,
    gap: p.gap,
    margin: p.margin,
    qty: p.defaultQty,
    marksOn: p.marks !== 'none',
    options,
    bleedFix: 'none',
  };
}

/** Matriz que lleva el rectángulo `src` (en la página) a `target` (en el pliego), girado y escalado. */
export function fitMatrix(src: Rect, target: Rect, rot: Rotation, fit: 'fill' | 'fit'): Matrix {
  const swap = rot === 90 || rot === 270;
  const ew = swap ? src.h : src.w;
  const eh = swap ? src.w : src.h;
  const s = fit === 'fill' ? Math.max(target.w / ew, target.h / eh) : Math.min(target.w / ew, target.h / eh);
  return compose(
    translate(target.x + target.w / 2, target.y + target.h / 2),
    compose(scale(s, s), compose(rotateVisual(rot), translate(-(src.x + src.w / 2), -(src.y + src.h / 2)))),
  );
}

/** Lleva un rectángulo del diseño (sin girar) a la celda girada. */
export function mapRect(r: Rect, dw: number, dh: number, rot: Rotation): Rect {
  switch (rot) {
    case 0:
      return { ...r };
    case 90:
      return { x: r.y, y: dw - r.x - r.w, w: r.h, h: r.w };
    case 180:
      return { x: dw - r.x - r.w, y: dh - r.y - r.h, w: r.w, h: r.h };
    case 270:
      return { x: dh - r.y - r.h, y: r.x, w: r.h, h: r.w };
  }
}

/** Cuánto se mete cada reflejo debajo del diseño (mm de la página), para que no quede una línea blanca en la unión. */
const MIRROR_OVERLAP = 0.05;

/** Reflejos de la página sobre los 4 bordes y las 4 esquinas del corte. */
function mirrorMatrices(src: Rect): Matrix[] {
  // Se refleja apenas por dentro del borde: el reflejo queda un pelito debajo del diseño.
  const e = Math.min(MIRROR_OVERLAP, src.w / 100, src.h / 100);
  const L: Matrix = [-1, 0, 0, 1, 2 * (src.x + e), 0];
  const R: Matrix = [-1, 0, 0, 1, 2 * (src.x + src.w - e), 0];
  const T: Matrix = [1, 0, 0, -1, 0, 2 * (src.y + e)];
  const B: Matrix = [1, 0, 0, -1, 0, 2 * (src.y + src.h - e)];
  return [L, R, T, B, compose(L, T), compose(R, T), compose(L, B), compose(R, B)];
}

/** Contorno de la grilla (bordes de corte de afuera). */
function gridBounds(cells: Cell[]) {
  return {
    left: Math.min(...cells.map((c) => c.trim.x)),
    right: Math.max(...cells.map((c) => c.trim.x + c.trim.w)),
    top: Math.min(...cells.map((c) => c.trim.y)),
    bottom: Math.max(...cells.map((c) => c.trim.y + c.trim.h)),
  };
}

/**
 * Fondo de más sólo hacia afuera de la grilla (para el desfase del doble faz): la pieza que está
 * en el contorno se extiende `outer` mm por ese lado, sin salirse del pliego. Usa el sangrado del
 * archivo si lo trae; si no, espeja el borde.
 */
function extendOuter(
  pl: Placement,
  page: PageInfo,
  cell: Cell,
  b: { left: number; right: number; top: number; bottom: number },
  outer: number,
  size: SizeOption,
  bleed: number,
  sheetW: number,
  sheetH: number,
): Placement {
  const near = (a: number, v: number) => Math.abs(a - v) < 1e-3;
  const t = cell.trim;
  let x0 = pl.clip.x, y0 = pl.clip.y, x1 = pl.clip.x + pl.clip.w, y1 = pl.clip.y + pl.clip.h;
  if (near(t.x, b.left)) x0 = Math.max(0, Math.min(x0, t.x - outer));
  if (near(t.x + t.w, b.right)) x1 = Math.min(sheetW, Math.max(x1, t.x + t.w + outer));
  if (near(t.y, b.top)) y0 = Math.max(0, Math.min(y0, t.y - outer));
  if (near(t.y + t.h, b.bottom)) y1 = Math.min(sheetH, Math.max(y1, t.y + t.h + outer));
  if (x0 === pl.clip.x && y0 === pl.clip.y && x1 === pl.clip.x + pl.clip.w && y1 === pl.clip.y + pl.clip.h) return pl;
  const src = resolveTrim(page, size.w, size.h, bleed);
  const mirrors = pl.mirrors.length || src.hasBleed ? pl.mirrors : mirrorMatrices(src.trim).map((m) => compose(pl.matrix, m));
  return { ...pl, clip: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, mirrors };
}

export function placeItem(
  item: PreparedItem,
  page: PageInfo,
  cell: Cell,
  cellRot: Rotation,
  size: SizeOption,
  bleed: number,
  bleedFix: BleedFix,
): Placement {
  // Un diseño que necesita un cuarto de vuelta, en una celda que ya está girada,
  // se gira para compensar: queda derecho en vez de dado vuelta (180°).
  const quarter = (r: Rotation) => r === 90 || r === 270;
  const itemRot = quarter(cellRot) && quarter(item.rotate) ? (((360 - cellRot) % 360) as Rotation) : item.rotate;
  const rot = ((cellRot + itemRot) % 360) as Rotation;
  const t = resolveTrim(page, size.w, size.h, bleed);

  if (item.window) {
    const w = mapRect(item.window, size.w, size.h, cellRot);
    const target = { x: cell.trim.x + w.x, y: cell.trim.y + w.y, w: w.w, h: w.h };
    if (item.adjust) {
      // Encuadre manual: el desplazamiento está en la foto derecha; se lleva al giro de la celda.
      const [ox, oy] = apply(rotateVisual(cellRot), item.adjust.dx * item.window.w, item.adjust.dy * item.window.h);
      const matrix = adjustMatrix(t.trim, target, rot, item.adjust, { x: ox, y: oy });
      return { page: page.index, matrix, clip: target, mirrors: [], frame: cell.trim };
    }
    return { page: page.index, matrix: fitMatrix(t.trim, target, rot, item.fit), clip: target, mirrors: [], frame: cell.trim };
  }

  const clip: Rect = { x: cell.x, y: cell.y, w: cell.w, h: cell.h };
  if (t.hasBleed || bleed <= 0 || bleedFix === 'none') {
    return { page: page.index, matrix: fitMatrix(t.trim, cell.trim, rot, item.fit), clip, mirrors: [] };
  }
  if (bleedFix === 'scale') {
    return { page: page.index, matrix: fitMatrix(t.trim, clip, rot, item.fit), clip, mirrors: [] };
  }
  const matrix = fitMatrix(t.trim, cell.trim, rot, item.fit);
  return { page: page.index, matrix, clip, mirrors: mirrorMatrices(t.trim).map((m) => compose(matrix, m)) };
}

/** Gráfico fijo encima del diseño (ej.: pie de polaroid): se encaja entero en su rectángulo. */
export function placeOverlay(rect: Rect, page: PageInfo, cell: Cell, cellRot: Rotation, size: SizeOption): Placement {
  const r = mapRect(rect, size.w, size.h, cellRot);
  const target = { x: cell.trim.x + r.x, y: cell.trim.y + r.y, w: r.w, h: r.h };
  const src = { x: 0, y: 0, w: page.w, h: page.h };
  return { page: page.index, matrix: fitMatrix(src, target, cellRot, 'fit'), clip: target, mirrors: [] };
}

const sameItem = (a: PreparedItem, b: PreparedItem) =>
  a.page === b.page && a.rotate === b.rotate && a.fit === b.fit && a.window === b.window && a.adjust === b.adjust;

function mirrorCell(c: Cell, sheetW: number): Cell {
  return {
    ...c,
    x: sheetW - c.x - c.w,
    trim: { ...c.trim, x: sheetW - c.trim.x - c.trim.w },
  };
}

/** Medida del trabajo: la elegida de la lista o la personalizada. */
export function resolveSize(product: ProductConfig, s: Pick<JobSettings, 'sizeIndex' | 'customSize'>): SizeOption {
  if (s.sizeIndex === -1 && s.customSize) return s.customSize;
  return product.sizes[s.sizeIndex] ?? product.sizes[0];
}

/** Nombre de una medida personalizada (ej.: "Círculo Ø 45", "60 × 40 redondeado"). */
export function customLabel(c: Pick<SizeOption, 'w' | 'h' | 'shape'>): string {
  const n = (v: number) => String(Math.round(v * 10) / 10).replace('.', ',');
  if (c.shape === 'circle') return `Círculo Ø ${n(c.w)}`;
  return `${n(c.w)} × ${n(c.h)}${c.shape === 'round' ? ' redondeado' : ''}`;
}

/**
 * Opciones que el producto no deja cambiar: se pisan con sus valores,
 * aunque una plantilla vieja traiga otros.
 */
const fmtMm = (v: number) => String(Math.round(v * 10) / 10).replace('.', ',');

export function withFixedSettings(product: ProductConfig, s: JobSettings): JobSettings {
  const fixed = product.fixedSettings;
  if (!fixed?.length) return s;
  const r = { ...s };
  if (fixed.includes('bleed')) r.bleed = product.bleed;
  if (fixed.includes('bleedFix')) {
    r.bleedFix = 'none';
    r.bleedFixBySide = {};
  }
  if (fixed.includes('gap')) r.gap = product.gap;
  if (fixed.includes('margin')) r.margin = product.margin;
  return r;
}

export function buildPlan(
  product: ProductConfig,
  settings: JobSettings,
  pages: PageInfo[],
  slotPages?: (number | null)[],
  slotRanges?: ({ start: number; end: number } | null)[],
  /** Encuadre manual de cada foto, por página. */
  adjust?: Record<number, PhotoAdjust>,
): Plan {
  settings = withFixedSettings(product, settings);
  const size = resolveSize(product, settings);
  const base = SHEETS[settings.sheet];
  // Pliego horizontal: se intercambian ancho y alto (el rollo no tiene orientación).
  const sheetSpec = settings.landscape && base.h !== null ? { ...base, w: base.h, h: base.w } : base;
  const warnings: string[] = [];

  // Sin archivo, se muestra la grilla con la cantidad elegida.
  const job: PreparedJob | null = pages.length
    ? product.prepare({ pages, size, qty: settings.qty, options: settings.options, slotPages, slotRanges, adjust })
    : null;
  if (job?.warnings) warnings.push(...job.warnings);
  const usedPages = job ? [...new Set(job.sides.flatMap((s) => s.items.map((it) => it.page)))].sort((a, b) => a - b) : [];
  const units = job ? Math.max(...job.sides.map((s) => s.items.length)) : settings.qty;

  // «Fondo de más para el corte» (stickers): no ocupa lugar, sale de la separación entre piezas,
  // así entran los mismos que sin él. Se limita a media separación para no pisar al vecino.
  const outside = product.cutSafety ? settings.bleed : 0;
  const baseLayout = impose({
    sheet: sheetSpec,
    w: size.w,
    h: size.h,
    bleed: outside ? 0 : settings.bleed,
    gap: settings.gap,
    margin: settings.margin,
    qty: units,
  });
  const extra = outside ? Math.max(0, Math.min(outside, settings.gap / 2)) : 0;
  if (outside && extra < outside) {
    warnings.push(
      extra > 0
        ? `Con ${fmtMm(settings.gap)} mm de separación, el fondo de más queda en ${fmtMm(extra)} mm para no pisar al sticker de al lado.`
        : 'Sin separación entre stickers no hay lugar para el fondo de más: subí la separación.',
    );
  }
  const layout = extra
    ? { ...baseLayout, cells: baseLayout.cells.map((c) => ({ ...c, x: c.trim.x - extra, y: c.trim.y - extra, w: c.trim.w + 2 * extra, h: c.trim.h + 2 * extra })) }
    : baseLayout;
  const bleed = outside ? extra : settings.bleed;

  if (!layout.fits) {
    return { ok: false, error: 'No entra en este pliego.', layout, sheets: [], units, sides: [], warnings, usedPages };
  }

  const reg = product.registration ?? DEFAULT_REGISTRATION;
  const shape: Shape = size.shape ?? 'rect';
  const sides = job ? job.sides : [{ name: 'Pliego', items: [] as PreparedItem[], marks: true, mirrorColumns: false }];

  const sheets: SheetPlan[] = [];
  const perSheet = layout.roll ? layout.cells.length : layout.perSheet;
  const firstItems = sides[0].items;
  const allSame = firstItems.length === 0 || sides.every((s) => s.items.every((it) => sameItem(it, s.items[0])));
  const sheetCount = layout.roll || allSame ? 1 : Math.ceil(units / perSheet);
  const copies = layout.roll ? 1 : allSame ? layout.sheets : 1;

  for (let n = 0; n < sheetCount; n++) {
    for (const side of sides) {
      const mirror = !!side.mirrorColumns;
      const cellRot: Rotation = layout.rotated ? (mirror ? 270 : 90) : 0;
      const cells = layout.cells.map((c) => (mirror ? mirrorCell(c, layout.sheetW) : c));
      const placements: Placement[] = [];
      const usedCells: Cell[] = [];
      // Con varias caras, la elección del usuario manda; si no eligió, la del producto (el frente).
      const sideHasMarks =
        sides.length > 1 && settings.marksSide ? settings.marksSide === 'ambas' || settings.marksSide === side.name : side.marks;
      const drawMarks = settings.marksOn && sideHasMarks;
      // El fondo de más del borde exterior va sólo en la cara sin marcas de corte.
      const outer = product.outerSafety && !drawMarks ? Math.max(0, settings.outerBleed ?? 0) : 0;
      const bounds = outer ? gridBounds(cells) : null;
      for (let i = 0; i < cells.length; i++) {
        // Si todo es el mismo diseño, se llena el pliego completo (los sobrantes salen de regalo).
        const item = allSame ? side.items[0] : side.items[n * perSheet + i];
        if (!allSame && !item) break;
        usedCells.push(cells[i]);
        if (item && pages[item.page]) {
          const pl = placeItem(item, pages[item.page], cells[i], cellRot, size, bleed, bleedFixFor(settings, side.name));
          placements.push(bounds ? extendOuter(pl, pages[item.page], cells[i], bounds, outer, size, bleed, layout.sheetW, layout.sheetH) : pl);
          for (const ov of item.overlays ?? []) {
            if (pages[ov.page]) placements.push(placeOverlay(ov.rect, pages[ov.page], cells[i], cellRot, size));
          }
        }
      }
      sheets.push({
        side: side.name,
        number: n + 1,
        w: layout.sheetW,
        h: layout.sheetH,
        placements,
        cells: usedCells,
        cropLines:
          drawMarks && product.marks === 'crop'
            ? product.markStyle !== 'lines'
              ? crossMarks(usedCells, layout.sheetW, layout.sheetH, undefined, settings.innerMarks !== false)
              : [...cropMarks({ ...layout, cells: usedCells }), ...(settings.innerMarks !== false ? innerCropMarks(usedCells) : [])]
            : [],
        markOpacity: product.markOpacity ?? 1,
        regMarks: drawMarks && product.marks === 'registration' ? registrationMarks(layout.sheetW, layout.sheetH, reg) : [],
        cuts:
          product.marks === 'registration'
            ? usedCells.map((c) => ({ rect: c.trim, shape, radius: shape === 'circle' ? 0 : size.radius ?? 0 }))
            : [],
        copies,
      });
    }
  }

  // Aviso si se pidieron marcas de corte y no hay lugar en el pliego para dibujarlas.
  if (settings.marksOn && product.marks === 'crop' && sheets.length && sheets.every((s) => s.cropLines.length === 0)) {
    warnings.push('No hay lugar para las marcas de corte: subí el margen.');
  }

  // Aviso si las marcas de registro pisan algún sticker.
  const regs = sheets[0]?.regMarks ?? [];
  const overlap = regs.some((m) =>
    layout.cells.some((c) => m.x < c.x + c.w && m.x + m.w > c.x && m.y < c.y + c.h && m.y + m.h > c.y),
  );
  if (overlap) warnings.push('Las marcas de registro pisan diseños: subí el margen.');

  return { ok: true, layout, sheets, units, sides: sides.map((s) => s.name), warnings, usedPages };
}
