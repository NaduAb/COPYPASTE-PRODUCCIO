import { describe, expect, it } from 'vitest';
import { apply } from '../affine';
import { buildPlan, defaultSettings, fitMatrix, mapRect, customLabel, resolveSize } from '../plan';
import { cropMarks, innerCropMarks } from '../marks';
import { impose } from '../impose';
import { SHEETS } from '../sheets';
import { preflight } from '../preflight';
import type { PageInfo } from '../pageinfo';
import { tarjetas } from '../../products/tarjetas';
import { stickers } from '../../products/stickers';
import { fotos } from '../../products/fotos';
import { polaroids } from '../../products/polaroids';

const page = (index: number, w: number, h: number): PageInfo => ({
  index,
  w,
  h,
  boxPt: { left: 0, bottom: 0, right: w * 2.83465, top: h * 2.83465 },
});

/** Ajustes de tarjetas con sangrado 2 y margen 8 (los tests de geometría dependen de esto). */
const tarj = (extra = {}) => ({ ...defaultSettings(tarjetas), bleed: 2, margin: 8, ...extra });
const stick = () => ({ ...defaultSettings(stickers), bleed: 2, margin: 16 });

describe('defaults', () => {
  it('todos los productos arrancan con sangrado 0 y margen 0, salvo stickers (10 mm para el plotter)', () => {
    for (const p of [tarjetas, stickers, fotos]) expect(defaultSettings(p).bleed).toBe(0);
    for (const p of [tarjetas, fotos]) expect(defaultSettings(p).margin).toBe(0);
    expect(defaultSettings(stickers).margin).toBe(10);
  });
});

describe('fitMatrix', () => {
  it('sin giro: lleva el corte al destino', () => {
    const m = fitMatrix({ x: 2, y: 2, w: 90, h: 50 }, { x: 10, y: 20, w: 90, h: 50 }, 0, 'fill');
    expect(apply(m, 2, 2)).toEqual([10, 20]);
    expect(apply(m, 92, 52)).toEqual([100, 70]);
  });

  it('giro 90: lo de arriba del diseño queda a la izquierda', () => {
    const m = fitMatrix({ x: 0, y: 0, w: 90, h: 50 }, { x: 0, y: 0, w: 50, h: 90 }, 90, 'fill');
    // Esquina sup. izq. del diseño → esquina inf. izq. de la celda
    const [x, y] = apply(m, 0, 0);
    expect(x).toBeCloseTo(0);
    expect(y).toBeCloseTo(90);
    // Esquina sup. der. → sup. izq.
    const [x2, y2] = apply(m, 90, 0);
    expect(x2).toBeCloseTo(0);
    expect(y2).toBeCloseTo(0);
  });

  it('fit deja margen, fill recorta', () => {
    const fit = fitMatrix({ x: 0, y: 0, w: 100, h: 100 }, { x: 0, y: 0, w: 100, h: 150 }, 0, 'fit');
    expect(apply(fit, 0, 0)[1]).toBeCloseTo(25);
    const fill = fitMatrix({ x: 0, y: 0, w: 100, h: 100 }, { x: 0, y: 0, w: 100, h: 150 }, 0, 'fill');
    expect(apply(fill, 0, 0)[0]).toBeCloseTo(-25);
  });
});

describe('mapRect', () => {
  it('ventana de polaroid girada 90', () => {
    // Diseño 88×107, ventana arriba (6,6,76,76) → en la celda girada queda a la izquierda.
    expect(mapRect({ x: 6, y: 6, w: 76, h: 76 }, 88, 107, 90)).toEqual({ x: 6, y: 6, w: 76, h: 76 });
    expect(mapRect({ x: 6, y: 6, w: 76, h: 70 }, 88, 107, 90)).toEqual({ x: 6, y: 6, w: 70, h: 76 });
  });
});

