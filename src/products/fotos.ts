// Fotos: cada página es una foto. "Rellenar" recorta; "Encajar" deja borde blanco.
// Se giran solas si la foto es apaisada y la medida es vertical (o al revés).
import { ProductConfig, PreparedItem, autoRotate, repeat } from './types';

/** Borde que la impresora no imprime (mm). */
export const PRINT_MARGIN = 5;
/** Separación entre fotos (mm). */
const GAP = 0;
/** Medida más grande para que entren 4 en un A4 (2 × 2) respetando el borde de la impresora. */
const MAX4 = {
  w: Math.floor((210 - 2 * PRINT_MARGIN - GAP) / 2),
  h: Math.floor((297 - 2 * PRINT_MARGIN - GAP) / 2),
};
const cm = (mm: number) => (mm / 10).toString().replace('.', ',');

export const fotos: ProductConfig = {
  id: 'fotos',
  name: 'Fotos',
  description: 'Una foto por página. Se giran solas según la orientación.',
  sizes: [
    { label: '10 × 15', w: 100, h: 150 },
    { label: '13 × 18', w: 130, h: 180 },
    { label: '15 × 21', w: 150, h: 210 },
    { label: '9 × 13', w: 90, h: 130 },
    // Al final de la lista, para no cambiar las plantillas guardadas.
    { label: `${cm(MAX4.w)} × ${cm(MAX4.h)} (4 por A4)`, w: MAX4.w, h: MAX4.h },
  ],
  sheets: ['A4', 'A3'],
  defaultSheet: 'A4',
  bleed: 0,
  gap: GAP,
  // La medida y el borde de la impresora ya están pensados: no se muestran Sangrado, Demasía, Separación ni Margen.
  fixedSettings: ['bleed', 'bleedFix', 'gap', 'margin'],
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
