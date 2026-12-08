// Ploteos: una o varias páginas grandes en el rollo de 61 cm.
// Se muestran los metros lineales que se consumen. Medida máxima: A1 (594 mm entra en el ancho del rollo).
import { ProductConfig, PreparedItem, autoRotate, repeat } from './types';

export const ploteos: ProductConfig = {
  id: 'ploteos',
  name: 'Ploteos',
  description: 'Gran formato en rollo de 61 cm (Epson T3170).',
  // Las plantillas guardan la posición de la medida en esta lista: agregar al final, no reordenar.
  sizes: [
    { label: 'A2 · 420 × 594', w: 420, h: 594 },
    { label: '500 × 700', w: 500, h: 700 },
    { label: 'A1 · 594 × 841', w: 594, h: 841 },
    { label: 'A3 · 297 × 420', w: 297, h: 420 },
  ],
  sheets: ['ROLL610'],
  defaultSheet: 'ROLL610',
  bleed: 0,
  gap: 10,
  margin: 0,
  marks: 'none',
  // No se ofrece agregar demasía: el archivo se imprime como viene.
  fixedSettings: ['bleedFix'],
  defaultQty: 1,
  qtyLabel: 'Copias de cada página',
  multiFile: true,
  acceptImages: true,
  expectedPages: { min: 1, max: 50 },
  prepare({ pages, size, qty }) {
    const items: PreparedItem[] = pages.flatMap((p) =>
      repeat<PreparedItem>({ page: p.index, fit: 'fit', rotate: autoRotate(p.w, p.h, size.w, size.h) }, qty),
    );
    return { sides: [{ name: 'Ploteo', items, marks: false }] };
  },
};