describe('buildPlan', () => {
  it('tarjetas frente y dorso: 2 pliegos, dorso espejado y girado al revés', () => {
    const s = tarj({ qty: 100 });
    const plan = buildPlan(tarjetas, s, [page(0, 94, 54), page(1, 94, 54)]);
    expect(plan.ok).toBe(true);
    expect(plan.sheets.map((x) => x.side)).toEqual(['Frente', 'Dorso']);
    expect(plan.sheets[0].copies).toBe(5);
    expect(plan.sheets[0].placements).toHaveLength(20);
    // Primera celda del frente a la izquierda; la del dorso, espejada a la derecha.
    const f = plan.sheets[0].cells[0];
    const d = plan.sheets[1].cells[0];
    expect(d.x).toBeCloseTo(297 - f.x - f.w);
    // Dorso sin marcas
    expect(plan.sheets[0].cropLines.length).toBeGreaterThan(0);
    expect(plan.sheets[1].cropLines).toHaveLength(0);
    // Frente girado 90, dorso 270: el "arriba" del diseño va a lados opuestos.
    const top0 = apply(plan.sheets[0].placements[0].matrix, 47, 0);
    const top1 = apply(plan.sheets[1].placements[0].matrix, 47, 0);
    expect(top0[0]).toBeLessThan(f.x + f.w / 2);
    expect(top1[0]).toBeGreaterThan(d.x + d.w / 2);
  });

  it('frente y dorso en archivos separados: usa el lugar "Dorso"', () => {
    // Frente = PDF de 1 página (pág. 0); dorso = imagen (pág. 1)
    const plan = buildPlan(tarjetas, tarj(), [page(0, 94, 54), page(1, 94, 54)], [0, 1]);
    expect(plan.sides).toEqual(['Frente', 'Dorso']);
    expect(plan.sheets[1].placements[0].page).toBe(1);
    expect(plan.warnings).toHaveLength(0);
  });

  it('frente PDF de 2 páginas + dorso aparte: el dorso es el archivo del lugar "Dorso"', () => {
    const plan = buildPlan(tarjetas, tarj(), [page(0, 94, 54), page(1, 94, 54), page(2, 94, 54)], [0, 2]);
    expect(plan.sheets[1].placements[0].page).toBe(2);
    expect(plan.usedPages).toEqual([0, 2]);
  });

  it('doble faz sin dorso: avisa', () => {
    const plan = buildPlan(tarjetas, tarj(), [page(0, 94, 54)], [0, null]);
    expect(plan.sides).toEqual(['Frente']);
    expect(plan.warnings[0]).toMatch(/falta el dorso/);
  });

  it('tarjeta vertical en celda girada (A3): frente y dorso quedan derechos', () => {
    const plan = buildPlan(tarjetas, tarj(), [page(0, 54, 94), page(1, 54, 94)]);
    expect(plan.layout.rotated).toBe(true); // celdas verticales de 54 × 94
    for (const sheet of plan.sheets) {
      const c = sheet.cells[0];
      // Centro del borde superior del diseño → arriba y centrado en la celda.
      const [x, y] = apply(sheet.placements[0].matrix, 27, 2);
      expect(x).toBeCloseTo(c.x + c.w / 2);
      expect(y).toBeCloseTo(c.y + 2);
    }
  });

  it('tarjeta vertical en celda apaisada (A4): frente y dorso giran en sentidos opuestos', () => {
    const s = tarj({ sheet: 'A4' as const });
    const plan = buildPlan(tarjetas, s, [page(0, 54, 94), page(1, 54, 94)]);
    expect(plan.layout.rotated).toBe(false);
    const [fx] = apply(plan.sheets[0].placements[0].matrix, 27, 2);
    const [dx] = apply(plan.sheets[1].placements[0].matrix, 27, 2);
    const f = plan.sheets[0].cells[0];
    const d = plan.sheets[1].cells[0];
    // Frente: el arriba del diseño queda a la izquierda; dorso: a la derecha.
    expect(fx).toBeLessThan(f.x + f.w / 2);
    expect(dx).toBeGreaterThan(d.x + d.w / 2);
  });

  it('demasía solo en el dorso y marcas solo en el dorso', () => {
    // Frente y dorso al corte (90×50, sin sangrado en el archivo)
    const s = tarj({ bleedFixBySide: { Dorso: 'mirror' }, marksSide: 'Dorso' });
    const plan = buildPlan(tarjetas, s, [page(0, 90, 50), page(1, 90, 50)]);
    const [front, back] = plan.sheets;
    expect(front.placements[0].mirrors).toHaveLength(0);
    expect(back.placements[0].mirrors).toHaveLength(8);
    expect(front.cropLines).toHaveLength(0);
    expect(back.cropLines.length).toBeGreaterThan(0);
  });

  it('marcas en ambas caras', () => {
    const plan = buildPlan(tarjetas, tarj({ marksSide: 'ambas' }), [page(0, 94, 54), page(1, 94, 54)]);
    expect(plan.sheets.every((s) => s.cropLines.length > 0)).toBe(true);
  });

  it('sangrado en 0 con un PDF que trae demasía: recorta al corte, no achica la tarjeta', () => {
    const plan = buildPlan(tarjetas, defaultSettings(tarjetas), [page(0, 94, 54)]);
    const c = plan.sheets[0].cells[0];
    const m = plan.sheets[0].placements[0].matrix;
    // La esquina del corte del archivo (2,2) cae en la esquina de la celda, a escala 1:1.
    const [x0, y0] = apply(m, 2, 2);
    const [x1, y1] = apply(m, 92, 52);
    expect(Math.hypot(x1 - x0, y1 - y0)).toBeCloseTo(Math.hypot(90, 50));
    expect(Math.min(x0, x1)).toBeCloseTo(c.x);
    expect(Math.min(y0, y1)).toBeCloseTo(c.y);
  });

  it('margen 0 sin lugar para marcas: avisa', () => {
    // 85×55 en A4 con margen 0: la grilla toca los bordes del pliego.
    const s = { ...defaultSettings(tarjetas), sheet: 'A4' as const, sizeIndex: 1 };
    const plan = buildPlan(tarjetas, s, [page(0, 85, 55)]);
    if (plan.sheets[0].cropLines.length === 0) expect(plan.warnings.join(' ')).toMatch(/marcas de corte/);
  });

  it('solo frente: 1 pliego', () => {
    const s = tarj({ options: { caras: 'frente' } });
    const plan = buildPlan(tarjetas, s, [page(0, 94, 54), page(1, 94, 54)]);
    expect(plan.sheets).toHaveLength(1);
  });

  it('stickers: contornos y 3 marcas de registro sin pisar diseños', () => {
    const plan = buildPlan(stickers, stick(), [page(0, 54, 54)]);
    expect(plan.sheets[0].cuts).toHaveLength(12);
    expect(plan.sheets[0].regMarks).toHaveLength(3);
    expect(plan.warnings).toHaveLength(0);
  });

  it('fotos distintas: reparte en varios pliegos', () => {
    const pages = [page(0, 100, 150), page(1, 150, 100), page(2, 100, 150)];
    const plan = buildPlan(fotos, defaultSettings(fotos), pages);
    expect(plan.sheets).toHaveLength(2);
    expect(plan.sheets[1].placements).toHaveLength(1);
  });

  it('marcas de corte: una por línea, sin duplicar', () => {
    const plan = buildPlan(tarjetas, tarj(), [page(0, 94, 54)]);
    const lines = cropMarks(plan.layout);
    // 5 columnas → 10 líneas verticales (arriba y abajo) + 4 filas → 8 horizontales (izq. y der.)
    expect(lines).toHaveLength(10 * 2 + 8 * 2);
  });
});

