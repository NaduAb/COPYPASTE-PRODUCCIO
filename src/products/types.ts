import type { PhotoAdjust } from '../lib/photoAdjust';
// Interfaz común a todos los productos. Cada producto vive en su propio archivo.
import type { SheetId } from '../lib/sheets';
import type { RegistrationConfig } from '../lib/marks';
import type { PageInfo } from '../lib/pageinfo';
import type { Rect } from '../lib/units';

export type Shape = 'rect' | 'round' | 'circle';
export type MarksKind = 'crop' | 'registration' | 'none';
export type Rotation = 0 | 90 | 180 | 270;

export interface SizeOption {
  label: string;
  /** Medida final, sin sangrado (mm). */
  w: number;
  h: number;
  shape?: Shape; // por defecto 'rect'
  /** Radio de las esquinas para 'round' (mm). */
  radius?: number;
}

/** Control extra propio de un producto (ej.: "solo frente", "rellenar/encajar"). */
export interface ProductOption {
  id: string;
  label: string;
  choices: { value: string; label: string }[];
  default: string;
}

/** Un diseño listo para ubicar en una celda. */
export interface PreparedItem {
  /** Página del PDF (desde 0). */
  page: number;
  /** fill = rellena y recorta; fit = encaja entero y deja borde blanco. */
  fit: 'fill' | 'fit';
  /** Giro extra del diseño dentro de su celda (ej.: foto apaisada en celda vertical). */
  rotate: Rotation;
  /**
   * Ventana donde va la imagen, relativa a la medida final (mm, Y hacia abajo).
   * Si no está, el diseño ocupa todo el corte + sangrado.
   */
  window?: Rect;
  /**
   * Gráficos que van encima del diseño, en un lugar fijo (ej.: el pie de la polaroid).
   * rect es relativo a la medida final (mm, Y hacia abajo). Se encajan sin deformar.
   */
  overlays?: { page: number; rect: Rect }[];
  /** Encuadre manual de la foto dentro de su ventana. */
  adjust?: PhotoAdjust;
}

export interface PreparedSide {
  name: string;
  /** Lista expandida: un elemento por unidad a imprimir. */
  items: PreparedItem[];
  /** Dorso para doble faz por el borde largo: columnas espejadas. */
  mirrorColumns?: boolean;
  /** Dibujar marcas en esta cara (en el dorso, no). */
  marks: boolean;
}

export interface PreparedJob {
  sides: PreparedSide[];
  /** Avisos para mostrar arriba de la vista previa (ej.: "falta el dorso"). */
  warnings?: string[];
}

export interface PrepareContext {
  pages: PageInfo[];
  size: SizeOption;
  qty: number;
  options: Record<string, string>;
  /**
   * Si el producto usa lugares de archivo (fileSlots): primera página de cada lugar,
   * o null si ese lugar está vacío.
   */
  slotPages?: (number | null)[];
  /** Páginas de cada lugar: desde start hasta end (sin incluir), o null si está vacío. */
  slotRanges?: ({ start: number; end: number } | null)[];
  /** Encuadre manual de cada foto, por página. */
  adjust?: Record<number, PhotoAdjust>;
}

/** Lugar para subir un archivo con un rol fijo (ej.: Frente / Dorso). */
export interface FileSlot {
  label: string;
  hint: string;
  /** Ocultar este lugar cuando una opción tiene cierto valor (ej.: dorso con "Solo frente"). */
  hideWhen?: { option: string; value: string };
  /** Acepta varios archivos (ej.: muchas fotos). */
  multiple?: boolean;
  /** Ofrece escribir un texto que la app convierte en imagen (ej.: el pie de la polaroid). */
  textMaker?: boolean;
  /** Lugar interno: no se muestra; lo llena la app (ej.: el marco del diseño elegido). */
  internal?: boolean;
}

export interface ProductConfig {
  id: string;
  name: string;
  /** Texto corto para la cabecera de la página. */
  description: string;
  sizes: SizeOption[];
  sheets: SheetId[];
  defaultSheet: SheetId;
  /** Pliego horizontal por defecto (ej.: polaroids derechas en A4 apaisado). */
  defaultLandscape?: boolean;
  bleed: number; // mm
  gap: number; // mm
  margin: number; // mm
  marks: MarksKind;
  registration?: RegistrationConfig;
  defaultQty: number;
  /** Qué representa la cantidad en este producto. */
  qtyLabel: string;
  /** Acepta varios archivos / imágenes sueltas (se juntan en un solo PDF). */
  multiFile: boolean;
  acceptImages: boolean;
  /** Usa diseños de la biblioteca (marcos con hueco para la foto). */
  designs?: boolean;
  /** Permite escribir una medida a mano (ej.: un círculo del diámetro que se quiera). */
  customSize?: boolean;
  /** Formas que se ofrecen en la medida personalizada. Si no está, todas. */
  customShapes?: Shape[];
  /** Ofrece quitar el fondo liso de la imagen subida. */
  bgRemoval?: boolean;
  /** Forma de las marcas de corte: cruces en cada esquina (por defecto) o trazos por fuera de la grilla. */
  markStyle?: 'lines' | 'cross';
  /** Opacidad de las marcas de corte (0–1). Por defecto 1. */
  markOpacity?: number;
  /** Cada foto se puede encuadrar a mano (zoom, mover, girar). */
  photoFraming?: boolean;
  /**
   * Fondo de más alrededor del corte (mm), como botones (ej.: [0, 1, 2]): se arma espejando el borde
   * de la imagen, por si el corte no es exacto. Reemplaza a Sangrado y Demasía en el panel.
   */
  cutSafety?: number[];
  /**
   * Fondo de más sólo en el borde exterior de la grilla (mm), como botones (ej.: [0, 1, 2]).
   * Para el desfase del doble faz: las piezas siguen pegadas y la cantidad no cambia.
   */
  outerSafety?: number[];
  /** Opciones que no se muestran: se usan siempre los valores del producto (demasía: no agregar). */
  fixedSettings?: ('bleed' | 'bleedFix' | 'gap' | 'margin')[];
  /** Lugares separados para subir archivos (ej.: Frente y Dorso). Si no está, hay una sola zona. */
  fileSlots?: FileSlot[];
  /** Páginas esperadas, para el control previo. */
  expectedPages: { min: number; max: number };
  options?: ProductOption[];
  /** Hook por producto: transforma las páginas en la lista de unidades a imponer. */
  prepare(ctx: PrepareContext): PreparedJob;
}

/** Ayuda: repite un elemento n veces. */
export const repeat = <T>(item: T, n: number): T[] => Array.from({ length: Math.max(0, n) }, () => item);

/** Giro automático: 90° si la orientación del diseño no coincide con la de la medida. */
export function autoRotate(pw: number, ph: number, w: number, h: number): Rotation {
  const pageLand = pw > ph + 0.5;
  const pagePort = ph > pw + 0.5;
  const sizeLand = w > h + 0.5;
  const sizePort = h > w + 0.5;
  return (pageLand && sizePort) || (pagePort && sizeLand) ? 90 : 0;
}
