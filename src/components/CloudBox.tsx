// Pie del menú: cuenta, estado de la nube y botón para salir.
import { supabase } from '../lib/cloud/client';
import { requestSync } from '../lib/cloud/sync';
import { useSyncState } from '../lib/cloud/useCloud';

export function CloudBox({ email }: { email: string }) {
  const s = useSyncState();
  const label =
    s.status === 'syncing'
      ? s.pending > 0
        ? `Subiendo ${s.pending}…`
        : 'Sincronizando…'
      : s.status === 'offline'
        ? s.pending > 0
          ? `Sin conexión: ${s.pending} para subir`
          : 'Sin conexión'
        : s.status === 'error'
          ? 'Error al sincronizar'
          : 'Nube al día';
  return (
    <div className="cloud-box">
      <div className="cloud-row">
        <span className={`cloud-status ${s.status}`} role="status">
          <i aria-hidden="true" />
          {label}
        </span>
        {(s.status === 'error' || s.status === 'offline') && (
          <button className="btn btn-sm" onClick={() => void requestSync({ pull: true })}>
            Reintentar
          </button>
        )}
      </div>
      {s.status === 'error' && s.message && <span className="cloud-msg">{s.message}</span>}
      <div className="cloud-row">
        <span className="cloud-user" title={email}>
          {email}
        </span>
        <button className="btn btn-sm" onClick={() => void supabase?.auth.signOut()}>
          Salir
        </button>
      </div>
    </div>
  );
}