describe('preflight', () => {
  it('detecta sangrado por medida y falta de sangrado', () => {
    const base = { product: tarjetas, size: tarjetas.sizes[0], bleed: 2, rotatedPages: [], images: [], color: { rgbImages: 0, cmykImages: 0, rgbVectors: false } };
    const ok = preflight({ ...base, pages: [page(0, 94, 54)] });
    expect(ok.status).toBe('ok');
    const sin = preflight({ ...base, pages: [page(0, 90, 50)] });
    expect(sin.status).toBe('warn');
    expect(sin.checks.find((c) => c.id === 'sangrado')?.action).toBe('bleed');
  });

  it('avisa resolución baja', () => {
    const r = preflight({
      product: fotos,
      size: fotos.sizes[0],
      bleed: 0,
      pages: [page(0, 100, 150)],
      rotatedPages: [],
      images: [[{ pxW: 600, pxH: 900, wPt: 283.46, hPt: 425.2 }]],
      color: { rgbImages: 1, cmykImages: 0, rgbVectors: false },
    });
    expect(r.checks.find((c) => c.id === 'resolucion')?.status).toBe('warn');
    expect(r.checks.find((c) => c.id === 'color')?.detail).toMatch(/RGB/);
  });
});

describe('marcas entre tarjetas', () => {
  const inside = (x: number, y: number, r: { x: number; y: number; w: number; h: number }) =>
    x > r.x + 1e-6 && x < r.x + r.w - 1e-6 && y > r.y + 1e-6 && y < r.y + r.h - 1e-6;

  for (const [bleed, gap] of [
    [0, 0],
    [2, 0],
    [0, 4],
    [2, 4],
  ]) {
    it(`sangrado ${bleed}, separación ${gap}: hay marcas y ninguna entra en una tarjeta`, () => {
      const l = impose({ sheet: SHEETS.A4, w: 90, h: 50, bleed, gap, margin: 5, qty: 1 });
      const lines = innerCropMarks(l.cells);
      expect(lines.length).toBeGreaterThan(0);
      for (const ln of lines) {
        // Puntos a lo largo del trazo
        for (let k = 0; k <= 10; k++) {
          const x = ln.x1 + ((ln.x2 - ln.x1) * k) / 10;
          const y = ln.y1 + ((ln.y2 - ln.y1) * k) / 10;
          for (const c of l.cells) expect(inside(x, y, c.trim)).toBe(false);
        }
      }
    });
  }

  it('sin sangrado ni separación: forman una cruz en cada vértice interno', () => {
    const l = impose({ sheet: SHEETS.A4, w: 90, h: 50, bleed: 0, gap: 0, margin: 5, qty: 1 });
    const lines = innerCropMarks(l.cells);
    // Un vértice interno: el punto de unión entre las 4 primeras tarjetas
    const v = { x: l.cells[0].trim.x + l.cells[0].trim.w, y: l.cells[0].trim.y + l.cells[0].trim.h };
    const at = lines.filter((ln) => Math.abs(ln.x1 - v.x) < 1e-6 && Math.abs(ln.y1 - v.y) < 1e-6);
    expect(at).toHaveLength(4); // arriba, abajo, izquierda, derecha
  });

  it('se pueden apagar', () => {
    const plan = buildPlan(tarjetas, tarj({ innerMarks: false }), [page(0, 94, 54)]);
    const conInternas = buildPlan(tarjetas, tarj(), [page(0, 94, 54)]);
    expect(conInternas.sheets[0].cropLines.length).toBeGreaterThan(plan.sheets[0].cropLines.length);
  });
});

