// Costos y precio sugerido. Funciones puras: no saben nada de pantallas ni de la nube.
// Los precios los carga el dueño (o los importa de su archivo JSON); acá no hay precios fijos.

/** Formato de impresión: hoja A4, hoja A3 o rollo de 61 cm. */
export type Formato = 'A4' | 'A3' | 'ROLL610';

export interface Material {
  id: string;
  nombre: string;
  /** Hojas sueltas (A4 o A3) o rollo. */
  tipo: 'hoja' | 'rollo';
  /** Para hojas: A4 o A3. */
  formato?: 'A4' | 'A3';
  /** Para rollos: ancho en mm (ej.: 610 para 24"). */
  anchoMm?: number;
  /** Cuántas hojas trae el paquete, o cuántos metros el rollo. 0 = no se sabe todavía. */
  cantidad: number;
  /** Lo que se pagó por el paquete o el rollo (ARS). */
  precio: number;
  proveedor?: string;
  /** Cuándo se cargó o actualizó el precio (AAAA-MM-DD). */
  fecha?: string;
}

/**
 * Terminación (laminado, corte, anillado…) que se suma por pliego.
 * - `rollo`: usa un material en rollo; por cada pliego consume el largo del pliego × `veces` (ej.: 2 caras).
 * - `fijo`: un precio por pliego A4 y otro por pliego A3.
 */
export interface Terminacion {
  id: string;
  nombre: string;
  modo: 'rollo' | 'fijo';
  materialId?: string;
  veces?: number;
  precioA4?: number;
  precioA3?: number;
}

/** Lo que cada producto usa por defecto (se recuerda lo último elegido). */
export interface ProductoCostos {
  /** Material elegido para cada formato. */
  material?: Partial<Record<Formato, string>>;
  terminaciones?: string[];
  /** Minutos de trabajo por pliego (imprimir, cortar, preparar). */
  minPorPliego?: number;
  /** Minutos fijos por trabajo (preparar archivo, atender). */
  minPorTrabajo?: number;
  /** Ganancia sobre el costo, en % (100 = el doble del costo). */
  ganancia?: number;
}

export interface CostConfig {
  materiales: Material[];
  terminaciones: Terminacion[];
  /** Tinta por hoja A4 impresa de un lado (se escala por superficie para A3 y rollo). */
  tintaA4: number;
  /** Valor de la hora de trabajo (ARS). 0 = no se cuenta. */
  valorHora: number;
  /** Hojas que se pierden en pruebas y errores, en %. */
  desperdicio: number;
  /** El precio sugerido se redondea hacia arriba a este múltiplo (ej.: 100). */
  redondeo: number;
  productos: Record<string, ProductoCostos>;
  /** Última modificación (ms), para la sincronización. */
  updatedAt: number;
}

export const EMPTY_CONFIG: CostConfig = {
  materiales: [],
  terminaciones: [],
  tintaA4: 0,
  valorHora: 0,
  desperdicio: 0,
  redondeo: 100,
  productos: {},
  updatedAt: 0,
};

/** Medida de cada formato (mm). El rollo se mide por metro de largo. */
const AREA_A4 = 0.21 * 0.297; // m²
const SHEET_MM: Record<'A4' | 'A3', { w: number; h: number }> = { A4: { w: 210, h: 297 }, A3: { w: 297, h: 420 } };
export const ROLL_WIDTH_MM = 610;

/** Costo de una hoja o de un metro del material. null si falta un dato (cantidad o precio). */
export function costoUnitario(m: Material): number | null {
  if (!(m.cantidad > 0) || !(m.precio > 0)) return null;
  return m.precio / m.cantidad;
}

/** Tinta por cara impresa: por convención, se escala por superficie desde la hoja A4. */
export function tintaPorCara(cfg: Pick<CostConfig, 'tintaA4'>, formato: 'A4' | 'A3'): number {
  return formato === 'A4' ? cfg.tintaA4 : cfg.tintaA4 * ((0.297 * 0.42) / AREA_A4);
}
export function tintaPorMetro(cfg: Pick<CostConfig, 'tintaA4'>, anchoMm = ROLL_WIDTH_MM): number {
  return cfg.tintaA4 * ((anchoMm / 1000) / AREA_A4);
}

