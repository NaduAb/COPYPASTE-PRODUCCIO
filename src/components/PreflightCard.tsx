import type { PreflightResult } from '../lib/preflight';
import type { BleedFix } from '../lib/plan';

interface Props {
  result: PreflightResult | null;
  bleedFix: BleedFix;
  /** Si no está, no se ofrece agregar demasía. */
  onBleedFix?: (f: BleedFix) => void;
}

const SYMBOL = { ok: '✓', warn: '!', pending: '…' } as const;

export function PreflightCard({ result, bleedFix, onBleedFix }: Props) {
  const pending = result?.checks.some((c) => c.status === 'pending');
  const status = !result ? null : result.status === 'warn' ? 'warn' : pending ? 'pending' : 'ok';
  return (
    <section className="card" aria-labelledby="pf-h">
      <h2 id="pf-h">
        Control previo
        {status && (
          <span className={`badge ${status}`}>{status === 'warn' ? 'Revisar' : status === 'pending' ? 'Analizando' : 'OK'}</span>
        )}
      </h2>
      {!result ? (
        <p className="hint" style={{ margin: 0 }}>Subí un archivo para controlarlo.</p>
      ) : (
        <ul className="checks">
          {result.checks.map((c) => (
            <li key={c.id} className={`check ${c.status}`}>
              <span className="mark" aria-hidden="true">{SYMBOL[c.status]}</span>
              <div>
                <div className="check-title">
                  {c.title}
                  <span className="sr-only"> — {c.status === 'ok' ? 'bien' : c.status === 'warn' ? 'revisar' : 'analizando'}</span>
                </div>
                <div className="check-detail">{c.detail}</div>
                {c.action === 'bleed' && onBleedFix && (
                  <div className="check-actions" role="group" aria-label="Qué hacer con el sangrado">
                    {(
                      [
                        ['scale', 'Escalar levemente'],
                        ['mirror', 'Espejar bordes'],
                        ['none', 'Dejar así'],
                      ] as [BleedFix, string][]
                    ).map(([v, l]) => (
                      <button key={v} className="pill btn-sm" aria-pressed={bleedFix === v} onClick={() => onBleedFix(v)}>
                        {l}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
