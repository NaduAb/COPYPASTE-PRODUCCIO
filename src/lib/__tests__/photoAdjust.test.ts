import { describe, expect, it } from 'vitest';
import { apply } from '../affine';
import { fitMatrix } from '../plan';
import { NO_ADJUST, adjustMatrix, clampAdjust, coverScale, covers } from '../photoAdjust';

const close = (a: number[], b: number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 6));

describe('encuadre de fotos', () => {
  const src = { x: 0, y: 0, w: 150, h: 100 };
  const target = { x: 10, y: 20, w: 62, h: 77 };

  it('sin ajuste es igual a rellenar la ventana', () => {
    close(adjustMatrix(src, target, 0, NO_ADJUST, { x: 0, y: 0 }), fitMatrix(src, target, 0, 'fill'));
    close(adjustMatrix(src, target, 90, NO_ADJUST, { x: 0, y: 0 }), fitMatrix(src, target, 90, 'fill'));
  });

  it('girada, la foto sigue cubriendo la ventana', () => {
    expect(covers(150, 100, 62, 77, { ...NO_ADJUST, rot: 17 })).toBe(true);
    // Con giro hace falta más zoom que sin giro.
    expect(coverScale(150, 100, 62, 77, 17)).toBeGreaterThan(coverScale(150, 100, 62, 77, 0));
  });

  it('limita el desplazamiento para no dejar huecos', () => {
    // Foto con la misma proporción que la ventana: con zoom 1 no se puede mover.
    const a = clampAdjust(62, 77, 62, 77, { rot: 0, zoom: 1, dx: 0.3, dy: 0 });
    expect(a.dx).toBeCloseTo(0, 3);
    // Con zoom 2 sobra media ventana para cada lado.
    const b = clampAdjust(62, 77, 62, 77, { rot: 0, zoom: 2, dx: 0.9, dy: -0.2 });
    expect(b.dx).toBeCloseTo(0.5, 3);
    // El otro eje no se toca: la foto se desliza por el borde.
    expect(b.dy).toBeCloseTo(-0.2, 6);
    expect(covers(62, 77, 62, 77, b)).toBe(true);
    // Lo que ya cubre no se toca.
    expect(clampAdjust(62, 77, 62, 77, { rot: 0, zoom: 2, dx: 0.2, dy: 0.1 })).toEqual({ rot: 0, zoom: 2, dx: 0.2, dy: 0.1 });
  });

  it('con un eje trabado, el otro se sigue moviendo (no vuelve al centro)', () => {
    // Foto apaisada con zoom 1: sobra a los costados, no arriba ni abajo.
    const a = clampAdjust(150, 100, 62, 77, { rot: 0, zoom: 1, dx: 0.2, dy: 0.2 });
    expect(a.dx).toBeCloseTo(0.2, 6);
    expect(a.dy).toBeCloseTo(0, 3);
    expect(covers(150, 100, 62, 77, a)).toBe(true);
    // Girada, partiendo de un encuadre bueno, sigue cubriendo.
    const b = clampAdjust(150, 100, 62, 77, { rot: 15, zoom: 1.4, dx: 0.6, dy: -0.4 }, { dx: 0.05, dy: 0 });
    expect(covers(150, 100, 62, 77, b)).toBe(true);
    expect(Math.abs(b.dx)).toBeGreaterThan(0.05);
  });

  it('el centro de la foto queda desplazado lo pedido', () => {
    const m = adjustMatrix(src, target, 0, { rot: 0, zoom: 1.5, dx: 0, dy: 0 }, { x: 5, y: -3 });
    const [x, y] = apply(m, 75, 50);
    expect(x).toBeCloseTo(10 + 31 + 5);
    expect(y).toBeCloseTo(20 + 38.5 - 3);
  });
});

describe('covers coincide con la matriz', () => {
  it('en 500 ajustes al azar, covers dice lo mismo que mirar las esquinas con la matriz', () => {
    const invert = ([a, b, c, d, e, f]: number[]): [number, number, number, number, number, number] => {
      const det = a * d - b * c;
      return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
    };
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const t = { x: 5, y: 7, w: 62, h: 77 };
    for (let i = 0; i < 500; i++) {
      const adj = { rot: (rnd() - 0.5) * 120, zoom: 1 + rnd(), dx: (rnd() - 0.5) * 0.6, dy: (rnd() - 0.5) * 0.6 };
      const inv = invert(adjustMatrix({ x: 0, y: 0, w: 120, h: 80 }, t, 0, adj, { x: adj.dx * t.w, y: adj.dy * t.h }));
      const inside = [[5, 7], [67, 7], [67, 84], [5, 84]].every(([x, y]) => {
        const [u, v] = apply(inv, x, y);
        return u >= -1e-6 && u <= 120 + 1e-6 && v >= -1e-6 && v <= 80 + 1e-6;
      });
      expect(covers(120, 80, 62, 77, adj)).toBe(inside);
    }
  });
});
