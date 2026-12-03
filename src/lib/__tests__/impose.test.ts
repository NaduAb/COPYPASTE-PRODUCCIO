import { describe, expect, it } from 'vitest';
import { impose } from '../impose';
import { SHEETS } from '../sheets';

describe('impose', () => {
  it('tarjetas 90×50 con 2 mm de sangrado en A3 (margen 8): 20 rotadas, 5×4', () => {
    const r = impose({ sheet: SHEETS.A3, w: 90, h: 50, bleed: 2, gap: 0, margin: 8, qty: 100 });
    expect(r.fits).toBe(true);
    expect(r.rotated).toBe(true);
    expect([r.cols, r.rows]).toEqual([5, 4]);
    expect(r.perSheet).toBe(20);
    expect(r.sheets).toBe(5);
    expect(r.leftover).toBe(0);
    // Celda rotada: 54 × 94; grilla centrada.
    expect(r.cells[0].w).toBe(54);
    expect(r.cells[0].h).toBe(94);
    expect(r.cells[0].x).toBeCloseTo((297 - 270) / 2);
    expect(r.cells[0].y).toBeCloseTo((420 - 376) / 2);
    expect(r.cells[0].trim).toEqual({ x: r.cells[0].x + 2, y: r.cells[0].y + 2, w: 50, h: 90 });
  });

  it('tarjetas con margen 7,5: entran 21 sin rotar (3×7)', () => {
    const r = impose({ sheet: SHEETS.A3, w: 90, h: 50, bleed: 2, gap: 0, margin: 7.5, qty: 21 });
    expect(r.rotated).toBe(false);
    expect(r.perSheet).toBe(21);
  });

  it('stickers círculo 50 mm en A4: 12 (3×4)', () => {
    const r = impose({ sheet: SHEETS.A4, w: 50, h: 50, bleed: 2, gap: 4, margin: 16, qty: 30 });
    expect([r.cols, r.rows]).toEqual([3, 4]);
    expect(r.perSheet).toBe(12);
    expect(r.sheets).toBe(3);
    expect(r.leftover).toBe(6);
  });

  it('fotos 10×15 en A4: 2 por pliego, empate → normal', () => {
    const r = impose({ sheet: SHEETS.A4, w: 100, h: 150, bleed: 0, gap: 2, margin: 4, qty: 2 });
    expect(r.perSheet).toBe(2);
    expect(r.rotated).toBe(false);
    expect([r.cols, r.rows]).toEqual([2, 1]);
    expect(r.utilization).toBeCloseTo((2 * 100 * 150) / (210 * 297));
  });

  it('2 A2 en rollo de 610: borde largo a lo ancho, largo 860 mm', () => {
    const r = impose({ sheet: SHEETS.ROLL610, w: 420, h: 594, bleed: 0, gap: 10, margin: 5, qty: 2 });
    expect(r.roll).toBe(true);
    expect(r.rotated).toBe(true);
    expect(r.cols).toBe(1);
    expect(r.rows).toBe(2);
    expect(r.sheetH).toBeCloseTo(860);
    expect(r.meters).toBeCloseTo(0.86);
    expect(r.cells).toHaveLength(2);
    expect(r.cells[0].w).toBe(594);
    expect(r.cells[1].y).toBeCloseTo(5 + 420 + 10);
  });

  it('rollo: varias por fila y lugares libres', () => {
    // 5 A4: entran 2 por fila sin rotar → 3 filas, queda 1 lugar libre.
    const r = impose({ sheet: SHEETS.ROLL610, w: 210, h: 297, bleed: 0, gap: 10, margin: 5, qty: 5 });
    expect(r.rotated).toBe(false);
    expect([r.cols, r.rows]).toEqual([2, 3]);
    expect(r.leftover).toBe(1);
    expect(r.sheetH).toBeCloseTo(10 + 3 * 297 + 2 * 10);
  });

  it('rollo: A3 de a dos no entra por 4 mm con margen 5 → va rotado de a uno', () => {
    const r = impose({ sheet: SHEETS.ROLL610, w: 297, h: 420, bleed: 0, gap: 10, margin: 5, qty: 2 });
    expect(r.cols).toBe(1);
    expect(r.rotated).toBe(true);
    expect(r.sheetH).toBeCloseTo(10 + 2 * 297 + 10);
  });

  it('no entra: devuelve sugerencia', () => {
    const r = impose({ sheet: SHEETS.A4, w: 250, h: 300, bleed: 0, gap: 0, margin: 5, qty: 1 });
    expect(r.fits).toBe(false);
    expect(r.suggestion).toBe('Probá con A3.');
  });
});
