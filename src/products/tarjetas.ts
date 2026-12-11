// Tarjetas personales: PDF de 1 o 2 páginas (frente y dorso).
// El dorso sale en un segundo pliego con las columnas espejadas,
// para imprimir doble faz volteando por el borde largo.
import { ProductConfig, PreparedSide, Rotation, autoRotate, repeat } from './types';

/** El dorso gira al revés que el frente para que coincida al voltear por el borde largo. */
const opposite = (r: Rotation): Rotation => ((360 - r) % 360) as Rotation;

export const tarjetas: ProductConfig = {
  id: 'tarjetas',
  name: 'Tarjetas personales',
  description: 'Frente y dorso, con sangrado y marcas de corte.',
  sizes: [
    { label: '90 × 50', w: 90, h: 50 },
    { label: '85 × 55', w: 85, h: 55 },
  ],
  // Además de la lista, se puede escribir el ancho y el alto (rectángulo).
  customSize: true,
  customShapes: ['rect'],
  sheets: ['A3', 'A4'],
  // Al entrar: A4 horizontal con 90 × 50 (la primera medida).
  defaultSheet: 'A4',
  defaultLandscape: true,
  bleed: 0,
  gap: 0,
  margin: 0,
  marks: 'crop',
  // Cruces al 50 % para que no se noten si el corte se corre.
  markOpacity: 0.5,
  // 1 o 2 mm de fondo hacia afuera de la grilla, por si el dorso no cae justo sobre el frente.
  outerSafety: [0, 1, 2],
  // Sin Sangrado, Demasía, Separación ni Margen: tarjetas pegadas, al corte y centradas
  // (el fondo de más del borde exterior reemplaza a la demasía).
  fixedSettings: ['bleed', 'bleedFix', 'gap', 'margin'],
  defaultQty: 100,
  qtyLabel: 'Cantidad de tarjetas',
  multiFile: true,
  acceptImages: true,
  fileSlots: [
    { label: 'Frente', hint: 'PDF o imagen. Un PDF de 2 páginas carga frente y dorso juntos.' },
    { label: 'Dorso', hint: 'PDF o imagen.', hideWhen: { option: 'caras', value: 'frente' } },
  ],
  expectedPages: { min: 1, max: 3 },
  options: [
    {
      id: 'caras',
      label: 'Caras',
      choices: [
        { value: 'doble', label: 'Frente y dorso' },
        { value: 'frente', label: 'Solo frente' },
      ],
      default: 'doble',
    },
  ],
  prepare({ pages, size, qty, options, slotPages }) {
    const front = slotPages?.[0] ?? 0;
    // Dorso: el archivo del lugar "Dorso"; si no hay, la 2.ª página del PDF del frente.
    const back = slotPages?.[1] ?? (pages.length >= 2 && front + 1 < pages.length ? front + 1 : null);
    const fp = pages[front];
    // Diseño vertical en una medida apaisada (o al revés): se gira para que entre.
    const frontRot = fp ? autoRotate(fp.w, fp.h, size.w, size.h) : 0;
    const sides: PreparedSide[] = [
      { name: 'Frente', items: repeat({ page: front, fit: 'fill', rotate: frontRot }, qty), marks: true },
    ];
    const warnings: string[] = [];
    if (options.caras !== 'frente') {
      if (back !== null && pages[back]) {
        const bp = pages[back];
        sides.push({
          name: 'Dorso',
          items: repeat({ page: back, fit: 'fill', rotate: opposite(autoRotate(bp.w, bp.h, size.w, size.h)) }, qty),
          mirrorColumns: true,
          marks: false,
        });
      } else if (pages.length) {
        warnings.push('Doble faz: falta el dorso. Subilo en "Dorso" o usá un PDF de 2 páginas.');
      }
    }
    return { sides, warnings };
  },
};
