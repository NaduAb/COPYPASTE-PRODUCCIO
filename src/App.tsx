import { useCallback, useEffect, useState } from 'react';
import { Route, Sidebar } from './components/Sidebar';
import { Cola } from './pages/Cola';
import { PapelesCostos } from './pages/PapelesCostos';
import { Costos } from './pages/Costos';
import { Mejorar } from './pages/Mejorar';
import { Plantillas } from './pages/Plantillas';
import { Disenos } from './pages/Disenos';
import { ProductPage } from './pages/ProductPage';
import { StickersMix } from './pages/StickersMix';
import type { JobSettings } from './lib/plan';
import { PRODUCTS, getProduct } from './products';
import { useSession } from './lib/cloud/useCloud';
import { Login } from './pages/Login';
import { supabase } from './lib/cloud/client';

export default function App() {
  // Con nube configurada hay que iniciar sesión; sin nube, la app trabaja solo en este navegador.
  const session = useSession();
  if (session === undefined) return null;
  if (session === null && supabase) return <Login />;
  return <Workspace email={session?.user.email} />;
}

function Workspace({ email }: { email?: string }) {
  const [route, setRoute] = useState<Route>({ kind: 'product', id: PRODUCTS[0].id });
  // Plantilla elegida: se aplica al abrir la página del producto.
  const [preset, setPreset] = useState<{ key: string; settings: JobSettings } | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const notify = useCallback((msg: string) => setToast(msg), []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2600);
    return () => clearTimeout(t);
  }, [toast]);

  const navigate = (r: Route) => {
    setPreset(null);
    setRoute(r);
  };

  const product = route.kind === 'product' ? getProduct(route.id) : undefined;

  return (
    <>
      <div className="cmyk-strip" aria-hidden="true">
        <span />
        <span />
        <span />
        <span />
      </div>
      <div className="layout">
        <Sidebar route={route} onNavigate={navigate} email={email} />
        <main className="main">
          {product && (
            <ProductPage
              key={`${product.id}-${preset?.key ?? ''}`}
              product={product}
              initialSettings={preset?.settings}
              notify={notify}
              onManageDesigns={() => navigate({ kind: 'disenos' })}
            />
          )}
          {route.kind === 'stickers-mix' && <StickersMix notify={notify} />}
          {route.kind === 'disenos' && <Disenos notify={notify} />}
          {route.kind === 'cola' && <Cola notify={notify} />}
          {route.kind === 'plantillas' && (
            <Plantillas
              notify={notify}
              onUse={(t) => {
                setPreset({ key: t.id, settings: t.settings });
                setRoute({ kind: 'product', id: t.productId });
              }}
            />
          )}
          {route.kind === 'papeles' && <PapelesCostos notify={notify} />}
          {route.kind === 'mejorar' && <Mejorar notify={notify} />}
          {route.kind === 'costos' && <Costos onEditar={() => navigate({ kind: 'papeles' })} />}
        </main>
      </div>
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </>
  );
}
