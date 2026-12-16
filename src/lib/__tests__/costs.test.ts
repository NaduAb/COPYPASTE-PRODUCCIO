import { describe, expect, it } from 'vitest';
import {
  CostConfig,
  EMPTY_CONFIG,
  actualizarPrecios,
  costoTerminacion,
  costoUnitario,
  cotizar,
  diasDesde,
  importarCostos,
  materialesPara,
  parseAncho,
  redondear,
  tintaPorCara,
  tintaPorMetro,
} from '../costs/model';

// Datos de prueba (inventados, con el mismo formato que el archivo de costos).
const archivo = {
  meta: { actualizado: '2026-12-01' },
  reglas_costeo: { tinta_por_hoja_a4: 2 },
  papeles: [
    { nombre: 'Ilustración 300g', formato: 'A4', hojas: 100, precio: 10000, proveedor: 'X', fecha: '2026-11-20' },
    { nombre: 'Ilustración 300g', formato: 'A3', hojas: 50, precio: 9000 },
    { nombre: 'Vinilo suelto', formato: 'A4', hojas: 1, precio: 500, fecha: null },
  ],
  rollos: [
    { nombre: 'Rollo sin metros', ancho: '24"', metros: null, precio: 30000 },
    { nombre: 'Obra 80g', ancho: '24"', metros: 50, precio: 25000 },
    { nombre: 'Laminado brillante', ancho: '330 mm', metros: 100, precio: 30000 },
  ],
  tiempos: { corte_plancha_plotter_min: 7 },
};

const base = (): CostConfig => importarCostos(EMPTY_CONFIG, archivo).config;

describe('costos: importar el archivo', () => {
  it('lee papeles, rollos, tinta y tiempos', () => {
    const { config, resumen } = importarCostos(EMPTY_CONFIG, archivo);
    expect(config.materiales).toHaveLength(6);
    const a4 = config.materiales.find((m) => m.nombre === 'Ilustración 300g' && m.formato === 'A4')!;
    expect(costoUnitario(a4)).toBe(100);
    expect(a4.fecha).toBe('2026-11-20');
    // Sin fecha propia, toma la del archivo.
    expect(config.materiales.find((m) => m.nombre === 'Vinilo suelto')!.fecha).toBe('2026-12-01');
    const obra = config.materiales.find((m) => m.nombre === 'Obra 80g')!;
    expect(obra.anchoMm).toBe(610);
    expect(costoUnitario(obra)).toBe(500);
    expect(config.tintaA4).toBe(2);
    expect(config.productos.stickers.minPorPliego).toBe(7);
    // El laminado queda como terminación de 1 y 2 caras.
    expect(config.terminaciones.map((t) => t.nombre)).toEqual(['Laminado brillante (1 cara)', 'Laminado brillante (2 caras)']);
    // Avisa lo que no tiene costo.
    expect(resumen.join(' ')).toMatch(/Rollo sin metros/);
  });

  it('importar dos veces actualiza en vez de duplicar, y no pisa lo que ya estaba', () => {
    const una = base();
    una.productos.tarjetas = { ganancia: 150 };
    const otra = importarCostos(una, { ...archivo, papeles: [{ ...archivo.papeles[0], precio: 12000 }] }).config;
    expect(otra.materiales).toHaveLength(6);
    expect(costoUnitario(otra.materiales.find((m) => m.nombre === 'Ilustración 300g' && m.formato === 'A4')!)).toBe(120);
    expect(otra.productos.tarjetas.ganancia).toBe(150);
    expect(otra.terminaciones).toHaveLength(2);
  });

  it('rechaza un archivo que no es de costos', () => {
    expect(() => importarCostos(EMPTY_CONFIG, { hola: 1 })).toThrow();
  });

  it('entiende anchos en pulgadas, mm y cm', () => {
    expect(parseAncho('24"')).toBe(610);
    expect(parseAncho('330 mm')).toBe(330);
    expect(parseAncho('61 cm')).toBe(610);
    expect(parseAncho('?')).toBeUndefined();
  });
});

