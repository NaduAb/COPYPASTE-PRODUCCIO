import { describe, expect, it } from 'vitest';
import { NestShape, Placement, dilate, nest, nestBest, rotateMask } from '../stickers/nest';

const rect = (id: string, w: number, h: number, qty: number): NestShape => ({ id, w, h, qty, mask: new Uint8Array(w * h).fill(1) });

/** "L": columna izquierda completa y fila de abajo completa. */
function ell(id: string, n: number, t: number, qty: number): NestShape {
  const mask = new Uint8Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (x < t || y >= n - t) mask[y * n + x] = 1;
  return { id, w: n, h: n, qty, mask };
}

/** Celdas ocupadas por cada pieza ubicada, para controlar choques y márgenes. */
function cells(shapes: NestShape[], p: Placement) {
  const s = shapes.find((x) => x.id === p.id)!;
  const r = rotateMask(s.mask, s.w, s.h, p.rot);
  const out: [number, number][] = [];
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) if (r.mask[y * r.w + x]) out.push([p.x + x, p.y + y]);
  return out;
}

const opts = { sheetW: 100, sheetH: 100, margin: 5, gap: 2, rotations: [0, 90, 180, 270] };

describe('nest', () => {
  it('gira la máscara en sentido horario', () => {
    // 2×1: [1,0] → girado 90° queda 1×2 con la celda arriba.
    const r = rotateMask(new Uint8Array([1, 0]), 2, 1, 90);
    expect([r.w, r.h, ...r.mask]).toEqual([1, 2, 1, 0]);
    const r2 = rotateMask(new Uint8Array([1, 0]), 2, 1, 270);
    expect([r2.w, r2.h, ...r2.mask]).toEqual([1, 2, 0, 1]);
  });

  it('dilata con un disco', () => {
    const d = dilate(new Uint8Array([1]), 1, 1, 2);
    expect(d.w).toBe(5);
    expect(d.mask[2 * 5 + 2]).toBe(1); // centro
    expect(d.mask[0]).toBe(0); // esquina fuera del disco
  });

  it('respeta márgenes y separación, sin choques', () => {
    const shapes = [rect('a', 20, 10, 12), rect('b', 7, 7, 20), ell('c', 15, 5, 6)];
    const r = nest(shapes, opts);
    expect(r.tooBig).toEqual([]);
    expect(r.placements.length).toBe(38);
    for (let s = 0; s < r.sheets; s++) {
      const grid = new Map<string, number>();
      const list = r.placements.filter((p) => p.sheet === s);
      list.forEach((p, k) => {
        for (const [x, y] of cells(shapes, p)) {
          expect(x).toBeGreaterThanOrEqual(5);
          expect(y).toBeGreaterThanOrEqual(5);
          expect(x).toBeLessThan(95);
          expect(y).toBeLessThan(95);
          // Ninguna otra pieza a menos de `gap` celdas.
          for (let dy = -2; dy <= 2; dy++)
            for (let dx = -2; dx <= 2; dx++) {
              if (dx * dx + dy * dy > 4 + 2) continue;
              const other = grid.get(`${x + dx},${y + dy}`);
              if (other !== undefined) expect(other).toBe(k);
            }
          grid.set(`${x},${y}`, k);
        }
      });
    }
  });

  it('gira las piezas para aprovechar el ancho', () => {
    // Área útil 90 × 50: una pieza parada de 40 × 85 solo entra acostada.
    const r = nest([rect('a', 40, 85, 1)], { ...opts, sheetH: 60, gap: 0 });
    expect(r.sheets).toBe(1);
    expect(r.placements.every((p) => p.rot === 90 || p.rot === 270)).toBe(true);
  });

  it('pasa a otra hoja cuando no entra', () => {
    const r = nest([rect('a', 40, 40, 5)], { ...opts, gap: 0, rotations: [0] });
    expect(r.sheets).toBe(2);
    expect(r.placements.filter((p) => p.sheet === 0).length).toBe(4);
  });

  it('avisa las piezas más grandes que el área útil', () => {
    const r = nest([rect('grande', 95, 95, 1), rect('chica', 10, 10, 1)], opts);
    expect(r.tooBig).toEqual(['grande']);
    expect(r.placements.map((p) => p.id)).toEqual(['chica']);
  });

  it('el mejor de varios órdenes nunca usa más hojas que el orden por área', () => {
    const shapes = [rect('a', 30, 12, 9), ell('c', 22, 7, 7), rect('b', 9, 9, 25)];
    const best = nestBest(shapes, opts);
    expect(best.placements.length).toBe(41);
    expect(best.sheets).toBeLessThanOrEqual(nest(shapes, opts, 'area').sheets);
  });

  it('encastra formas: entran más "L" que si fueran rectángulos', () => {
    const L = ell('L', 20, 6, 40);
    const conForma = nest([L], { ...opts, gap: 1 });
    const comoRect = nest([rect('R', 20, 20, 40)], { ...opts, gap: 1 });
    const porHoja = (r: ReturnType<typeof nest>) => r.placements.filter((p) => p.sheet === 0).length;
    expect(porHoja(conForma)).toBeGreaterThan(porHoja(comoRect));
  });
});
