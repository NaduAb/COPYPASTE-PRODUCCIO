// Acomodo de piezas con forma ("nesting") sobre una grilla.
// Cada pieza es una máscara de celdas (1 = ocupada). Se ubican de a una, de la más grande a la
// más chica, en la primera posición libre de arriba hacia abajo, probando los giros permitidos.
// La separación se respeta "engordando" la pieza que se prueba: su versión dilatada no puede
// tocar ninguna pieza ya ubicada. Función pura: no sabe nada de imágenes ni de mm.

export interface NestShape {
  id: string;
  /** Ancho y alto de la máscara, en celdas. */
  w: number;
  h: number;
  /** Máscara fila por fila (w × h), 1 = la pieza ocupa esa celda. */
  mask: Uint8Array;
  qty: number;
}

export interface NestOptions {
  /** Hoja, en celdas. */
  sheetW: number;
  sheetH: number;
  /** Margen libre en los bordes, en celdas. */
  margin: number;
  /** Separación mínima entre piezas, en celdas. */
  gap: number;
  /** Giros permitidos (grados): 0, 90, 180, 270. */
  rotations: number[];
  /** Repartir parejo las piezas de la última hoja (si sobra lugar). */
  spread?: boolean;
}

export interface Placement {
  id: string;
  sheet: number;
  /** Esquina superior izquierda de la máscara ya girada, en celdas. */
  x: number;
  y: number;
  rot: number;
  /** Medida de la máscara ya girada, en celdas. */
  w: number;
  h: number;
}

export interface NestResult {
  placements: Placement[];
  sheets: number;
  /** Piezas que no entran ni en una hoja vacía (más grandes que el área útil). */
  tooBig: string[];
  /** Fracción del área útil ocupada por las piezas, por hoja. */
  usage: number[];
}

/** Gira una máscara (sentido horario). */
export function rotateMask(mask: Uint8Array, w: number, h: number, rot: number): { mask: Uint8Array; w: number; h: number } {
  const r = ((rot % 360) + 360) % 360;
  if (r === 0) return { mask, w, h };
  const W = r === 180 ? w : h;
  const H = r === 180 ? h : w;
  const out = new Uint8Array(W * H);
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      if (!mask[j * w + i]) continue;
      let x: number, y: number;
      if (r === 90) (x = h - 1 - j), (y = i);
      else if (r === 180) (x = w - 1 - i), (y = h - 1 - j);
      else (x = j), (y = w - 1 - i);
      out[y * W + x] = 1;
    }
  }
  return { mask: out, w: W, h: H };
}

/**
 * Engorda una máscara con un disco de radio `r` celdas. La salida mide (w+2r) × (h+2r).
 * Se trabaja por tramos de cada fila (no píxel por píxel), así sirve también para radios grandes
 * (ej.: al repartir los stickers en la hoja).
 */
export function dilate(mask: Uint8Array, w: number, h: number, r: number): { mask: Uint8Array; w: number; h: number } {
  if (r <= 0) return { mask, w, h };
  const W = w + 2 * r;
  const H = h + 2 * r;
  const out = new Uint8Array(W * H);
  // Medio ancho del disco en cada fila (mismo disco que antes: dx² + dy² ≤ r² + r).
  const half: number[] = [];
  for (let dy = -r; dy <= r; dy++) half.push(Math.floor(Math.sqrt(r * r + r - dy * dy)));
  const runs = rowRuns(mask, w, h);
  // Tramos de cada fila de salida, que después se juntan y se pintan una sola vez.
  const spans: [number, number][][] = Array.from({ length: H }, () => []);
  for (let j = 0; j < h; j++) {
    if (!runs[j].length) continue;
    for (let k = 0; k <= 2 * r; k++) {
      const row = spans[j + k];
      const hw = half[k];
      for (const [a, b] of runs[j]) row.push([a + r - hw, b + r + hw]);
    }
  }
  for (let y = 0; y < H; y++) {
    const row = spans[y];
    if (!row.length) continue;
    row.sort((p, q) => p[0] - q[0]);
    let [a, b] = row[0];
    const paint = () => out.fill(1, y * W + Math.max(0, a), y * W + Math.min(W - 1, b) + 1);
    for (let i = 1; i < row.length; i++) {
      if (row[i][0] <= b + 1) b = Math.max(b, row[i][1]);
      else paint(), ([a, b] = row[i]);
    }
    paint();
  }
  return { mask: out, w: W, h: H };
}

