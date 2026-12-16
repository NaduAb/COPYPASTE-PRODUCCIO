// Servidor de "Mejorar imagen" con Topaz (por el AI Gateway de Vercel).
// La usa la función api/mejorar.ts. La imagen va y viene por Supabase Storage (carpeta "mejorar"),
// porque Vercel no deja mandar ni devolver más de 4,5 MB en una llamada.
// Todo se hace con la sesión de quien la pide: sin sesión válida no se gasta nada.

export const MODELO_TOPAZ = 'topaz/wonder-3.5';
export const BUCKET_MEJORAR = 'mejorar';
/** Tope del resultado: Topaz cobra por megapíxel de salida. */
export const MAX_MP_NUBE = 36;

export type Intensidad = 'low' | 'medium' | 'high';

export interface Entorno {
  supabaseUrl: string;
  supabaseKey: string;
  /** Cuántas mejoras en la nube se permiten por mes (entre todos). */
  limiteMensual: number;
}

export interface PedidoGenerar {
  imagen: Uint8Array;
  mediaType: string;
  ancho: number;
  alto: number;
  intensidad: Intensidad;
}
export type Generar = (p: PedidoGenerar) => Promise<{ bytes: Uint8Array; mediaType: string; avisos: string[] }>;

export interface PedidoMejorar {
  carpeta: string;
  archivo: string;
  w: number;
  h: number;
  scale: 2 | 4;
  intensidad: Intensidad;
}
export interface RespuestaMejorar {
  resultado: string;
  mediaType: string;
  usadas: number;
  limite: number;
  avisos: string[];
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const error = (status: number, mensaje: string) => json(status, { error: mensaje });

/** Primer día del mes actual (UTC), para contar el uso del mes. */
export function inicioDeMes(hoy = new Date()): string {
  return new Date(Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth(), 1)).toISOString();
}

export function validarPedido(b: unknown): PedidoMejorar | string {
  const p = b as Partial<PedidoMejorar> | null;
  if (!p || typeof p !== 'object') return 'Pedido vacío.';
  if (typeof p.carpeta !== 'string' || !/^[\w-]{1,80}$/.test(p.carpeta)) return 'Carpeta inválida.';
  if (typeof p.archivo !== 'string' || !/^original\.(png|jpe?g|webp)$/.test(p.archivo)) return 'Archivo inválido.';
  if (!Number.isInteger(p.w) || !Number.isInteger(p.h) || p.w! < 1 || p.h! < 1) return 'Medida inválida.';
  if (p.scale !== 2 && p.scale !== 4) return 'Aumento inválido.';
  if (p.intensidad !== 'low' && p.intensidad !== 'medium' && p.intensidad !== 'high') return 'Intensidad inválida.';
  if ((p.w! * p.scale * p.h! * p.scale) / 1e6 > MAX_MP_NUBE) return `El resultado pasaría los ${MAX_MP_NUBE} megapíxeles: probá con x2 o con una imagen más chica.`;
  return p as PedidoMejorar;
}

export async function manejarMejorar(req: Request, env: Entorno, generar: Generar): Promise<Response> {
  if (req.method !== 'POST') return error(405, 'Usá POST.');
  if (!env.supabaseUrl || !env.supabaseKey) return error(500, 'Falta configurar Supabase en el servidor.');
  const token = /^Bearer (.+)$/.exec(req.headers.get('authorization') ?? '')?.[1];
  if (!token) return error(401, 'Iniciá sesión para usar la mejora en la nube.');
  const sb = (path: string, init: RequestInit = {}) =>
    fetch(`${env.supabaseUrl}${path}`, { ...init, headers: { apikey: env.supabaseKey, Authorization: `Bearer ${token}`, ...(init.headers ?? {}) } });

  // 1. Sesión válida
  const u = await sb('/auth/v1/user');
  if (!u.ok) return error(401, 'La sesión venció: volvé a iniciar sesión.');
  const usuario = (await u.json()) as { email?: string };

  // 2. Pedido
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return error(400, 'Pedido inválido.');
  }
  const p = validarPedido(body);
  if (typeof p === 'string') return error(400, p);
  const ancho = p.w * p.scale;
  const alto = p.h * p.scale;

  // 3. Tope del mes
  const uso = await sb(`/rest/v1/ia_uso?select=id&creado=gte.${encodeURIComponent(inicioDeMes())}`);
  if (!uso.ok) {
    const t = await uso.text();
    if (/ia_uso|PGRST205|does not exist/i.test(t)) return error(500, 'Falta crear la tabla ia_uso en Supabase: corré supabase/schema.sql.');
    return error(502, 'No se pudo leer el uso del mes.');
  }
  const usadas = ((await uso.json()) as unknown[]).length;
  if (usadas >= env.limiteMensual) return error(429, `Se llegó al tope de ${env.limiteMensual} mejoras en la nube este mes.`);

  // 4. Original
  const orig = await sb(`/storage/v1/object/${BUCKET_MEJORAR}/${p.carpeta}/${p.archivo}`);
  if (!orig.ok) return error(404, 'No se encontró la imagen subida.');
  const imagen = new Uint8Array(await orig.arrayBuffer());
  const mediaType = orig.headers.get('content-type') ?? 'image/png';

  // 5. Topaz
  let out: Awaited<ReturnType<Generar>>;
  try {
    out = await generar({ imagen, mediaType, ancho, alto, intensidad: p.intensidad });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/credit|insufficient|payment|billing|402/i.test(msg)) return error(402, 'No hay saldo en el AI Gateway de Vercel: cargá créditos y probá de nuevo.');
    if (/api key|unauthori|authenticat|401|403/i.test(msg)) return error(500, 'El servidor no tiene acceso al AI Gateway (falta o está mal la clave).');
    return error(502, `Topaz no pudo mejorar la imagen: ${msg.slice(0, 300)}`);
  }

  // 6. Resultado a Storage
  const ext = out.mediaType.includes('jpeg') ? 'jpg' : out.mediaType.includes('webp') ? 'webp' : out.mediaType.includes('tif') ? 'tif' : 'png';
  const resultado = `${p.carpeta}/resultado.${ext}`;
  const up = await sb(`/storage/v1/object/${BUCKET_MEJORAR}/${resultado}`, {
    method: 'POST',
    headers: { 'Content-Type': out.mediaType, 'x-upsert': 'true' },
    body: out.bytes as BodyInit,
  });
  if (!up.ok) return error(502, 'Topaz la mejoró, pero no se pudo guardar el resultado.');

  // 7. Anotar el uso (si falla, no se pierde el resultado)
  await sb('/rest/v1/ia_uso', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Prefer: 'return=minimal' },
    body: JSON.stringify({ email: usuario.email ?? null, modelo: MODELO_TOPAZ, megapixeles: Math.round((ancho * alto) / 1e4) / 100 }),
  }).catch(() => {});

  const r: RespuestaMejorar = { resultado, mediaType: out.mediaType, usadas: usadas + 1, limite: env.limiteMensual, avisos: out.avisos };
  return json(200, r);
}
