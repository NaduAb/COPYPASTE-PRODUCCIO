// Todas las medidas internas van en milímetros.
// Solo se pasa a puntos PDF al momento de escribir el archivo.
export const PT_PER_MM = 72 / 25.4; // 2.83465

export const mmToPt = (mm: number) => mm * PT_PER_MM;
export const ptToMm = (pt: number) => pt / PT_PER_MM;

/** Rectángulo en mm, origen arriba a la izquierda, Y hacia abajo. */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Redondeo para mostrar en pantalla (evita 89.99999). */
export const round = (n: number, dec = 1) => Math.round(n * 10 ** dec) / 10 ** dec;
