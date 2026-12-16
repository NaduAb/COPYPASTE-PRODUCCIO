// Upscale con IA: la imagen se procesa por pedazos (tiles) para no quedarse sin memoria.
// Cada pedazo se manda al modelo con un borde extra (pad) que después se descarta, así no se notan las uniones.
// Funciones puras: las usa el worker y se prueban sin navegador.

export interface Tile {
  /** Parte que aporta este pedazo al resultado (en píxeles de la imagen original). */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Lo que se manda al modelo: la parte + el borde extra, recortado a la imagen. */
  px: number;
  py: number;
  pw: number;
  ph: number;
}

export function tileGrid(W: number, H: number, size: number, pad: number): Tile[] {
  const tiles: Tile[] = [];
  for (let y = 0; y < H; y += size) {
    for (let x = 0; x < W; x += size) {
      const w = Math.min(size, W - x);
      const h = Math.min(size, H - y);
      const px = Math.max(0, x - pad);
      const py = Math.max(0, y - pad);
      const pw = Math.min(W, x + w + pad) - px;
      const ph = Math.min(H, y + h + pad) - py;
      tiles.push({ x, y, w, h, px, py, pw, ph });
    }
  }
  return tiles;
}

/** RGBA (Uint8) → tensor plano [3, ph, pw] en 0–1, de la zona con borde del pedazo. */
export function toPlanar(rgba: Uint8ClampedArray, W: number, t: Tile): Float32Array {
  const n = t.pw * t.ph;
  const out = new Float32Array(3 * n);
  for (let j = 0; j < t.ph; j++) {
    let s = ((t.py + j) * W + t.px) * 4;
    let d = j * t.pw;
    for (let i = 0; i < t.pw; i++, s += 4, d++) {
      out[d] = rgba[s] / 255;
      out[n + d] = rgba[s + 1] / 255;
      out[2 * n + d] = rgba[s + 2] / 255;
    }
  }
  return out;
}

/**
 * Copia la salida del modelo (x4, plana) al resultado, solo la parte del pedazo (sin el borde).
 * Con `outScale` 2 promedia cada bloque de 2×2 (el modelo siempre agranda x4).
 * Con `soloAlfa`, la salida del modelo es la transparencia (pasada como gris) y se escribe solo en el canal alfa.
 */
export function placeTile(out: Uint8ClampedArray, outW: number, model: Float32Array, t: Tile, outScale: 2 | 4, soloAlfa = false) {
  const MW = t.pw * 4;
  const n = MW * t.ph * 4;
  const f = 4 / outScale; // píxeles del modelo por píxel de salida (1 o 2)
  const ox0 = (t.x - t.px) * 4; // dónde empieza la parte útil dentro de la salida del modelo
  const oy0 = (t.y - t.py) * 4;
  const ow = t.w * outScale;
  const oh = t.h * outScale;
  const k = 255 / (f * f);
  for (let j = 0; j < oh; j++) {
    let d = ((t.y * outScale + j) * outW + t.x * outScale) * 4;
    for (let i = 0; i < ow; i++, d += 4) {
      let r = 0, g = 0, b = 0;
      for (let dy = 0; dy < f; dy++) {
        const row = (oy0 + j * f + dy) * MW + ox0 + i * f;
        for (let dx = 0; dx < f; dx++) {
          const s = row + dx;
          r += model[s];
          g += model[n + s];
          b += model[2 * n + s];
        }
      }
      if (soloAlfa) {
        out[d + 3] = ((r + g + b) / 3) * k;
        continue;
      }
      out[d] = r * k; // Uint8ClampedArray redondea y recorta a 0–255
      out[d + 1] = g * k;
      out[d + 2] = b * k;
      out[d + 3] = 255;
    }
  }
}

/** true si algún píxel no es opaco. */
export function hasAlpha(rgba: Uint8ClampedArray): boolean {
  for (let i = 3; i < rgba.length; i += 4) if (rgba[i] < 255) return true;
  return false;
}

/**
 * En los píxeles transparentes el color no existe (suele venir negro) y la IA lo "ve" y
 * ensucia los bordes. Se rellena con el color de los vecinos visibles, hacia afuera, unas cuantas vueltas;
 * lo que queda lejos se pinta con el color promedio. Modifica `rgba` (el alfa no se toca).
 */
export function bleedTransparent(rgba: Uint8ClampedArray, W: number, H: number, passes = 24) {
  const N = W * H;
  const filled = new Uint8Array(N);
  let frontier: number[] = [];
  let sr = 0, sg = 0, sb = 0, cnt = 0;
  for (let p = 0; p < N; p++) {
    if (rgba[p * 4 + 3] > 0) {
      filled[p] = 1;
      sr += rgba[p * 4];
      sg += rgba[p * 4 + 1];
      sb += rgba[p * 4 + 2];
      cnt++;
    }
  }
  if (cnt === N) return;
  for (let p = 0; p < N; p++) {
    if (filled[p]) continue;
    const x = p % W, y = (p - x) / W;
    if ((x > 0 && filled[p - 1]) || (x < W - 1 && filled[p + 1]) || (y > 0 && filled[p - W]) || (y < H - 1 && filled[p + W])) frontier.push(p);
  }
  for (let pass = 0; pass < passes && frontier.length; pass++) {
    const done: number[] = [];
    for (const p of frontier) {
      const x = p % W, y = (p - x) / W;
      let r = 0, g = 0, b = 0, c = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx, yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
          const q = yy * W + xx;
          if (!filled[q]) continue;
          r += rgba[q * 4];
          g += rgba[q * 4 + 1];
          b += rgba[q * 4 + 2];
          c++;
        }
      }
      if (c) {
        rgba[p * 4] = r / c;
        rgba[p * 4 + 1] = g / c;
        rgba[p * 4 + 2] = b / c;
        done.push(p);
      }
    }
    for (const p of done) filled[p] = 1;
    const next = new Set<number>();
    for (const p of done) {
      const x = p % W, y = (p - x) / W;
      if (x > 0 && !filled[p - 1]) next.add(p - 1);
      if (x < W - 1 && !filled[p + 1]) next.add(p + 1);
      if (y > 0 && !filled[p - W]) next.add(p - W);
      if (y < H - 1 && !filled[p + W]) next.add(p + W);
    }
    frontier = [...next];
  }
  const mr = cnt ? sr / cnt : 255, mg = cnt ? sg / cnt : 255, mb = cnt ? sb / cnt : 255;
  for (let p = 0; p < N; p++) {
    if (filled[p]) continue;
    rgba[p * 4] = mr;
    rgba[p * 4 + 1] = mg;
    rgba[p * 4 + 2] = mb;
  }
}

/** Hasta qué medida se imprime bien (cm) a una resolución dada. */
export function printSizeCm(px: number, dpi = 300): number {
  return (px / dpi) * 2.54;
}

/** Límite de píxeles del resultado: en celulares, menos (se quedan sin memoria). */
export function maxOutputPixels(mobile: boolean): number {
  return mobile ? 16e6 : 64e6;
}