describe('polaroids 70 × 100', () => {
  it('8 por A4, pegadas, con foto de 62 × 77 y el pie encima', () => {
    // 3 fotos (págs. 0-2) y el diseño del pie (pág. 3)
    const pages = [page(0, 100, 150), page(1, 150, 100), page(2, 100, 100), page(3, 60, 15)];
    const plan = buildPlan(polaroids, { ...defaultSettings(polaroids), qty: 3 }, pages, [0, 3], [
      { start: 0, end: 3 },
      { start: 3, end: 4 },
    ]);
    expect(plan.layout.perSheet).toBe(8);
    // A4 horizontal: 4 × 2 derechas, como la referencia
    expect([plan.layout.cols, plan.layout.rows, plan.layout.rotated]).toEqual([4, 2, false]);
    expect(plan.units).toBe(9); // 3 fotos × 3 copias
    expect(plan.sheets).toHaveLength(2);
    const s = plan.sheets[0];
    // Cada polaroid: foto + pie
    expect(s.placements).toHaveLength(16);
    const foto = s.placements[0];
    const pie = s.placements[1];
    expect(pie.page).toBe(3);
    // Ventana de la foto: 62 × 77 (en la celda puede estar girada)
    expect([foto.clip.w, foto.clip.h].sort((a, b) => a - b)).toEqual([62, 77]);
    // El pie no se superpone con la foto
    const overlapX = Math.min(foto.clip.x + foto.clip.w, pie.clip.x + pie.clip.w) - Math.max(foto.clip.x, pie.clip.x);
    const overlapY = Math.min(foto.clip.y + foto.clip.h, pie.clip.y + pie.clip.h) - Math.max(foto.clip.y, pie.clip.y);
    expect(Math.min(overlapX, overlapY)).toBeLessThanOrEqual(0);
    // Solo las fotos cuentan como páginas del trabajo (el pie no)
    expect(plan.usedPages).toEqual([0, 1, 2]);
  });

  it('sin pie: solo las fotos', () => {
    const plan = buildPlan(polaroids, defaultSettings(polaroids), [page(0, 100, 150)], [0, null], [{ start: 0, end: 1 }, null]);
    expect(plan.sheets[0].placements).toHaveLength(8);
  });
});

