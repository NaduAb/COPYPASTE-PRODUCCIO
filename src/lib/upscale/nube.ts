// Mejorar en la nube (Topaz por el AI Gateway de Vercel), desde el navegador.
// La original se sube a Supabase Storage (carpeta "mejorar"), la función /api/mejorar la procesa
// y deja el resultado al lado; acá se baja. Lo de más de un día se borra solo.
import { supabase } from '../cloud/client';
import { BUCKET_MEJORAR, inicioDeMes, type Intensidad, type RespuestaMejorar } from '../../server/mejorar';

export type EtapaNube = 'subiendo' | 'mejorando' | 'bajando';

export const nubeDisponible = () => !!supabase;

const hoy = () => new Date().toISOString().slice(0, 10).replace(/-/g, '');

function extension(type: string): string | null {
  if (type === 'image/png') return 'png';
  if (type === 'image/jpeg') return 'jpg';
  if (type === 'image/webp') return 'webp';
  return null;
}

export async function mejorarEnNube(
  file: File,
  w: number,
  h: number,
  scale: 2 | 4,
  intensidad: Intensidad,
  onEtapa: (e: EtapaNube) => void,
): Promise<{ blob: Blob; usadas: number; limite: number; avisos: string[] }> {
  if (!supabase) throw new Error('La nube no está configurada.');
  const ext = extension(file.type);
  if (!ext) throw new Error('Solo JPG, PNG o WEBP.');
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Iniciá sesión para usar la nube.');

  const carpeta = `${hoy()}-${Math.random().toString(36).slice(2, 10)}`;
  const archivo = `original.${ext}`;
  const store = supabase.storage.from(BUCKET_MEJORAR);

  onEtapa('subiendo');
  const up = await store.upload(`${carpeta}/${archivo}`, file, { contentType: file.type, upsert: true });
  if (up.error) {
    if (/bucket not found/i.test(up.error.message)) throw new Error('Falta crear la carpeta "mejorar" en Supabase: corré supabase/schema.sql.');
    throw new Error(`No se pudo subir la imagen: ${up.error.message}`);
  }

  onEtapa('mejorando');
  const res = await fetch('/api/mejorar', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ carpeta, archivo, w, h, scale, intensidad }),
  });
  const texto = await res.text();
  let body: Partial<RespuestaMejorar> & { error?: string } = {};
  try {
    body = JSON.parse(texto);
  } catch {
    // No vino JSON: la función se cayó antes de responder (ej.: FUNCTION_INVOCATION_FAILED de Vercel).
  }
  if (!res.ok || !body.resultado) {
    void store.remove([`${carpeta}/${archivo}`]);
    const detalle = texto.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160);
    throw new Error(body.error ?? `La nube respondió con error ${res.status}${detalle ? `: ${detalle}` : '.'}`);
  }

  onEtapa('bajando');
  const dl = await store.download(body.resultado);
  if (dl.error || !dl.data) throw new Error('Se mejoró, pero no se pudo bajar el resultado.');
  return { blob: dl.data, usadas: body.usadas ?? 0, limite: body.limite ?? 0, avisos: body.avisos ?? [] };
}

/** Cuántas mejoras en la nube se hicieron este mes (entre todos). null si no se puede saber. */
export async function usoDelMes(): Promise<number | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.from('ia_uso').select('id').gte('creado', inicioDeMes());
  return error ? null : (data?.length ?? 0);
}

/** Borra las carpetas de días anteriores (originales y resultados que ya no hacen falta). */
export async function limpiarViejos(): Promise<void> {
  if (!supabase) return;
  const store = supabase.storage.from(BUCKET_MEJORAR);
  const { data } = await store.list('', { limit: 1000 });
  const hoyN = Number(hoy());
  for (const d of data ?? []) {
    const dia = Number(/^(\d{8})-/.exec(d.name)?.[1]);
    if (!dia || dia >= hoyN) continue;
    const { data: files } = await store.list(d.name, { limit: 100 });
    const paths = (files ?? []).map((f) => `${d.name}/${f.name}`);
    if (paths.length) await store.remove(paths);
  }
}
