// Hooks de React para la sesión y el estado de la sincronización.
import { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './client';
import { SyncState, getSyncState, onCloudData, startSync, stopSync, subscribeSync } from './sync';

/** undefined = todavía no se sabe; null = sin sesión. */
export function useSession(): Session | null | undefined {
  const [session, setSession] = useState<Session | null | undefined>(supabase ? undefined : null);
  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);
  useEffect(() => {
    if (session) startSync();
    else if (session === null) stopSync();
  }, [session]);
  return session;
}

export function useSyncState(): SyncState {
  const [s, setS] = useState(getSyncState);
  useEffect(() => subscribeSync(setS), []);
  return s;
}

/** Un número que cambia cada vez que la nube trajo datos nuevos: sirve para volver a leer. */
export function useCloudVersion(): number {
  const [v, setV] = useState(0);
  useEffect(() => onCloudData(() => setV((x) => x + 1)), []);
  return v;
}
