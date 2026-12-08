// Vista del pliego a escala (SVG en mm). Dibuja exactamente el mismo plan que el PDF.
import { useId } from 'react';
import type { Matrix } from '../lib/affine';
import { cutPath } from '../lib/contour';
import type { SheetPlan } from '../lib/plan';
import type { PageInfo } from '../lib/pageinfo';

interface Props {
  sheet: SheetPlan;
  pages: PageInfo[];
  thumbs: string[];
  bleed: number;
}

const mat = (m: Matrix) => `matrix(${m.join(' ')})`;

export function SheetPreview({ sheet, pages, thumbs, bleed }: Props) {
  const uid = useId().replace(/:/g, '');
  const isRoll = sheet.h > 600 && sheet.w === 610;
  return (
    <svg
      className="sheet-svg"
      viewBox={`0 0 ${sheet.w} ${sheet.h}`}
      style={{ width: isRoll ? 'min(100%, 520px)' : undefined, aspectRatio: `${sheet.w} / ${sheet.h}` }}
      role="img"
      aria-label={`Vista del pliego: ${sheet.cells.length} unidades en ${Math.round(sheet.w)} × ${Math.round(sheet.h)} mm`}
    >
      <rect x={0} y={0} width={sheet.w} height={sheet.h} fill="#fff" />

      {/* Sangrado */}
      {bleed > 0 && sheet.cells.map((c, i) => <rect key={`b${i}`} x={c.x} y={c.y} width={c.w} height={c.h} fill="#F9CCE3" />)}

      {/* Diseños */}
      {sheet.placements.map((p, i) => {
        const page = pages[p.page];
        const href = thumbs[p.page];
        if (!page || !href) return null;
        const id = `${uid}c${i}`;
        return (
          <g key={`p${i}`}>
            <clipPath id={id}>
              <rect x={p.clip.x} y={p.clip.y} width={p.clip.w} height={p.clip.h} />
            </clipPath>
            <g clipPath={`url(#${id})`}>
              {[...p.mirrors, p.matrix].map((m, j) => (
                <image key={j} href={href} x={0} y={0} width={page.w} height={page.h} preserveAspectRatio="none" transform={mat(m)} />
              ))}
            </g>
            {p.frame && <rect x={p.frame.x} y={p.frame.y} width={p.frame.w} height={p.frame.h} fill="none" stroke="#bbb" strokeWidth={0.3} />}
          </g>
        );
      })}

      {/* Corte final */}
      {sheet.cuts.length === 0 &&
        sheet.cells.map((c, i) => (
          <rect key={`t${i}`} x={c.trim.x} y={c.trim.y} width={c.trim.w} height={c.trim.h} fill="none" stroke="#00AEEF" strokeWidth={1} vectorEffect="non-scaling-stroke" />
        ))}

      {/* Contorno de corte (stickers) */}
      {sheet.cuts.map((c, i) => (
        <path key={`k${i}`} d={cutPath(c)} fill="none" stroke="#D9007E" strokeWidth={1.5} strokeDasharray="4 3" vectorEffect="non-scaling-stroke" />
      ))}

      {/* Marcas */}
      {sheet.cropLines.map((l, i) => (
        <line key={`m${i}`} x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} stroke="#111" strokeOpacity={sheet.markOpacity ?? 1} strokeWidth={1} vectorEffect="non-scaling-stroke" />
      ))}
      {sheet.regMarks.map((r, i) => (
        <rect key={`r${i}`} x={r.x} y={r.y} width={r.w} height={r.h} fill="#111" />
      ))}
    </svg>
  );
}