/** Tramos ocupados de cada fila: [desde, hasta] inclusive. */
function rowRuns(mask: Uint8Array, w: number, h: number): [number, number][][] {
  const rows: [number, number][][] = [];
  for (let j = 0; j < h; j++) {
    const runs: [number, number][] = [];
    let start = -1;
    for (let i = 0; i <= w; i++) {
      const on = i < w && mask[j * w + i];
      if (on && start < 0) start = i;
      if (!on && start >= 0) {
        runs.push([start, i - 1]);
        start = -1;
      }
    }
    rows.push(runs);
  }
  return rows;
}

interface Variant {
  rot: number;
  w: number;
  h: number;
  solid: [number, number][][]; // tramos de la pieza
  probe: [number, number][][]; // tramos de la pieza engordada (desplazada -gap)
  area: number;
}

class Sheet {
  readonly occ: Uint8Array;
  /** lastOcc[y*W+x] = última celda ocupada en la fila y con índice ≤ x (o −1). */
  readonly lastOcc: Int32Array;
  used = 0;
  /** Dónde retomar la búsqueda de cada pieza y giro (las posiciones anteriores ya no sirven). */
  readonly resume = new Map<string, { x: number; y: number }>();
  constructor(readonly W: number, readonly H: number) {
    this.occ = new Uint8Array(W * H);
    this.lastOcc = new Int32Array(W * H).fill(-1);
  }
  fill(x: number, y: number, v: Variant) {
    for (let r = 0; r < v.h; r++) {
      const gy = y + r;
      for (const [a, b] of v.solid[r]) for (let i = a; i <= b; i++) this.occ[gy * this.W + x + i] = 1;
      let last = -1;
      for (let i = 0; i < this.W; i++) {
        if (this.occ[gy * this.W + i]) last = i;
        this.lastOcc[gy * this.W + i] = last;
      }
    }
    this.used += v.area;
  }
}

/** Primera posición libre para una variante, de arriba hacia abajo y de izquierda a derecha. */
function firstFit(s: Sheet, v: Variant, o: NestOptions, key: string): { x: number; y: number } | null {
  const { W, H } = s;
  const g = o.gap;
  const x0 = o.margin, x1 = W - o.margin - v.w;
  const y0 = o.margin, y1 = H - o.margin - v.h;
  if (x1 < x0 || y1 < y0) return null;
  const from = s.resume.get(key);
  for (let y = from ? from.y : y0; y <= y1; y++) {
    let x = from && y === from.y ? from.x : x0;
    while (x <= x1) {
      let next = -1;
      for (let r = 0; r < v.probe.length && next < 0; r++) {
        const gy = y - g + r;
        if (gy < 0 || gy >= H) continue;
        for (const [a, b] of v.probe[r]) {
          const lo = Math.max(0, x - g + a);
          const hi = Math.min(W - 1, x - g + b);
          if (hi < lo) continue;
          const last = s.lastOcc[gy * W + hi];
          if (last >= lo) {
            // Choca: el primer x donde este tramo deja atrás esa celda.
            next = last + 1 + g - a;
            break;
          }
        }
      }
      if (next < 0) {
        s.resume.set(key, { x, y });
        return { x, y };
      }
      x = Math.max(x + 1, next);
    }
  }
  s.resume.set(key, { x: x1 + 1, y: y1 });
  return null;
}

/** Orden en que se van ubicando las piezas. */
export type NestOrder = 'area' | 'side' | 'mixed';

