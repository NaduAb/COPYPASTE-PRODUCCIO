// Matrices afines con la misma convención que PDF y SVG:
// X = a·x + c·y + e ;  Y = b·x + d·y + f
export type Matrix = [number, number, number, number, number, number];

export const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

/** Devuelve m1 ∘ m2 (primero se aplica m2, después m1). */
export function compose(m1: Matrix, m2: Matrix): Matrix {
  const [a1, b1, c1, d1, e1, f1] = m1;
  const [a2, b2, c2, d2, e2, f2] = m2;
  return [
    a1 * a2 + c1 * b2,
    b1 * a2 + d1 * b2,
    a1 * c2 + c1 * d2,
    b1 * c2 + d1 * d2,
    a1 * e2 + c1 * f2 + e1,
    b1 * e2 + d1 * f2 + f1,
  ];
}

export const translate = (tx: number, ty: number): Matrix => [1, 0, 0, 1, tx, ty];
export const scale = (sx: number, sy: number): Matrix => [sx, 0, 0, sy, 0, 0];

/**
 * Rotación antihoraria *visual* en coordenadas con Y hacia abajo (pantalla / mm del pliego).
 * 90 = lo que estaba arriba queda a la izquierda.
 */
export function rotateVisual(deg: 0 | 90 | 180 | 270): Matrix {
  switch (deg) {
    case 0:
      return IDENTITY;
    case 90:
      return [0, -1, 1, 0, 0, 0]; // X = y ; Y = -x
    case 180:
      return [-1, 0, 0, -1, 0, 0];
    case 270:
      return [0, 1, -1, 0, 0, 0]; // X = -y ; Y = x
  }
}

export function apply(m: Matrix, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}
