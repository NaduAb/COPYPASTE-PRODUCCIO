// Registro de productos: el orden de esta lista es el del menú lateral.
import { tarjetas } from './tarjetas';
import { polaroids } from './polaroids';
import { fotos } from './fotos';
import { ploteos } from './ploteos';
import { stickers } from './stickers';
import type { ProductConfig } from './types';

export const PRODUCTS: ProductConfig[] = [tarjetas, polaroids, fotos, ploteos, stickers];

export const getProduct = (id: string) => PRODUCTS.find((p) => p.id === id);
