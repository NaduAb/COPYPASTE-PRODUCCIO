// Control previo del archivo (preflight, fase 1). Función pura: recibe lo que se leyó
// del PDF y devuelve la lista de controles con estado "ok" o "revisar".
import type { ProductConfig, SizeOption } from '../products/types';
import type { ColorReport } from './pdf/color';
import type { ImageUse } from './pdf/render';
import { PageInfo, resolveTrim } from './pageinfo';
import { round } from './units';

export const MIN_PPI = 200;

export type CheckStatus = 'ok' | 'warn' | 'pending';

export interface Check {
  id: 'paginas' | 'sangrado' | 'resolucion' | 'color' | 'rotacion';
  status: CheckStatus;
  title: string;
  detail: string;
  /** Si es 'bleed', la interfaz ofrece escalar o espejar bordes. */
  action?: 'bleed';
}

export interface PreflightInput {
  product: ProductConfig;
  size: SizeOption;
  bleed: number;
  pages: PageInfo[];
  rotatedPages: number[];
  images: ImageUse[][] | null; // null = todavía analizando
  color: ColorReport | null;
  /** Páginas que usa el trabajo; si no se pasa, se toman las primeras según lo esperado. */
  usedPages?: number[];
  /** Nombre de cada página usada (ej.: Frente / Dorso), para los mensajes. */
  pageRoles?: Record<number, string>;
  /** Las páginas sin usar son a propósito (ej.: dorso cargado pero "Solo frente"): no avisar. */
  unusedOk?: boolean;
}

export interface PreflightResult {
  status: 'ok' | 'warn';
  checks: Check[];
}

const near = (a: number, b: number) => Math.abs(a - b) <= 1;
const mm = (n: number) => `${round(n)}`;

