import { describe, expect, it } from 'vitest';
import { backgroundColors, eraseBackgroundPixels } from '../image/background';

/** Imagen de prueba: fondo dado por `bg(x, y)` y un círculo rojo con el centro blanco y gris (no se debe borrar). */
function image(W: number, H: number, bg: (x: number, y: number) => number[]) {
  const d = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const r = Math.hypot(x - W / 2, y - H / 2);
      const c = r < 8 ? (x < W / 2 ? [255, 255, 255] : [204, 204, 204]) : r < 20 ? [220, 30, 40] : bg(x, y);
      d.set([...c, 255], (y * W + x) * 4);
    }
  return d;
}
const alpha = (d: Uint8ClampedArray, W: number, x: number, y: number) => d[(y * W + x) * 4 + 3];

describe('borrador de fondo', () => {
  const W = 80, H = 60;
  // Cuadriculado de 8 px, con la línea entre cuadraditos en gris intermedio (como deja el JPG).
  const checker = (x: number, y: number) => {
    if (x % 8 === 0 || y % 8 === 0) return [230, 230, 230];
    return (Math.floor(x / 8) + Math.floor(y / 8)) % 2 ? [204, 204, 204] : [255, 255, 255];
  };

  it('reconoce el cuadriculado gris y blanco como fondo de dos colores', () => {
    const cols = backgroundColors(image(W, H, checker), W, H);
    expect(cols.length).toBe(2);
    const lum = cols.map((c) => c[0]).sort((a, b) => a - b);
    expect(lum[0]).toBeLessThan(215);
    expect(lum[1]).toBeGreaterThan(245);
  });

  it('borra todo el cuadriculado y no toca el dibujo ni su blanco y gris de adentro', () => {
    const d = image(W, H, checker);
    const removed = eraseBackgroundPixels(d, W, H, 25);
    for (const [x, y] of [[0, 0], [5, 5], [8, 8], [12, 3], [79, 59], [40, 2], [3, 40]]) expect(alpha(d, W, x, y)).toBe(0);
    expect(alpha(d, W, 40, 30)).toBe(255); // centro blanco
    expect(alpha(d, W, 45, 30)).toBe(255); // centro gris
    expect(alpha(d, W, 40, 16)).toBe(255); // rojo
    expect(removed).toBeGreaterThan(W * H * 0.6);
  });

  it('el fondo liso sigue funcionando igual', () => {
    const d = image(W, H, () => [250, 250, 250]);
    expect(backgroundColors(d, W, H).length).toBe(1);
    eraseBackgroundPixels(d, W, H, 25);
    expect(alpha(d, W, 0, 0)).toBe(0);
    expect(alpha(d, W, 40, 30)).toBe(255);
  });

  it('un dibujo de color que toca el borde no se confunde con un cuadriculado', () => {
    // Fondo blanco con una franja azul a la izquierda (20 % del borde).
    const d = image(W, H, (x) => (x < 12 ? [30, 60, 200] : [255, 255, 255]));
    expect(backgroundColors(d, W, H).length).toBe(1);
    eraseBackgroundPixels(d, W, H, 25);
    expect(alpha(d, W, 79, 0)).toBe(0);
    expect(alpha(d, W, 2, 30)).toBe(255);
  });
});
