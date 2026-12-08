// Encuadre manual de una foto dentro de su ventana (ej.: polaroid): zoom, desplazamiento y giro.
// La foto siempre cubre la ventana entera: el zoom mínimo es el que la llena con ese giro,
// y el desplazamiento se limita para que no queden huecos.
import { Matrix, compose, scale, translate } from './affine';
import type { Rect } from './units';

export interface PhotoAdjust {
  /** Giro en grados, sentido antihorario visual (como rotateVisual). */
  rot: number;
  /** 1 = la foto justo llena la ventana; más grande = más cerca. */
  zoom: number;
  /** Desplazamiento del centro de la foto, en fracciones del ancho y alto de la ventana. */
  dx: number;
  dy: number;
}

export const NO_ADJUST: PhotoAdjust = { rot: 0, zoom: 1, dx: 0, dy: 0 };

export const isIdentity = (a: PhotoAdjust) => a.rot % 360 === 0 && a.zoom === 1 && a.dx === 0 && a.dy === 0;

const rad = (deg: number) => (deg * Math.PI) / 180;

/** Giro de cualquier ángulo con la misma convención que rotateVisual (Y hacia abajo). */
export function rotateAngle(deg: number): Matrix {
  const c = Math.cos(rad(deg));
  const s = Math.sin(rad(deg));
  // Redondeo para que 90°, 180°… den exacto.
  const r = (v: number) => (Math.abs(v) < 1e-12 ? 0 : v);
  return [r(c), r(-s), r(s), r(c), 0, 0];
}

/** Escala mínima para que una foto (sw × sh) girada `deg` cubra una ventana W × H. */
export function coverScale(sw: number, sh: number, W: number, H: number, deg: number): number {
  const c = Math.abs(Math.cos(rad(deg)));
  const s = Math.abs(Math.sin(rad(deg)));
  return Math.max((W * c + H * s) / sw, (W * s + H * c) / sh);
}

/**
 * Matriz que lleva la foto (src, en sus unidades) a la ventana `target` del pliego.
 * `baseRot`: giro que ya trae la celda (0/90/180/270). `offset`: desplazamiento ya llevado al pliego (mm).
 */
export function adjustMatrix(src: Rect, target: Rect, baseRot: number, adj: PhotoAdjust, offset: { x: number; y: number }): Matrix {
  const deg = baseRot + adj.rot;
  const k = coverScale(src.w, src.h, target.w, target.h, deg) * Math.max(1, adj.zoom);
  return compose(
    translate(target.x + target.w / 2 + offset.x, target.y + target.h / 2 + offset.y),
    compose(rotateAngle(deg), compose(scale(k, k), translate(-(src.x + src.w / 2), -(src.y + src.h / 2)))),
  );
}

/** ¿La foto (sw × sh) con este ajuste cubre la ventana W × H? */
export function covers(sw: number, sh: number, W: number, H: number, adj: PhotoAdjust): boolean {
  const k = coverScale(sw, sh, W, H, adj.rot) * Math.max(1, adj.zoom);
  const ox = adj.dx * W, oy = adj.dy * H;
  const c = Math.cos(rad(adj.rot)), s = Math.sin(rad(adj.rot));
  const hw = (k * sw) / 2 + 1e-6, hh = (k * sh) / 2 + 1e-6;
  for (const [px, py] of [[-W / 2, -H / 2], [W / 2, -H / 2], [W / 2, H / 2], [-W / 2, H / 2]]) {
    // Esquina de la ventana llevada a las coordenadas de la foto (inversa del giro).
    const X = px - ox, Y = py - oy;
    const u = c * X - s * Y;
    const v = s * X + c * Y;
    if (Math.abs(u) > hw || Math.abs(v) > hh) return false;
  }
  return true;
}

/**
 * Frena el desplazamiento para que la foto vuelva a cubrir la ventana.
 * Cada eje se frena por separado (la foto se desliza por el borde en vez de volver al centro).
 * `from`: último encuadre bueno (ej.: donde estaba la foto antes de arrastrar).
 */
export function clampAdjust(sw: number, sh: number, W: number, H: number, adj: PhotoAdjust, from?: { dx: number; dy: number }): PhotoAdjust {
  const a = { ...adj, zoom: Math.max(1, adj.zoom) };
  if (covers(sw, sh, W, H, a)) return a;
  const ok = (dx: number, dy: number) => covers(sw, sh, W, H, { ...a, dx, dy });
  // Punto de partida que cubre: el anterior si sigue sirviendo con este zoom y giro, si no el centro.
  let x = from && ok(from.dx, from.dy) ? from.dx : 0;
  let y = from && ok(from.dx, from.dy) ? from.dy : 0;
  // Lo más lejos que se llega yendo de v0 a v1 sin dejar huecos.
  const reach = (v0: number, v1: number, test: (v: number) => boolean) => {
    if (test(v1)) return v1;
    let lo = 0, hi = 1;
    for (let i = 0; i < 30; i++) {
      const t = (lo + hi) / 2;
      if (test(v0 + (v1 - v0) * t)) lo = t;
      else hi = t;
    }
    return v0 + (v1 - v0) * lo;
  };
  for (let pass = 0; pass < 3; pass++) {
    x = reach(x, a.dx, (v) => ok(v, y));
    y = reach(y, a.dy, (v) => ok(x, v));
  }
  return { ...a, dx: x, dy: y };
}