/** Costo de una terminación por pliego. null si falta un dato. */
export function costoTerminacion(t: Terminacion, formato: Formato, cfg: Pick<CostConfig, 'materiales'>): number | null {
  if (t.modo === 'fijo') {
    if (formato === 'ROLL610') return null;
    const v = formato === 'A4' ? t.precioA4 : t.precioA3;
    return v && v > 0 ? v : null;
  }
  const m = cfg.materiales.find((x) => x.id === t.materialId);
  const porMetro = m ? costoUnitario(m) : null;
  if (porMetro === null || formato === 'ROLL610') return null;
  // El pliego entra al laminador por el lado corto: consume su largo.
  const largoM = SHEET_MM[formato].h / 1000;
  return porMetro * largoM * (t.veces && t.veces > 0 ? t.veces : 1);
}

/** Lo que necesita el cálculo de un trabajo (lo saca la app del pliego armado). */
export interface Trabajo {
  productId: string;
  formato: Formato;
  /** Hojas físicas (en rollo, 0). */
  hojas: number;
  /** Caras impresas por hoja (1 o 2). */
  caras: number;
  /** Metros de rollo (sólo rollo). */
  metros: number;
  /** Unidades que pidió el cliente (tarjetas, fotos, stickers…), para el precio por unidad. */
  unidades: number;
}

export interface Linea {
  concepto: string;
  detalle: string;
  monto: number;
}

export interface Cotizacion {
  lineas: Linea[];
  costo: number;
  /** null si el producto no tiene ganancia cargada. */
  precio: number | null;
  porUnidad: number | null;
  /** Datos que faltan para que el costo sea completo. */
  faltan: string[];
}

const pesos = (n: number) => `$${Math.round(n).toLocaleString('es-AR')}`;
const num = (n: number) => (Math.round(n * 100) / 100).toLocaleString('es-AR');

/** Materiales que sirven para un formato (hojas de ese tamaño, o rollos). */
export function materialesPara(cfg: CostConfig, formato: Formato): Material[] {
  // Los rollos que usa una terminación (laminado) no son para imprimir.
  const deTerminacion = new Set(cfg.terminaciones.map((t) => t.materialId));
  return cfg.materiales.filter((m) =>
    formato === 'ROLL610' ? m.tipo === 'rollo' && !deTerminacion.has(m.id) : m.tipo === 'hoja' && m.formato === formato,
  );
}

/** Redondea hacia arriba al múltiplo pedido. */
export const redondear = (v: number, paso: number) => (paso > 0 ? Math.ceil(v / paso - 1e-9) * paso : Math.round(v));