describe('costos: cálculo', () => {
  it('tinta escalada por superficie: A3 el doble que A4; rollo por metro', () => {
    const cfg = base();
    expect(tintaPorCara(cfg, 'A4')).toBe(2);
    expect(tintaPorCara(cfg, 'A3')).toBeCloseTo(4, 1);
    // 1 m de 610 mm = 0,61 m² ≈ 9,78 A4.
    expect(tintaPorMetro(cfg)).toBeCloseTo(19.56, 1);
  });

  it('laminado desde el rollo: consume el largo del pliego por cara', () => {
    const cfg = base();
    const lam1 = cfg.terminaciones[0];
    const lam2 = cfg.terminaciones[1];
    // $300 el metro; A4 consume 0,297 m.
    expect(costoTerminacion(lam1, 'A4', cfg)).toBeCloseTo(89.1);
    expect(costoTerminacion(lam2, 'A4', cfg)).toBeCloseTo(178.2);
    expect(costoTerminacion(lam1, 'A3', cfg)).toBeCloseTo(126);
  });

  it('tarjetas doble faz en A4: papel, tinta de las 2 caras, laminado, mano de obra y ganancia', () => {
    const cfg = base();
    const papel = cfg.materiales.find((m) => m.formato === 'A4' && m.nombre === 'Ilustración 300g')!;
    cfg.valorHora = 6000;
    cfg.desperdicio = 0;
    cfg.redondeo = 100;
    cfg.productos.tarjetas = {
      material: { A4: papel.id },
      terminaciones: [cfg.terminaciones[1].id],
      minPorPliego: 2,
      minPorTrabajo: 10,
      ganancia: 100,
    };
    const q = cotizar(cfg, { productId: 'tarjetas', formato: 'A4', hojas: 9, caras: 2, metros: 0, unidades: 100 });
    const by = Object.fromEntries(q.lineas.map((l) => [l.concepto, l.monto]));
    expect(by.Papel).toBeCloseTo(900);
    expect(by.Tinta).toBeCloseTo(36); // 18 caras × $2
    expect(by['Laminado brillante (2 caras)']).toBeCloseTo(9 * 178.2);
    expect(by['Mano de obra']).toBeCloseTo(((9 * 2 + 10) / 60) * 6000); // 28 min
    expect(q.costo).toBeCloseTo(900 + 36 + 1603.8 + 2800);
    expect(q.precio).toBe(redondear(q.costo * 2, 100));
    expect(q.porUnidad).toBeCloseTo(q.precio! / 100);
    expect(q.faltan).toEqual([]);
  });

  it('desperdicio suma hojas y tinta, no la mano de obra', () => {
    const cfg = base();
    const papel = cfg.materiales.find((m) => m.formato === 'A4' && m.nombre === 'Ilustración 300g')!;
    cfg.desperdicio = 10;
    cfg.productos.fotos = { material: { A4: papel.id }, ganancia: 0 };
    const q = cotizar(cfg, { productId: 'fotos', formato: 'A4', hojas: 10, caras: 1, metros: 0, unidades: 40 });
    const by = Object.fromEntries(q.lineas.map((l) => [l.concepto, l.monto]));
    expect(by.Papel).toBeCloseTo(1100);
    expect(by.Tinta).toBeCloseTo(22);
  });

  it('rollo: material y tinta por metro', () => {
    const cfg = base();
    const obra = cfg.materiales.find((m) => m.nombre === 'Obra 80g')!;
    cfg.productos.ploteos = { material: { ROLL610: obra.id }, ganancia: 80 };
    const q = cotizar(cfg, { productId: 'ploteos', formato: 'ROLL610', hojas: 0, caras: 1, metros: 0.841, unidades: 1 });
    const by = Object.fromEntries(q.lineas.map((l) => [l.concepto, l.monto]));
    expect(by.Material).toBeCloseTo(0.841 * 500);
    expect(by.Tinta).toBeCloseTo(0.841 * 19.56, 1);
  });

  it('avisa lo que falta y no inventa un precio', () => {
    const cfg = base();
    cfg.productos.stickers = { minPorPliego: 7 };
    const q = cotizar(cfg, { productId: 'stickers', formato: 'A4', hojas: 2, caras: 1, metros: 0, unidades: 24 });
    expect(q.precio).toBeNull();
    expect(q.faltan).toEqual(expect.arrayContaining(['elegí el material', 'cargá el valor de la hora (mano de obra)', 'cargá la ganancia de este producto']));
    // Material sin metros: avisa en vez de calcular 0.
    const sin = cfg.materiales.find((m) => m.nombre === 'Rollo sin metros')!;
    cfg.productos.ploteos = { material: { ROLL610: sin.id }, ganancia: 50 };
    expect(cotizar(cfg, { productId: 'ploteos', formato: 'ROLL610', hojas: 0, caras: 1, metros: 1, unidades: 1 }).faltan[0]).toMatch(/cuántos metros/);
  });

  it('redondea hacia arriba al múltiplo', () => {
    expect(redondear(1201, 100)).toBe(1300);
    expect(redondear(1200, 100)).toBe(1200);
    expect(redondear(1234, 50)).toBe(1250);
  });

  it('actualizar por inflación sube precios y pone la fecha de hoy; la antigüedad se cuenta en días', () => {
    const cfg = actualizarPrecios(base(), 10, '2026-12-14');
    expect(cfg.materiales[0].precio).toBeCloseTo(11000);
    expect(cfg.materiales[0].fecha).toBe('2026-12-14');
    expect(cfg.tintaA4).toBeCloseTo(2.2);
    expect(diasDesde('2026-11-14', new Date('2026-12-14T12:00:00Z'))).toBe(30);
    expect(diasDesde(undefined)).toBeNull();
  });
});

describe('costos: material', () => {
  it('los rollos de laminado no se ofrecen para imprimir', () => {
    const nombres = materialesPara(base(), 'ROLL610').map((m) => m.nombre);
    expect(nombres).toContain('Obra 80g');
    expect(nombres).not.toContain('Laminado brillante');
  });

  it('sin material elegido no sugiere precio', () => {
    const cfg = base();
    cfg.productos.tarjetas = { ganancia: 100 };
    const q = cotizar(cfg, { productId: 'tarjetas', formato: 'A4', hojas: 10, caras: 2, metros: 0, unidades: 100 });
    expect(q.costo).toBeGreaterThan(0); // la tinta sí se cuenta
    expect(q.precio).toBeNull();
    expect(q.faltan).toContain('elegí el material');
  });
});
