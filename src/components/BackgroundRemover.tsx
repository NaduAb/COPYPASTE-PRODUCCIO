// Quitar el fondo (liso o cuadriculado) del archivo subido (ej.: un JPG con fondo blanco), con sensibilidad y deshacer.
import { useEffect, useState } from 'react';
import { hasTransparency } from '../lib/image/background';
import { Stepper } from './Stepper';

interface Props {
  /** Archivo que se está usando ahora (el original o el ya sin fondo). */
  file: File;
  /** Sensibilidad aplicada, si ya se quitó el fondo. */
  appliedTol: number | null;
  busy: boolean;
  onApply: (tolerance: number) => void;
  onUndo: () => void;
}

export const DEFAULT_BG_TOL = 25;

export function BackgroundRemover({ file, appliedTol, busy, onApply, onUndo }: Props) {
  const [transparent, setTransparent] = useState<boolean | null>(null);
  const active = appliedTol !== null;

  useEffect(() => {
    if (active) return;
    let cancelled = false;
    setTransparent(null);
    hasTransparency(file).then(
      (t) => !cancelled && setTransparent(t),
      () => !cancelled && setTransparent(false),
    );
    return () => {
      cancelled = true;
    };
  }, [file, active]);

  return (
    <section className="card" aria-labelledby="fondo-h">
      <h2 id="fondo-h">Fondo</h2>
      {active ? (
        <>
          <p className="hint" style={{ marginTop: 0 }}>
            Fondo quitado. Si queda un halo, subí la sensibilidad; si se come parte del dibujo, bajala.
          </p>
          <div className="settings-row">
            <span className="label">Sensibilidad</span>
            <Stepper label="sensibilidad del borrador" step={5} min={0} max={100} value={appliedTol} onChange={(v) => onApply(v)} />
          </div>
          <div className="actions" style={{ marginTop: 10 }}>
            <button className="btn btn-ghost btn-sm" disabled={busy} onClick={onUndo}>
              Deshacer
            </button>
            {busy && <span className="hint">Quitando el fondo…</span>}
          </div>
        </>
      ) : transparent ? (
        <p className="hint" style={{ margin: 0 }}>
          El archivo ya tiene fondo transparente.
        </p>
      ) : (
        <>
          <p className="hint" style={{ marginTop: 0 }}>
            Para fondos blancos, de un solo color o cuadriculados gris y blanco: se borra desde los bordes hasta el dibujo. Lo de adentro del dibujo no se toca.
          </p>
          <button className="btn btn-ghost" disabled={busy || transparent === null} onClick={() => onApply(DEFAULT_BG_TOL)}>
            {busy ? 'Quitando el fondo…' : 'Quitar fondo'}
          </button>
        </>
      )}
    </section>
  );
}