export function nest(shapes: NestShape[], o: NestOptions, order: NestOrder = 'area'): NestResult {
  const rotations = o.rotations.length ? o.rotations : [0];
  // Variantes (giros distintos) de cada pieza.
  const variants = new Map<string, Variant[]>();
  for (const sh of shapes) {
    const list: Variant[] = [];
    const seen = new Set<string>();
    for (const rot of rotations) {
      const r = rotateMask(sh.mask, sh.w, sh.h, rot);
      const sig = `${r.w}x${r.h}:${r.mask.join('')}`;
      if (seen.has(sig)) continue; // ej.: un círculo girado es igual
      seen.add(sig);
      const d = dilate(r.mask, r.w, r.h, o.gap);
      let area = 0;
      for (const c of r.mask) area += c;
      list.push({ rot, w: r.w, h: r.h, solid: rowRuns(r.mask, r.w, r.h), probe: rowRuns(d.mask, d.w, d.h), area });
    }
    variants.set(sh.id, list);
  }

  // De la pieza más grande a la más chica (por área o por lado mayor), o intercalando diseños.
  const sorted = shapes
    .filter((s) => s.qty > 0)
    .map((s) => ({ s, area: variants.get(s.id)![0].area, side: Math.max(s.w, s.h) }))
    .sort((a, b) => (order === 'side' ? b.side - a.side || b.area - a.area : b.area - a.area || b.side - a.side));
  const queue: string[] = [];
  if (order === 'mixed') {
    // Una de cada diseño por vuelta: las hojas quedan surtidas y los huecos se llenan con piezas distintas.
    const left = sorted.map(({ s }) => ({ id: s.id, n: s.qty }));
    while (left.some((l) => l.n > 0)) for (const l of left) if (l.n > 0) queue.push(l.id), l.n--;
  } else {
    for (const { s } of sorted) for (let i = 0; i < s.qty; i++) queue.push(s.id);
  }

  const sheets: Sheet[] = [];
  const placements: Placement[] = [];
  const tooBig = new Set<string>();

  for (const id of queue) {
    if (tooBig.has(id)) continue;
    let placed = false;
    for (let si = 0; si <= sheets.length && !placed; si++) {
      if (si === sheets.length) sheets.push(new Sheet(o.sheetW, o.sheetH));
      const s = sheets[si];
      // El giro que deja la pieza más arriba (y, a igualdad, más a la izquierda).
      let best: { v: Variant; x: number; y: number } | null = null;
      for (const v of variants.get(id)!) {
        const p = firstFit(s, v, o, `${id}:${v.rot}`);
        if (p && (!best || p.y + v.h < best.y + best.v.h || (p.y + v.h === best.y + best.v.h && p.x < best.x))) best = { v, ...p };
      }
      if (best) {
        s.fill(best.x, best.y, best.v);
        placements.push({ id, sheet: si, x: best.x, y: best.y, rot: best.v.rot, w: best.v.w, h: best.v.h });
        placed = true;
      } else if (s.used === 0) {
        // Ni en una hoja vacía: es más grande que el área útil.
        tooBig.add(id);
        sheets.pop();
        break;
      }
    }
  }

  const usable = Math.max(1, (o.sheetW - 2 * o.margin) * (o.sheetH - 2 * o.margin));
  return { placements, sheets: sheets.length, tooBig: [...tooBig], usage: sheets.map((s) => s.used / usable) };
}

/**
 * Prueba varios órdenes y se queda con el mejor: menos hojas y, a igualdad, la última hoja
 * más vacía (o sea, las primeras más llenas).
 */
export function nestBest(shapes: NestShape[], o: NestOptions): NestResult {
  let best: NestResult | null = null;
  for (const order of ['area', 'side', 'mixed'] as NestOrder[]) {
    const r = nest(shapes, o, order);
    const placed = (x: NestResult) => x.placements.length;
    const last = (x: NestResult) => x.usage[x.usage.length - 1] ?? 0;
    if (
      !best ||
      placed(r) > placed(best) ||
      (placed(r) === placed(best) && (r.sheets < best.sheets || (r.sheets === best.sheets && last(r) < last(best))))
    )
      best = r;
  }
  return best!;
}

/**
 * Reparte parejo las piezas de la última hoja: busca la separación más grande con la que siguen
 * entrando todas en esa hoja y después centra el conjunto en el área útil. Las hojas anteriores
 * (llenas) no se tocan.
 */
export function spreadLastSheet(shapes: NestShape[], o: NestOptions, res: NestResult): NestResult {
  if (!res.sheets) return res;
  const last = res.sheets - 1;
  const mine = res.placements.filter((p) => p.sheet === last);
  if (!mine.length) return res;
  const count = new Map<string, number>();
  for (const p of mine) count.set(p.id, (count.get(p.id) ?? 0) + 1);
  const subset = shapes.filter((s) => count.has(s.id)).map((s) => ({ ...s, qty: count.get(s.id)! }));

  const usableW = o.sheetW - 2 * o.margin;
  const usableH = o.sheetH - 2 * o.margin;
  let best: Placement[] = mine.map((p) => ({ ...p, sheet: 0 }));
  let lo = o.gap;
  let hi = Math.max(o.gap + 1, Math.floor(Math.min(usableW, usableH) / 2));
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    const r = nestBest(subset, { ...o, gap: mid });
    if (r.sheets === 1 && r.placements.length === mine.length) (lo = mid), (best = r.placements);
    else hi = mid;
  }

  // Centrar el conjunto en el área útil.
  const x0 = Math.min(...best.map((p) => p.x)), x1 = Math.max(...best.map((p) => p.x + p.w));
  const y0 = Math.min(...best.map((p) => p.y)), y1 = Math.max(...best.map((p) => p.y + p.h));
  const dx = o.margin + Math.floor((usableW - (x1 - x0)) / 2) - x0;
  const dy = o.margin + Math.floor((usableH - (y1 - y0)) / 2) - y0;
  const moved = best.map((p) => ({ ...p, sheet: last, x: p.x + dx, y: p.y + dy }));
  return { ...res, placements: [...res.placements.filter((p) => p.sheet !== last), ...moved] };
}
