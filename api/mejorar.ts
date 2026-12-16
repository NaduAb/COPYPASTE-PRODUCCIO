// Función de Vercel: mejora una imagen con Topaz Wonder 3.5 por el AI Gateway.
// En Vercel se autentica sola con el Gateway (OIDC); en otro lado usa AI_GATEWAY_API_KEY.
import { generateImage } from 'ai';
import { manejarMejorar, MODELO_TOPAZ, type Generar } from '../src/server/mejorar.js';

const generar: Generar = async ({ imagen, ancho, alto, intensidad }) => {
  const r = await generateImage({
    model: MODELO_TOPAZ,
    prompt: { images: [imagen] },
    size: `${ancho}x${alto}`,
    providerOptions: { topaz: { enhancement_strength: intensidad, output_width: ancho, output_height: alto } },
    maxRetries: 1,
  });
  return { bytes: r.image.uint8Array, mediaType: r.image.mediaType, avisos: r.warnings.map((w) => JSON.stringify(w)) };
};

export function POST(request: Request) {
  return manejarMejorar(
    request,
    {
      supabaseUrl: process.env.VITE_SUPABASE_URL ?? '',
      supabaseKey: process.env.VITE_SUPABASE_KEY ?? '',
      limiteMensual: Number(process.env.IA_LIMITE_MENSUAL) || 100,
    },
    generar,
  );
}