describe('polaroids con diseño de la biblioteca', () => {
  it('la foto va en el hueco del diseño y el marco encima', () => {
    // Págs.: 0 = foto, 1 = marco del diseño (PNG 70×100)
    const pages = [page(0, 100, 150), page(1, 70, 100)];
    const s = { ...defaultSettings(polaroids), options: { diseno: 'x', disenoVentana: '3.7,3.6,62.5,77.2' } };
    const plan = buildPlan(polaroids, s, pages, [0, null, 1], [{ start: 0, end: 1 }, null, { start: 1, end: 2 }]);
    const [foto, marco] = plan.sheets[0].placements;
    const cell = plan.sheets[0].cells[0];
    // Foto: en la ventana del diseño
    expect(foto.page).toBe(0);
    expect(foto.clip.x - cell.trim.x).toBeCloseTo(3.7);
    expect(foto.clip.w).toBeCloseTo(62.5);
    expect(foto.clip.h).toBeCloseTo(77.2);
    // Marco: después de la foto (encima) y ocupando toda la polaroid
    expect(marco.page).toBe(1);
    expect(marco.clip.w).toBeCloseTo(70);
    expect(marco.clip.h).toBeCloseTo(100);
  });

  it('diseño elegido pero sin el marco cargado: marco blanco', () => {
    const s = { ...defaultSettings(polaroids), options: { diseno: 'x', disenoVentana: '3.7,3.6,62.5,77.2' } };
    const plan = buildPlan(polaroids, s, [page(0, 100, 150)], [0, null, null], [{ start: 0, end: 1 }, null, null]);
    expect(plan.sheets[0].placements[0].clip.w).toBeCloseTo(62);
  });
});

describe('medida personalizada', () => {
  it('usa la medida escrita a mano cuando sizeIndex es -1', () => {
    const custom = { label: customLabel({ w: 45, h: 45, shape: 'circle' }), w: 45, h: 45, shape: 'circle' as const };
    expect(custom.label).toBe('Círculo Ø 45');
    expect(resolveSize(stickers, { sizeIndex: -1, customSize: custom })).toBe(custom);
    expect(resolveSize(stickers, { sizeIndex: 1 })).toBe(stickers.sizes[1]);
    expect(customLabel({ w: 60.5, h: 40, shape: 'round' })).toBe('60,5 × 40 redondeado');
  });
});
