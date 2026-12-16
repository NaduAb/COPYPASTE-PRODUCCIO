// Conexión con Supabase (base de datos + archivos en la nube).
// Si faltan las variables de entorno, la app funciona igual pero solo guarda en este navegador.
import { createClient, SupabaseClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_KEY as string | undefined;

export const supabase: SupabaseClient | null = url && key ? createClient(url, key, { auth: { persistSession: true } }) : null;

/** Carpeta (bucket) de Supabase Storage donde van los marcos de los diseños. */
export const DESIGN_BUCKET = 'disenos';
export const framePath = (id: string) => `${id}.png`;

/** Carpeta de Storage con los archivos de la cola (PDF del pliego, contorno): `<trabajo>/archivo-<n>`. */
export const QUEUE_BUCKET = 'cola';
export const queueFilePath = (id: string, index: number) => `${id}/archivo-${index}`;
/** Archivo más grande que se sube (límite del plan gratis de Supabase). */
export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;
