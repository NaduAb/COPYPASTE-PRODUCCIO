import { describe, expect, it } from 'vitest';
import { apply } from '../affine';
import { buildPlan, defaultSettings, fitMatrix, mapRect, customLabel, resolveSize, withFixedSettings } from '../plan';
import { cropMarks, crossMarks, innerCropMarks } from '../marks';
import { impose } from '../impose';
import { SHEETS } from '../sheets';
import { preflight } from '../preflight';
import type { PageInfo } from '../pageinfo';
import { tarjetas } from '../../products/tarjetas';
import { stickers } from '../../products/stickers';
import { fotos, PRINT_MARGIN } from '../../products/fotos';
import { polaroids } from '../../products/polaroids';

const page = (index: number, w: number, h: number): PageInfo => ({
  index,
  w,
  h,
  boxPt: { left: 0, bottom: 0, right: w * 2.83465, top: h * 2.83465 },
});

/** Ajustes de tarjetas con sangrado 2 y margen 8 (los tests de geometría dependen de esto). */
// Tarjetas con sangrado y margen editables, para probar cómo se arma el pliego
// (en la app, Tarjetas tiene esas opciones fijas).
const tarjLibre = { ...tarjetas, fixedSettings: undefined };
const tarj = (extra = {}) => ({ ...defaultSettings(tarjetas), sheet: 'A3' as const, landscape: false, bleed: 2, margin: 8, ...extra });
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
    const plan = buildPlan(tarjLibre, s, [page(0, 94, 54), page(1, 94, 54)]);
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
    const plan = buildPlan(tarjLibre, tarj(), [page(0, 54, 94), page(1, 54, 94)]);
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
    const plan = buildPlan(tarjLibre, s, [page(0, 54, 94), page(1, 54, 94)]);
    expect(plan.layout.rotated).toBe(false);
    const [fx] = apply(plan.sheets[0].placements[0].matrix, 27, 2);
    const [dx] = apply(plan.sheets[1].placements[0].matrix, 27, 2);
    const f = plan.sheets[0].cells[0];
    const d = plan.sheets[1].cells[0];
    // Frente: el arriba del diseño queda a la izquierda; dorso: a la derecha.
    expect(fx).toBeLessThan(f.x + f.w / 2);
    expect(dx).toBeGreaterThan(d.x + d.w / 2);
  });

  it('tarjetas no agrega demasía aunque una plantilla vieja la pida; marcas solo en el dorso', () => {
    // Frente y dorso al corte (90×50, sin sangrado en el archivo)
    const s = tarj({ bleedFixBySide: { Dorso: 'mirror' }, marksSide: 'Dorso' });
    const plan = buildPlan(tarjetas, s, [page(0, 90, 50), page(1, 90, 50)]);
    const [front, back] = plan.sheets;
    expect(front.placements[0].mirrors).toHaveLength(0);
    expect(back.placements[0].mirrors).toHaveLength(0);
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
    const plan = buildPlan(tarjLibre, tarj(), [page(0, 94, 54)]);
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

describe('fotos: medida máxima para 4 por A4', () => {
  it('entran 4 en un A4 y queda libre el borde de la impresora', () => {
    const idx = fotos.sizes.findIndex((s) => s.label.includes('4 por A4'));
    expect(idx).toBe(fotos.sizes.length - 1);
    const size = fotos.sizes[idx];
    const l = impose({ sheet: SHEETS.A4, w: size.w, h: size.h, bleed: 0, gap: fotos.gap, margin: fotos.margin, qty: 4 });
    expect(l.perSheet).toBe(4);
    for (const c of l.cells) {
      expect(c.trim.x).toBeGreaterThanOrEqual(PRINT_MARGIN - 1e-6);
      expect(c.trim.y).toBeGreaterThanOrEqual(PRINT_MARGIN - 1e-6);
      expect(c.trim.x + c.trim.w).toBeLessThanOrEqual(210 - PRINT_MARGIN + 1e-6);
      expect(c.trim.y + c.trim.h).toBeLessThanOrEqual(297 - PRINT_MARGIN + 1e-6);
    }
    // 1 mm más, con el borde de la impresora, ya no entra de a 4.
    expect(impose({ sheet: SHEETS.A4, w: size.w + 1, h: size.h + 1, bleed: 0, gap: fotos.gap, margin: PRINT_MARGIN, qty: 4 }).perSheet).toBeLessThan(4);
  });
});

describe('opciones fijas', () => {
  it('fotos: sangrado, demasía, separación y margen quedan con los valores del producto aunque la plantilla traiga otros', () => {
    const vieja = { ...defaultSettings(fotos), bleed: 3, bleedFix: 'mirror' as const, margin: 12, gap: 4 };
    const s = withFixedSettings(fotos, vieja);
    expect(s.bleed).toBe(0);
    expect(s.bleedFix).toBe('none');
    expect(s.margin).toBe(fotos.margin);
    expect(s.gap).toBe(fotos.gap);
  });
});

describe('marcas en cruz', () => {
  it('tarjetas y fotos usan cruces: una por esquina, sin repetir las compartidas', () => {
    for (const product of [tarjetas, fotos]) {
      const plan = buildPlan(product, defaultSettings(product), []);
      // Cada cruz son 2 trazos que se cortan en su punto medio, en una esquina de corte.
      const lines = plan.sheets[0].cropLines;
      expect(lines.length).toBeGreaterThan(0);
      expect(lines.length % 2).toBe(0);
      for (let i = 0; i < lines.length; i += 2) {
        const h = lines[i], v = lines[i + 1];
        expect(h.y1).toBeCloseTo(h.y2);
        expect(v.x1).toBeCloseTo(v.x2);
      }
    }
  });

  it('sin marcas entre piezas, sólo quedan las del contorno', () => {
    const l = impose({ sheet: SHEETS.A4, w: 90, h: 50, bleed: 0, gap: 0, margin: 5, qty: 1 });
    const todas = crossMarks(l.cells, l.sheetW, l.sheetH).length / 2;
    const contorno = crossMarks(l.cells, l.sheetW, l.sheetH, undefined, false).length / 2;
    // Grilla de C × F pegadas: (C+1)·(F+1) esquinas; las de adentro son (C−1)·(F−1).
    const C = new Set(l.cells.map((c) => c.trim.x.toFixed(2))).size;
    const F = new Set(l.cells.map((c) => c.trim.y.toFixed(2))).size;
    expect(C * F).toBe(l.cells.length);
    expect(todas).toBe((C + 1) * (F + 1));
    expect(contorno).toBe((C + 1) * (F + 1) - (C - 1) * (F - 1));
  });
});

describe('stickers: fondo de más para el corte', () => {
  const page = { index: 0, w: 60, h: 40, boxPt: { left: 0, bottom: 0, right: 170, top: 113 } };
  const overlap = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) =>
    a.x < b.x + b.w - 1e-6 && b.x < a.x + a.w - 1e-6 && a.y < b.y + b.h - 1e-6 && b.y < a.y + a.h - 1e-6;

  for (const d of [40, 45, 47, 50]) {
    it(`círculo de ${d} mm: con 1 o 2 mm entran los mismos que sin fondo de más`, () => {
      const base = { ...defaultSettings(stickers), sizeIndex: -1, customSize: { label: '', w: d, h: d, shape: 'circle' as const } };
      const sin = buildPlan(stickers, base, [page]);
      for (const mm of [1, 2]) {
        const con = buildPlan(stickers, { ...base, bleed: mm, bleedFix: 'mirror' }, [page]);
        expect(con.layout.perSheet).toBe(sin.layout.perSheet);
        const pl = con.sheets[0].placements;
        expect(pl.length).toBe(sin.sheets[0].placements.length);
        // El fondo de cada uno no entra en el corte de otro.
        for (let i = 0; i < pl.length; i++)
          for (let j = 0; j < pl.length; j++) if (i !== j) expect(overlap(pl[i].clip, con.layout.cells[j].trim)).toBe(false);
        // Y sí sale por fuera del corte.
        expect(pl[0].clip.w).toBeCloseTo(d + 2 * mm);
        expect(pl[0].mirrors.length).toBeGreaterThan(0);
      }
    });
  }

  it('con poca separación, el fondo de más se achica y avisa', () => {
    const s = { ...defaultSettings(stickers), gap: 2, bleed: 2, bleedFix: 'mirror' as const };
    const p = buildPlan(stickers, s, [page]);
    expect(p.sheets[0].placements[0].clip.w).toBeCloseTo(p.layout.cells[0].trim.w + 2);
    expect(p.warnings.some((w) => w.includes('fondo de más'))).toBe(true);
  });
});

describe('tarjetas: fondo de más en el borde exterior', () => {
  const pg = (index: number) => ({ index, w: 90, h: 50, boxPt: { left: 0, bottom: 0, right: 255.1, top: 141.7 } });
  const pages = [pg(0), pg(1)];
  const base = defaultSettings(tarjetas);

  for (const mm of [1, 2]) {
    it(`${mm} mm: sólo se extienden los lados de afuera de la cara sin marcas, sin cambiar la cantidad`, () => {
      const sin = buildPlan(tarjetas, base, pages);
      const con = buildPlan(tarjetas, { ...base, outerBleed: mm }, pages);
      expect(con.layout.perSheet).toBe(sin.layout.perSheet);
      expect(con.sheets.map((s) => s.side)).toEqual(['Frente', 'Dorso']);
      // El frente lleva las marcas: queda igual.
      con.sheets[0].placements.forEach((p, i) => {
        expect(p.mirrors.length).toBe(0);
        expect(p.clip.w).toBeCloseTo(sin.sheets[0].placements[i].clip.w);
      });
      for (const sheet of con.sheets.slice(1)) {
        const cells = sheet.cells;
        const L = Math.min(...cells.map((c) => c.trim.x)), R = Math.max(...cells.map((c) => c.trim.x + c.trim.w));
        const T = Math.min(...cells.map((c) => c.trim.y)), B = Math.max(...cells.map((c) => c.trim.y + c.trim.h));
        sheet.placements.forEach((p, i) => {
          const t = cells[i].trim;
          const want = {
            x0: Math.abs(t.x - L) < 1e-3 ? t.x - mm : t.x,
            x1: Math.abs(t.x + t.w - R) < 1e-3 ? t.x + t.w + mm : t.x + t.w,
            y0: Math.abs(t.y - T) < 1e-3 ? t.y - mm : t.y,
            y1: Math.abs(t.y + t.h - B) < 1e-3 ? t.y + t.h + mm : t.y + t.h,
          };
          expect(p.clip.x).toBeCloseTo(want.x0);
          expect(p.clip.y).toBeCloseTo(want.y0);
          expect(p.clip.x + p.clip.w).toBeCloseTo(want.x1);
          expect(p.clip.y + p.clip.h).toBeCloseTo(want.y1);
          const outside = want.x0 < t.x || want.y0 < t.y || want.x1 > t.x + t.w || want.y1 > t.y + t.h;
          expect(p.mirrors.length > 0).toBe(outside);
        });
      }
    });
  }

  it('si las marcas van en el dorso, el fondo de más va en el frente; con marcas en las dos, en ninguna', () => {
    const enDorso = buildPlan(tarjetas, { ...base, outerBleed: 2, marksSide: 'Dorso' }, pages);
    expect(enDorso.sheets[0].placements.some((p) => p.mirrors.length > 0)).toBe(true);
    expect(enDorso.sheets[1].placements.every((p) => p.mirrors.length === 0)).toBe(true);
    const ambas = buildPlan(tarjetas, { ...base, outerBleed: 2, marksSide: 'ambas' }, pages);
    for (const s of ambas.sheets) expect(s.placements.every((p) => p.mirrors.length === 0)).toBe(true);
  });

  it('sin la opción, todo queda como antes', () => {
    const p = buildPlan(tarjetas, base, pages);
    for (const s of p.sheets) s.placements.forEach((pl) => expect(pl.mirrors.length).toBe(0));
  });
});

describe('tarjetas: opciones fijas', () => {
  it('al entrar: A4 horizontal con 90 × 50', () => {
    const d = defaultSettings(tarjetas);
    expect(d.sheet).toBe('A4');
    expect(d.landscape).toBe(true);
    expect(resolveSize(tarjetas, d).label).toBe('90 × 50');
  });

  it('sangrado, demasía, separación y margen quedan en 0 aunque la plantilla traiga otros', () => {
    const s = withFixedSettings(tarjetas, { ...defaultSettings(tarjetas), bleed: 2, bleedFix: 'mirror', gap: 3, margin: 8 });
    expect([s.bleed, s.gap, s.margin, s.bleedFix]).toEqual([0, 0, 0, 'none']);
    const plan = buildPlan(tarjetas, { ...defaultSettings(tarjetas), bleed: 2, margin: 8 }, [page(0, 90, 50)]);
    expect(plan.layout.perSheet).toBe(12); // A4 horizontal: 3 × 4 pegadas
  });
});

describe('tarjetas: medida personalizada', () => {
  it('se puede escribir ancho y alto (sólo rectángulo) y arma el pliego con esa medida', () => {
    expect(tarjetas.customSize).toBe(true);
    expect(tarjetas.customShapes).toEqual(['rect']);
    const s = { ...defaultSettings(tarjetas), sizeIndex: -1, customSize: { label: '', w: 80, h: 60, shape: 'rect' as const } };
    const size = resolveSize(tarjetas, s);
    expect([size.w, size.h]).toEqual([80, 60]);
    const plan = buildPlan(tarjetas, s, [page(0, 80, 60)]);
    expect(plan.ok).toBe(true);
    // A4 horizontal (297 × 210): 3 × 3 de 80 × 60.
    expect(plan.layout.perSheet).toBe(9);
    expect(plan.sheets[0].cells[0].trim.w).toBeCloseTo(80);
  });
});