/** Costo y precio sugerido de un trabajo. */
export function cotizar(cfg: CostConfig, t: Trabajo): Cotizacion {
  const p = cfg.productos[t.productId] ?? {};
  const lineas: Linea[] = [];
  const faltan: string[] = [];
  const desp = 1 + Math.max(0, cfg.desperdicio) / 100;
  const roll = t.formato === 'ROLL610';

  // Papel o material
  const matId = p.material?.[t.formato];
  const mat = materialesPara(cfg, t.formato).find((m) => m.id === matId);
  if (!mat) faltan.push('elegí el material');
  else {
    const cu = costoUnitario(mat);
    if (cu === null) faltan.push(`${mat.nombre}: falta ${mat.cantidad > 0 ? 'el precio' : roll ? 'cuántos metros trae' : 'cuántas hojas trae'}`);
    else if (roll) lineas.push({ concepto: 'Material', detalle: `${mat.nombre} · ${num(t.metros * desp)} m × ${pesos(cu)}`, monto: t.metros * desp * cu });
    else lineas.push({ concepto: 'Papel', detalle: `${mat.nombre} · ${num(t.hojas * desp)} hojas × ${pesos(cu)}`, monto: t.hojas * desp * cu });
  }

  // Tinta
  if (cfg.tintaA4 > 0) {
    if (roll) {
      const pm = tintaPorMetro(cfg, mat?.anchoMm ?? ROLL_WIDTH_MM);
      lineas.push({ concepto: 'Tinta', detalle: `${num(t.metros * desp)} m × ${pesos(pm)}`, monto: t.metros * desp * pm });
    } else {
      const pc = tintaPorCara(cfg, t.formato as 'A4' | 'A3');
      const caras = t.hojas * t.caras * desp;
      lineas.push({ concepto: 'Tinta', detalle: `${num(caras)} caras × ${pesos(pc)}`, monto: caras * pc });
    }
  } else faltan.push('cargá el costo de tinta');

  // Terminaciones
  for (const id of p.terminaciones ?? []) {
    const term = cfg.terminaciones.find((x) => x.id === id);
    if (!term) continue;
    const c = costoTerminacion(term, t.formato, cfg);
    if (c === null) {
      faltan.push(roll ? `${term.nombre}: no se calcula en rollo` : `${term.nombre}: falta el precio`);
      continue;
    }
    lineas.push({ concepto: term.nombre, detalle: `${num(t.hojas)} hojas × ${pesos(c)}`, monto: t.hojas * c });
  }

  // Mano de obra
  const min = (p.minPorPliego ?? 0) * (roll ? Math.max(1, Math.ceil(t.metros)) : t.hojas) + (p.minPorTrabajo ?? 0);
  if (min > 0) {
    if (cfg.valorHora > 0) {
      lineas.push({ concepto: 'Mano de obra', detalle: `${num(min)} min × ${pesos(cfg.valorHora)}/h`, monto: (min / 60) * cfg.valorHora });
    } else faltan.push('cargá el valor de la hora (mano de obra)');
  }

  const costo = lineas.reduce((a, l) => a + l.monto, 0);
  const g = p.ganancia;
  // Sin material no hay precio: sería una cuenta a medias.
  const precio = mat && g !== undefined && g >= 0 && costo > 0 ? redondear(costo * (1 + g / 100), cfg.redondeo) : null;
  if (g === undefined) faltan.push('cargá la ganancia de este producto');
  return { lineas, costo, precio, porUnidad: precio !== null && t.unidades > 0 ? precio / t.unidades : null, faltan };
}

/** Sube todos los precios de materiales un % (inflación) y les pone la fecha de hoy. */
export function actualizarPrecios(cfg: CostConfig, pct: number, hoy: string): CostConfig {
  const k = 1 + pct / 100;
  const r = (v?: number) => (v === undefined ? v : Math.round(v * k * 100) / 100);
  return {
    ...cfg,
    materiales: cfg.materiales.map((m) => ({ ...m, precio: r(m.precio)!, fecha: hoy })),
    terminaciones: cfg.terminaciones.map((t) => (t.modo === 'fijo' ? { ...t, precioA4: r(t.precioA4), precioA3: r(t.precioA3) } : t)),
    tintaA4: r(cfg.tintaA4)!,
  };
}

/** Días desde la fecha del precio (null si no tiene fecha). */
export function diasDesde(fecha: string | undefined, hoy: Date = new Date()): number | null {
  if (!fecha) return null;
  const t = Date.parse(fecha);
  return Number.isNaN(t) ? null : Math.floor((hoy.getTime() - t) / 86_400_000);
}

// ---------- Importar el archivo de costos ----------

