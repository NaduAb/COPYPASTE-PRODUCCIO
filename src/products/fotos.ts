// Fotos: cada página es una foto. "Rellenar" recorta; "Encajar" deja borde blanco.
// Se giran solas si la foto es apaisada y la medida es vertical (o al revés).
import { ProductConfig, PreparedItem, autoRotate, repeat } from './types';

export const fotos: ProductConfig = {
  id: 'fotos',
  name: 'Fotos',
  description: 'Una foto por página. Se giran solas según la orientación.',
  sizes: [
    { label: '10 × 15', w: 100, h: 150 },
    { label: '13 × 18', w: 130, h: 180 },
    { label: '15 × 21', w: 150, h: 210 },
    { label: '9 × 13', w: 90, h: 130 },
  ],
  sheets: ['A4', 'A3'],
  defaultSheet: 'A4',
  bleed: 0,
  gap: 2,
  margin: 0,
  marks: 'crop',
  defaultQty: 1,
  qtyLabel: 'Copias de cada foto',
  multiFile: true,
  acceptImages: true,
  expectedPages: { min: 1, max: 200 },
  options: [
    {
      id: 'modo',
      label: 'Ajuste de la foto',
      choices: [
        { value: 'fill', label: 'Rellenar' },
        { value: 'fit', label: 'Encajar' },
      ],
      default: 'fill',
    },
  ],
  prepare({ pages, size, qty, options }) {
    const fit = options.modo === 'fit' ? 'fit' : 'fill';
    const items: PreparedItem[] = pages.flatMap((p) =>
      repeat<PreparedItem>({ page: p.index, fit, rotate: autoRotate(p.w, p.h, size.w, size.h) }, qty),
    );
    return { sides: [{ name: 'Fotos', items, marks: true }] };
  },
};
