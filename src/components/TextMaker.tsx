// Arma una imagen (PNG de alta resolución) a partir de un texto, para usarla como pie.
import { useState } from 'react';

export const TEXT_FONTS = [
  { family: 'Dancing Script', label: 'Manuscrita' },
  { family: 'Great Vibes', label: 'Caligráfica' },
  { family: 'Pacifico', label: 'Redondeada' },
  { family: 'Nunito', label: 'Simple' },
];

const COLORS = [
  { value: '#111111', label: 'Negro' },
  { value: '#C8102E', label: 'Rojo' },
  { value: '#1B7A3E', label: 'Verde' },
  { value: '#D9007E', label: 'Magenta' },
  { value: '#B8860B', label: 'Dorado' },
];

/** Tamaño de la imagen: 60 × 15 mm a 600 ppp aprox. */
const W = 1420;
const H = 355;

export async function renderTextPng(text: string, family: string, color: string): Promise<File> {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 3);
  await document.fonts.load(`700 100px "${family}"`);
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d')!;
  g.fillStyle = color;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  // Tamaño de letra: el más grande que entra a lo ancho y a lo alto.
  // Interlineado apretado (las letras manuscritas tienen trazos largos que se acomodan bien).
  const LEADING = 0.98;
  let size = Math.floor((H * 0.98) / (lines.length * LEADING));
  const fits = () => {
    g.font = `700 ${size}px "${family}"`;
    return lines.every((l) => g.measureText(l).width <= W * 0.96);
  };
  while (size > 10 && !fits()) size -= 4;
  const lineH = size * LEADING;
  const y0 = H / 2 - ((lines.length - 1) * lineH) / 2;
  lines.forEach((l, i) => g.fillText(l, W / 2, y0 + i * lineH));
  const blob = await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('No se pudo crear la imagen'))), 'image/png'));
  return new File([blob], `pie-${lines.join('-').slice(0, 30)}.png`, { type: 'image/png' });
}

interface Props {
  onCreate: (file: File) => void;
}

export function TextMaker({ onCreate }: Props) {
  const [text, setText] = useState('');
  const [family, setFamily] = useState(TEXT_FONTS[0].family);
  const [color, setColor] = useState(COLORS[0].value);
  const [busy, setBusy] = useState(false);

  async function create() {
    if (!text.trim()) return;
    setBusy(true);
    try {
      onCreate(await renderTextPng(text, family, color));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="text-maker">
      <label className="label" htmlFor="pie-texto">Texto del pie</label>
      <textarea
        id="pie-texto"
        rows={2}
        placeholder={'Ej.: Nuestro\n2026'}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <div className="pills" role="group" aria-label="Tipografía">
        {TEXT_FONTS.map((f) => (
          <button key={f.family} className="pill btn-sm" aria-pressed={family === f.family} style={{ fontFamily: `"${f.family}"` }} onClick={() => setFamily(f.family)}>
            {f.label}
          </button>
        ))}
      </div>
      <div className="pills" role="group" aria-label="Color del texto">
        {COLORS.map((c) => (
          <button key={c.value} className="pill btn-sm color-pill" aria-pressed={color === c.value} onClick={() => setColor(c.value)}>
            <i style={{ background: c.value }} aria-hidden="true" /> {c.label}
          </button>
        ))}
        <label className="pill btn-sm color-pill">
          <input type="color" value={color} onChange={(e) => setColor(e.target.value)} aria-label="Otro color" /> Otro
        </label>
      </div>
      <div className="text-preview" style={{ fontFamily: `"${family}"`, color }} aria-hidden="true">
        {text.trim() ? text.split('\n').map((l, i) => <div key={i}>{l}</div>) : <span className="hint">Vista del texto</span>}
      </div>
      <button className="btn btn-secondary btn-sm" disabled={!text.trim() || busy} onClick={create}>
        {busy ? 'Armando…' : 'Usar como pie'}
      </button>
    </div>
  );
}
