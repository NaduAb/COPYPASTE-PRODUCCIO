// Polaroids: cada página o imagen es una foto. Se recorta para llenar la ventana
// (centrada) y queda un marco blanco con el pie más ancho que los costados.
// En el pie se puede poner un diseño (PNG/PDF) o un texto que arma la app.
// También se puede elegir un diseño de la biblioteca: un marco con hueco donde va la foto.
import type { Rect } from '../lib/units';
import { ProductConfig, PreparedItem, repeat } from './types';

/** Marco por medida (mm). La ventana de la foto es lo que queda adentro. */
export const POLAROID_FRAMES: Record<string, { side: number; top: number; bottom: number }> = {
  // 70 × 100: foto de 62 × 77
  '70 × 100': { side: 4, top: 5, bottom: 18 },
};

/** Aire entre el diseño del pie y el borde de la foto / del papel (mm). */
const FOOTER_PADDING = 1.5;

/** Lugares de archivo (en este orden). */
const SLOT_FOTOS = 0;
const SLOT_PIE = 1;
const SLOT_DISENO = 2;

/** Ventana guardada en las opciones como "x,y,w,h" (mm). */
export const parseWindow = (s?: string): Rect | null => {
  const n = (s ?? '').split(',').map(Number);
  return n.length === 4 && n.every((v) => Number.isFinite(v)) && n[2] > 0 && n[3] > 0 ? { x: n[0], y: n[1], w: n[2], h: n[3] } : null;
};
export const formatWindow = (r: Rect) => [r.x, r.y, r.w, r.h].map((v) => v.toFixed(2)).join(',');

/** Ventana de la foto: el hueco del diseño elegido o, si no hay, la del marco blanco. */
export function polaroidWindow(size: { label: string; w: number; h: number }, options: Record<string, string>, withDesign: boolean): Rect {
  const f = POLAROID_FRAMES[size.label] ?? { side: 4, top: 5, bottom: 18 };
  const designWindow = withDesign ? parseWindow(options.disenoVentana) : null;
  return designWindow ?? { x: f.side, y: f.top, w: size.w - 2 * f.side, h: size.h - f.top - f.bottom };
}

export const polaroids: ProductConfig = {
  id: 'polaroids',
  name: 'Polaroids',
  description: 'Fotos con marco blanco o con un diseño de la biblioteca. Podés subir varias fotos y agregar un texto en el pie.',
  sizes: [{ label: '70 × 100', w: 70, h: 100 }],
  sheets: ['A4', 'A3'],
  defaultSheet: 'A4',
  // Como la referencia: A4 apaisado, 4 × 2 polaroids derechas.
  defaultLandscape: true,
  bleed: 0,
  gap: 0,
  margin: 0,
  marks: 'crop',
  // Marcas (cruces) al 50 % para que no se noten si el corte se corre.
  markOpacity: 0.5,
  photoFraming: true,
  // Van pegadas y sin margen: no se muestran Demasía, Separación ni Margen.
  fixedSettings: ['bleedFix', 'gap', 'margin'],
  defaultQty: 1,
  qtyLabel: 'Copias de cada foto',
  multiFile: true,
  acceptImages: true,
  designs: true,
  fileSlots: [
    { label: 'Fotos', hint: 'JPG, PNG o PDF. Podés subir varias.', multiple: true },
    { label: 'Pie', hint: 'Opcional: PNG o PDF con el diseño del pie, o escribí un texto.', textMaker: true },
    { label: 'Diseño', hint: '', internal: true },
  ],
  expectedPages: { min: 1, max: 500 },
  prepare({ pages, size, qty, slotRanges, options, adjust }) {
    const design = slotRanges?.[SLOT_DISENO] ?? null;
    const designWindow = design ? parseWindow(options.disenoVentana) : null;
    // Con diseño, la foto va en el hueco del diseño; si no, en la ventana del marco blanco.
    const window = polaroidWindow(size, options, !!design);
    const below = window.y + window.h;
    const footerArea = {
      x: window.x + FOOTER_PADDING,
      y: below + FOOTER_PADDING,
      w: window.w - 2 * FOOTER_PADDING,
      h: Math.max(1, size.h - below - 2 * FOOTER_PADDING),
    };
    // Sin lugares (compatibilidad): todas las páginas son fotos.
    const photos = slotRanges?.[SLOT_FOTOS] ?? (slotRanges ? null : { start: 0, end: pages.length });
    const footer = slotRanges?.[SLOT_PIE] ?? null;
    const overlays: { page: number; rect: Rect }[] = [];
    // Primero el marco del diseño (encima de la foto) y después el texto del pie.
    if (design && designWindow) overlays.push({ page: design.start, rect: { x: 0, y: 0, w: size.w, h: size.h } });
    if (footer) overlays.push({ page: footer.start, rect: footerArea });
    const items: PreparedItem[] = [];
    if (photos) {
      for (let i = photos.start; i < photos.end; i++) {
        items.push(...repeat<PreparedItem>({ page: i, fit: 'fill', rotate: 0, window, adjust: adjust?.[i], overlays: overlays.length ? overlays : undefined }, qty));
      }
    }
    return { sides: [{ name: 'Polaroids', items, marks: true }] };
  },
};
