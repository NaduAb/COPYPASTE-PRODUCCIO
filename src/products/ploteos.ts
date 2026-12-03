// Ploteos: una o varias páginas grandes en el rollo de 61 cm.
// Se muestran los metros lineales que se consumen.
import { ProductConfig, PreparedItem, autoRotate, repeat } from './types';

export const ploteos: ProductConfig = {
  id: 'ploteos',
  name: 'Ploteos',
  description: 'Gran formato en rollo de 61 cm (Epson T3170).',
  sizes: [
    { label: 'A2 · 420 × 594', w: 420, h: 594 },
    { label: '500 × 700', w: 500, h: 700 },
    { label: '600 × 900', w: 600, h: 900 },
    { label: 'A3 · 297 × 420', w: 297, h: 420 },
  ],
  sheets: ['ROLL610'],
  defaultSheet: 'ROLL610',
  bleed: 0,
  gap: 10,
  margin: 0,
  marks: 'none',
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
