import type { Plan } from '../lib/plan';

const pct = (n: number) => `${Math.round(n * 100)}%`;

export function StatsBar({ plan }: { plan: Plan }) {
  const l = plan.layout;
  const fits = plan.ok;
  const stats = l.roll
    ? [
        { label: 'Por fila', value: fits ? l.cols : '—', sub: fits ? (l.rotated ? 'girado 90°' : 'sin girar') : '' },
        { label: 'Metros de rollo', value: fits ? l.meters.toFixed(2).replace('.', ',') : '—', sub: fits ? `${Math.round(l.sheetH)} mm de largo` : '' },
        { label: 'Aprovechamiento', value: fits ? pct(l.utilization) : '—', sub: 'del papel' },
        { label: 'Lugares libres', value: fits ? l.leftover : '—', sub: 'en la última fila' },
      ]
    : [
        { label: 'Por pliego', value: fits ? l.perSheet : '—', sub: fits ? `${l.cols} × ${l.rows}${l.rotated ? ' · girado' : ''}` : '' },
        { label: 'Pliegos necesarios', value: fits ? l.sheets : '—', sub: fits ? `para ${plan.units} u.${plan.sides.length > 1 ? ' · doble faz' : ''}` : '' },
        { label: 'Aprovechamiento', value: fits ? pct(l.utilization) : '—', sub: 'del papel' },
        { label: 'Sobrantes', value: fits ? l.leftover : '—', sub: 'en el último pliego' },
      ];
  return (
    <div className="stats" role="list" aria-label="Indicadores">
      {stats.map((s) => (
        <div className="stat" role="listitem" key={s.label}>
          <div className="stat-label">{s.label}</div>
          <div className="stat-value">{s.value}</div>
          <div className="stat-sub">{s.sub}</div>
        </div>
      ))}
    </div>
  );
}
