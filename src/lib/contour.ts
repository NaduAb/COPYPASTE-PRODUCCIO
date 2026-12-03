// Contorno de corte para el plotter (fase 1: a partir de la forma elegida).
// Mismas posiciones que el PDF del pliego, más las marcas de registro.
import type { CutShape, SheetPlan } from './plan';

const f = (n: number) => +n.toFixed(3);

/** Trazado SVG (en mm) de una forma de corte. */
export function cutPath(c: CutShape): string {
  const { x, y, w, h } = c.rect;
  if (c.shape === 'circle') {
    const rx = w / 2;
    const ry = h / 2;
    const cx = x + rx;
    return `M ${f(cx - rx)} ${f(y + ry)} A ${f(rx)} ${f(ry)} 0 1 0 ${f(cx + rx)} ${f(y + ry)} A ${f(rx)} ${f(ry)} 0 1 0 ${f(cx - rx)} ${f(y + ry)} Z`;
  }
  const r = c.shape === 'round' ? Math.min(c.radius, w / 2, h / 2) : 0;
  if (r <= 0) return `M ${f(x)} ${f(y)} H ${f(x + w)} V ${f(y + h)} H ${f(x)} Z`;
  return [
    `M ${f(x + r)} ${f(y)}`,
    `H ${f(x + w - r)}`,
    `A ${f(r)} ${f(r)} 0 0 1 ${f(x + w)} ${f(y + r)}`,
    `V ${f(y + h - r)}`,
    `A ${f(r)} ${f(r)} 0 0 1 ${f(x + w - r)} ${f(y + h)}`,
    `H ${f(x + r)}`,
    `A ${f(r)} ${f(r)} 0 0 1 ${f(x)} ${f(y + h - r)}`,
    `V ${f(y + r)}`,
    `A ${f(r)} ${f(r)} 0 0 1 ${f(x + r)} ${f(y)}`,
    'Z',
  ].join(' ');
}

/** SVG en milímetros reales, listo para abrir en el software del plotter. */
export function contourSvg(sheet: SheetPlan): string {
  const paths = sheet.cuts.map((c) => `    <path d="${cutPath(c)}"/>`).join('\n');
  const regs = sheet.regMarks
    .map((r) => `    <rect x="${f(r.x)}" y="${f(r.y)}" width="${f(r.w)}" height="${f(r.h)}"/>`)
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${f(sheet.w)}mm" height="${f(sheet.h)}mm" viewBox="0 0 ${f(sheet.w)} ${f(sheet.h)}">
  <g id="CutContour" fill="none" stroke="#000000" stroke-width="0.1">
${paths}
  </g>
  <g id="Registro" fill="#000000" stroke="none">
${regs}
  </g>
</svg>
`;
}
