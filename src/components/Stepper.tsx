// Control −/+ con campo editable.
// Mientras se escribe se respeta lo tecleado (ej.: para poner 47 primero hay que pasar por 4);
// recién al salir del campo o con Enter se lleva al mínimo o al máximo si hace falta.
import { useState } from 'react';

interface Props {
  value: number;
  onChange: (v: number) => void;
  step?: number;
  min?: number;
  max?: number;
  unit?: string;
  label: string;
}

const parse = (s: string) => parseFloat(s.replace(',', '.'));

export function Stepper({ value, onChange, step = 1, min = 0, max = 9999, unit, label }: Props) {
  const clamp = (v: number) => Math.min(max, Math.max(min, Math.round(v / step) * step));
  const limit = (v: number) => Math.min(max, Math.max(min, v));
  // Texto que se está escribiendo; null = se muestra el valor.
  const [draft, setDraft] = useState<string | null>(null);

  function commit() {
    if (draft === null) return;
    const v = parse(draft);
    if (!Number.isNaN(v) && limit(v) !== value) onChange(limit(v));
    setDraft(null);
  }

  return (
    <div className="stepper" role="group" aria-label={label}>
      <button type="button" aria-label={`Restar ${label}`} disabled={value <= min} onClick={() => onChange(clamp(value - step))}>
        −
      </button>
      <input
        type="text"
        inputMode="decimal"
        aria-label={label}
        value={draft ?? String(value).replace('.', ',')}
        onFocus={(e) => e.target.select()}
        onChange={(e) => {
          const text = e.target.value;
          setDraft(text);
          // Si lo escrito ya es un valor válido, se aplica enseguida (la vista previa acompaña).
          const v = parse(text);
          if (!Number.isNaN(v) && v >= min && v <= max) onChange(v);
        }}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
          else if (e.key === 'Escape') setDraft(null);
          else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            setDraft(null);
            onChange(clamp(value + (e.key === 'ArrowUp' ? step : -step)));
          }
        }}
      />
      {unit && <span className="unit">{unit}</span>}
      <button type="button" aria-label={`Sumar ${label}`} disabled={value >= max} onClick={() => onChange(clamp(value + step))}>
        +
      </button>
    </div>
  );
}