export function preflight(input: PreflightInput): PreflightResult {
  const { product, size, bleed, pages } = input;
  const checks: Check[] = [];

  // 1. Cantidad de páginas
  const { min, max } = product.expectedPages;
  const n = pages.length;
  const roles = input.pageRoles ?? {};
  const usedIdx = input.usedPages?.length ? input.usedPages : pages.slice(0, Math.max(1, Math.min(n, max))).map((p) => p.index);
  const unused = n - usedIdx.length;
  const rolesText = usedIdx.map((i) => roles[i]).filter(Boolean).join(' y ');
  if (input.usedPages && unused > 0 && input.unusedOk) {
    // Hay páginas de otros lugares (ej.: el pie, o un dorso con "Solo frente"): no es un problema.
    const k = usedIdx.length;
    checks.push({ id: 'paginas', status: 'ok', title: 'Páginas', detail: `${k} página${k === 1 ? '' : 's'}${rolesText ? ` (${rolesText.toLowerCase()})` : ''}.` });
  } else if (input.usedPages && unused > 0) {
    checks.push({
      id: 'paginas',
      status: input.unusedOk ? 'ok' : 'warn',
      title: 'Páginas',
      detail: `Tiene ${n} páginas; se usa${usedIdx.length === 1 ? ' la' : 'n las'} ${usedIdx.map((i) => i + 1).join(' y ')}${rolesText ? ` (${rolesText})` : ''}.`,
    });
  } else if (n < min) {
    checks.push({ id: 'paginas', status: 'warn', title: 'Páginas', detail: `Tiene ${n}; se esperan al menos ${min}.` });
  } else if (n > max) {
    const usa = max === 1 ? 'la primera' : `las ${max} primeras`;
    checks.push({ id: 'paginas', status: 'warn', title: 'Páginas', detail: `Tiene ${n} páginas; se usa ${usa}.` });
  } else {
    const extra = rolesText ? ` (${rolesText.toLowerCase()})` : '';
    checks.push({ id: 'paginas', status: 'ok', title: 'Páginas', detail: `${n} página${n === 1 ? '' : 's'}${extra}.` });
  }

  // 2. Medida y sangrado (se informa según la primera página que tenga problemas)
  const used = usedIdx.map((i) => pages[i]).filter(Boolean);
  const res = used.map((p) => ({ p, t: resolveTrim(p, size.w, size.h, bleed) }));
  const sizeMatch = (p: PageInfo) => (near(p.w, size.w) && near(p.h, size.h)) || (near(p.w, size.h) && near(p.h, size.w));
  if (bleed > 0) {
    const sinSangrado = res.filter((r) => !r.t.hasBleed);
    if (sinSangrado.length === 0) {
      const via = res[0]?.t.via === 'trimbox' ? 'según la TrimBox' : `${mm(size.w + 2 * bleed)} × ${mm(size.h + 2 * bleed)} mm`;
      checks.push({ id: 'sangrado', status: 'ok', title: 'Medida y sangrado', detail: `Trae sangrado (${via}).` });
    } else {
      const p = sinSangrado[0].p;
      const quien = roles[p.index] ? `${roles[p.index]}: m` : 'M';
      const detail = sizeMatch(p)
        ? `${quien}ide ${mm(p.w)} × ${mm(p.h)} mm: viene al corte, sin los ${bleed} mm de sangrado.`
        : `${quien}ide ${mm(p.w)} × ${mm(p.h)} mm y la medida final es ${mm(size.w)} × ${mm(size.h)}: se ajusta, revisá los bordes.`;
      checks.push({ id: 'sangrado', status: 'warn', title: 'Medida y sangrado', detail, action: 'bleed' });
    }
  } else {
    const conSangrado = res.find((r) => r.t.hasBleed);
    if (conSangrado) {
      const t = conSangrado.t.trim;
      const extra = Math.min(t.x, t.y);
      checks.push({
        id: 'sangrado',
        status: 'ok',
        title: 'Medida',
        detail: `Trae ${mm(extra)} mm de sangrado: con sangrado en 0 se recorta justo al corte. Subí el sangrado si lo querés usar.`,
      });
    } else {
      const distintas = used.filter((p) => !sizeMatch(p));
      const modo = product.id === 'ploteos' ? 'se encaja' : 'se rellena o encaja según el ajuste';
      checks.push({
        id: 'sangrado',
        status: 'ok',
        title: 'Medida',
        detail: distintas.length === 0 ? 'Coincide con la medida final.' : `${distintas.length} de ${used.length} con otra proporción: ${modo}.`,
      });
    }
  }

  // 3. Resolución efectiva a tamaño final
  if (input.images === null) {
    checks.push({ id: 'resolucion', status: 'pending', title: 'Resolución', detail: 'Analizando imágenes…' });
  } else {
    let minPpi = Infinity;
    used.forEach((p, i) => {
      const t = res[i].t.trim;
      // Cuánto se agranda la página para llegar a la medida final.
      const s = Math.max(size.w, size.h) / Math.max(t.w, t.h);
      for (const img of input.images![p.index] ?? []) {
        const ppi = Math.min(img.pxW / ((img.wPt / 72) * s), img.pxH / ((img.hPt / 72) * s));
        minPpi = Math.min(minPpi, ppi);
      }
    });
    if (minPpi === Infinity) {
      checks.push({ id: 'resolucion', status: 'ok', title: 'Resolución', detail: 'Sin imágenes (todo vectorial).' });
    } else if (minPpi < MIN_PPI) {
      checks.push({ id: 'resolucion', status: 'warn', title: 'Resolución', detail: `La imagen más baja queda en ${Math.round(minPpi)} ppp (mínimo ${MIN_PPI}).` });
    } else {
      checks.push({ id: 'resolucion', status: 'ok', title: 'Resolución', detail: `Mínimo ${Math.round(minPpi)} ppp a tamaño final.` });
    }
  }

  // 4. Color
  if (input.color === null) {
    checks.push({ id: 'color', status: 'pending', title: 'Color', detail: 'Analizando…' });
  } else if (input.color.rgbImages > 0 || input.color.rgbVectors) {
    const partes = [
      input.color.rgbImages ? `${input.color.rgbImages} imagen${input.color.rgbImages === 1 ? '' : 'es'} RGB` : '',
      input.color.rgbVectors ? 'colores RGB en textos o vectores' : '',
    ].filter(Boolean);
    checks.push({ id: 'color', status: 'warn', title: 'Color', detail: `RGB → revisar color (${partes.join(', ')}).` });
  } else {
    checks.push({ id: 'color', status: 'ok', title: 'Color', detail: 'No se detectó RGB.' });
  }

  // 5. Páginas con rotación interna
  const rot = input.rotatedPages.filter((i) => i < used.length);
  if (rot.length) {
    checks.push({
      id: 'rotacion',
      status: 'warn',
      title: 'Rotación',
      detail: `La página ${rot.map((i) => i + 1).join(', ')} tiene rotación interna: se impone sin girar. Revisá la vista previa.`,
    });
  }

  return { status: checks.some((c) => c.status === 'warn') ? 'warn' : 'ok', checks };
}
