import { PRODUCTS } from '../products';

export type Route = { kind: 'product'; id: string } | { kind: 'cola' } | { kind: 'plantillas' } | { kind: 'papeles' } | { kind: 'disenos' };

interface Props {
  route: Route;
  onNavigate: (r: Route) => void;
}

export function Sidebar({ route, onNavigate }: Props) {
  const isActive = (r: Route) =>
    r.kind === route.kind && (r.kind !== 'product' || (route.kind === 'product' && route.id === r.id));
  const item = (r: Route, label: string) => (
    <button
      key={label}
      className={`nav-item${isActive(r) ? ' active' : ''}`}
      aria-current={isActive(r) ? 'page' : undefined}
      onClick={() => onNavigate(r)}
    >
      <span className="dot" aria-hidden="true" />
      {label}
    </button>
  );
  return (
    <nav className="sidebar" aria-label="Menú principal">
      <div className="brand">
        Copy-Paste
        <small>Producción</small>
      </div>
      <div className="brand-bar" />
      <div className="nav-label">Productos</div>
      {PRODUCTS.map((p) => item({ kind: 'product', id: p.id }, p.name))}
      <div className="spacer" />
      <div className="nav-label">Taller</div>
      {item({ kind: 'cola' }, 'Cola de impresión')}
      {item({ kind: 'disenos' }, 'Diseños')}
      {item({ kind: 'plantillas' }, 'Plantillas guardadas')}
      {item({ kind: 'papeles' }, 'Papeles y costos')}
    </nav>
  );
}
