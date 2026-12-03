# Copy-Paste Producción

App web de imposición automática de PDFs para la imprenta. Corre 100% en el navegador.

## Uso

```bash
npm install
npm run dev      # abre http://localhost:5173
npm test         # tests de imposición, plan y control previo
npm run build    # versión de producción en dist/
```

## Dónde tocar cada cosa

- `src/products/*.ts`: un archivo por producto (medidas, pliegos, sangrado, separación, margen, marcas y el hook `prepare`).
- `src/lib/impose.ts`: algoritmo de imposición (función pura, con tests).
- `src/lib/plan.ts`: ubica cada diseño en su celda (giro, escala, espejado de bordes). Lo usan la vista previa y el PDF.
- `src/lib/marks.ts`: marcas de corte y de registro (`DEFAULT_REGISTRATION` para el plotter).
- `src/lib/preflight.ts`: control previo del archivo.
- `src/lib/pdf/`: lectura (pdf-lib), miniaturas y análisis (pdfjs), exportación (pdf-lib).
- `src/lib/designs/`: biblioteca de diseños (marcos de polaroid) e importación desde PDF/PNG.

## Datos

Todo queda en el navegador de cada compu: plantillas y cola en `localStorage`; PDFs de la cola y diseños en IndexedDB. Ningún archivo se sube a un servidor.

## Publicar en Vercel

Vercel detecta Vite solo: Framework **Vite**, Build `npm run build`, Output `dist`. Cada push a `main` publica una versión nueva.
