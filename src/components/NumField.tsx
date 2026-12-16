import { useState } from 'react';

/** Lee un número escrito a mano: acepta "1.234,5", "1234,5" y "1234.5". */
export function parseNum(s: string): number {
  const t = s.trim().replace(/\s|\$/g, '');
  const n = t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t;
  return parseFloat(n);
}

/** Campo numérico: deja escribir tranquilo y guarda al salir del campo o con Enter. Vacío = sin dato. */
export function NumField({
  value,
  onChange,
  label,
  suffix,
}: {
  value: number | undefined;
  onChange: (v: number | undefined) => void;
  label: string;
  suffix?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    if (draft.trim() === '') {
      if (value !== undefined) onChange(undefined);
    } else {
      const v = parseNum(draft);
      if (!Number.isNaN(v) && v >= 0 && v !== value) onChange(v);
    }
    setDraft(null);
  };
  return (
    <span className="num-field">
      <input
        type="text"
        inputMode="decimal"
        aria-label={label}
        value={draft ?? (value === undefined ? '' : String(value).replace('.', ','))}
        placeholder="—"
        onFocus={(e) => e.target.select()}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
          if (e.key === 'Escape') setDraft(null);
        }}
      />
      {suffix && <span className="unit">{suffix}</span>}
    </span>
  );
}
