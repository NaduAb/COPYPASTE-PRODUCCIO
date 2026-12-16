import { PRODUCTS } from '../products';
import { CloudBox } from './CloudBox';

export type Route =
  | { kind: 'product'; id: string }
  | { kind: 'stickers-mix' }
  | { kind: 'cola' }
  | { kind: 'plantillas' }
  | { kind: 'papeles' }
  | { kind: 'costos' }
  | { kind: 'mejorar' }
  | { kind: 'disenos' };

interface Props {
  route: Route;
  onNavigate: (r: Route) => void;
  /** Cuenta con la que se entró (si hay nube). */
  email?: string;
}

export function Sidebar({ route, onNavigate, email }: Props) {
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
      {PRODUCTS.flatMap((p) => [
        item({ kind: 'product', id: p.id }, p.name),
        // Los stickers surtidos (varios diseños, para AnyCut) van al lado de Stickers.
        ...(p.id === 'stickers' ? [item({ kind: 'stickers-mix' }, 'Stickers surtidos')] : []),
      ])}
      <div className="spacer" />
      <div className="nav-label">Taller</div>
      {item({ kind: 'cola' }, 'Cola de impresión')}
      {item({ kind: 'mejorar' }, 'Mejorar imagen')}
      {item({ kind: 'costos' }, 'Costos')}
      <div className="spacer" />
      <div className="nav-label">Configuración</div>
      {item({ kind: 'disenos' }, 'Diseños')}
      {item({ kind: 'plantillas' }, 'Plantillas guardadas')}
      {item({ kind: 'papeles' }, 'Papeles y costos')}
      {email && <CloudBox email={email} />}
    </nav>
  );
}