const slug = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/** Ancho de un rollo escrito como 24" o "330 mm". */
export function parseAncho(s: unknown): number | undefined {
  const t = String(s ?? '').trim();
  const inch = /^([\d.,]+)\s*(?:"|''|pulgadas?|in)$/i.exec(t);
  if (inch) return Math.round(parseFloat(inch[1].replace(',', '.')) * 25.4);
  const mm = /^([\d.,]+)\s*mm$/i.exec(t);
  if (mm) return parseFloat(mm[1].replace(',', '.'));
  const cm = /^([\d.,]+)\s*cm$/i.exec(t);
  if (cm) return parseFloat(cm[1].replace(',', '.')) * 10;
  return undefined;
}

export interface ImportResult {
  config: CostConfig;
  resumen: string[];
}

/**
 * Lee el archivo de costos (formato costos_copypaste.json) y lo junta con la configuración actual:
 * agrega o actualiza materiales (por nombre y formato), la tinta y los tiempos. No borra nada.
 */
export function importarCostos(actual: CostConfig, data: unknown): ImportResult {
  const d = data as Record<string, any>;
  if (!d || typeof d !== 'object' || (!Array.isArray(d.papeles) && !Array.isArray(d.rollos))) {
    throw new Error('El archivo no tiene papeles ni rollos.');
  }
  const cfg: CostConfig = { ...actual, materiales: [...actual.materiales], terminaciones: [...actual.terminaciones], productos: { ...actual.productos } };
  const resumen: string[] = [];
  const fechaGeneral: string | undefined = d.meta?.actualizado ?? undefined;
  let nuevos = 0, actualizados = 0;

  const upsert = (m: Material) => {
    const i = cfg.materiales.findIndex((x) => x.id === m.id);
    if (i >= 0) (cfg.materiales[i] = { ...cfg.materiales[i], ...m }), actualizados++;
    else cfg.materiales.push(m), nuevos++;
  };

  for (const p of Array.isArray(d.papeles) ? d.papeles : []) {
    if (!p?.nombre) continue;
    const formato = String(p.formato).toUpperCase() === 'A3' ? 'A3' : 'A4';
    upsert({
      id: `hoja-${formato}-${slug(p.nombre)}`,
      nombre: String(p.nombre),
      tipo: 'hoja',
      formato,
      cantidad: Number(p.hojas) || 0,
      precio: Number(p.precio) || 0,
      proveedor: p.proveedor ?? undefined,
      fecha: p.fecha ?? fechaGeneral,
    });
  }
  const laminados: Material[] = [];
  for (const r of Array.isArray(d.rollos) ? d.rollos : []) {
    if (!r?.nombre) continue;
    const m: Material = {
      id: `rollo-${slug(r.nombre)}`,
      nombre: String(r.nombre),
      tipo: 'rollo',
      anchoMm: parseAncho(r.ancho),
      cantidad: Number(r.metros) || 0,
      precio: Number(r.precio) || 0,
      proveedor: r.proveedor ?? undefined,
      fecha: r.fecha ?? fechaGeneral,
    };
    upsert(m);
    if (/lamin|plastif/i.test(m.nombre)) laminados.push(m);
  }
  resumen.push(`${nuevos} material${nuevos === 1 ? '' : 'es'} nuevo${nuevos === 1 ? '' : 's'}, ${actualizados} actualizado${actualizados === 1 ? '' : 's'}.`);

  // Los rollos de laminado se ofrecen como terminación (1 y 2 caras), si todavía no están.
  for (const m of laminados) {
    for (const veces of [1, 2]) {
      const id = `term-${m.id}-${veces}`;
      if (cfg.terminaciones.some((t) => t.id === id)) continue;
      cfg.terminaciones.push({ id, nombre: `${m.nombre} (${veces} cara${veces === 1 ? '' : 's'})`, modo: 'rollo', materialId: m.id, veces });
    }
  }

  const tinta = Number(d.reglas_costeo?.tinta_por_hoja_a4);
  if (tinta > 0) {
    cfg.tintaA4 = tinta;
    resumen.push(`Tinta: $${tinta} por hoja A4.`);
  }
  const corte = Number(d.tiempos?.corte_plancha_plotter_min);
  if (corte > 0) {
    for (const id of ['stickers', 'stickers-mix']) cfg.productos[id] = { ...cfg.productos[id], minPorPliego: corte };
    resumen.push(`Corte de stickers: ${corte} min por plancha.`);
  }
  const sinDatos = cfg.materiales.filter((m) => costoUnitario(m) === null).map((m) => m.nombre);
  if (sinDatos.length) resumen.push(`Sin costo todavía (faltan metros, hojas o precio): ${sinDatos.join(', ')}.`);
  cfg.updatedAt = Date.now();
  return { config: cfg, resumen };
}
