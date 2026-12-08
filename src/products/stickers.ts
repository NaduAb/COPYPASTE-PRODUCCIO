// Stickers: un diseño que se repite en todo el pliego, con marcas de registro
// para el plotter de corte y contorno exportable (SVG).
import { DEFAULT_REGISTRATION } from '../lib/marks';
import { ProductConfig, repeat } from './types';

export const stickers: ProductConfig = {
  id: 'stickers',
  name: 'Stickers',
  description: 'Diseño repetido con marcas de registro y contorno para el plotter de corte.',
  sizes: [
    { label: 'Círculo 50', w: 50, h: 50, shape: 'circle' },
    { label: 'Círculo 70', w: 70, h: 70, shape: 'circle' },
    { label: 'Cuadrado 60', w: 60, h: 60, shape: 'round', radius: 6 },
    { label: 'Rect. 80 × 40', w: 80, h: 40, shape: 'rect' },
  ],
  // Además de la lista, se puede escribir cualquier medida (ej.: un círculo de 45 mm).
  customSize: true,
  // Un JPG con fondo blanco se puede dejar sin fondo antes de armar la plancha.
  bgRemoval: true,
  // Fondo de más alrededor de cada sticker, por si el corte se corre.
  cutSafety: [0, 1, 2],
  sheets: ['A4', 'A3'],
  defaultSheet: 'A4',
  bleed: 0,
  gap: 4,
  // 10 mm libres en cada borde de la hoja (ahí van las marcas del plotter).
  margin: 10,
  marks: 'registration',
  // Posición y tamaño de las marcas: ajustalos según tu plotter de corte.
  registration: { ...DEFAULT_REGISTRATION },
  defaultQty: 12,
  qtyLabel: 'Cantidad de stickers',
  multiFile: false,
  acceptImages: true,
  expectedPages: { min: 1, max: 1 },
  prepare({ qty }) {
    return { sides: [{ name: 'Stickers', items: repeat({ page: 0, fit: 'fill', rotate: 0 }, qty), marks: true }] };
  },
};
