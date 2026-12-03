// Inicio de sesión: los datos (diseños, plantillas) se comparten entre todas las cuentas del local.
import { FormEvent, useState } from 'react';
import { supabase } from '../lib/cloud/client';

export function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!supabase) return;
    setBusy(true);
    setError(null);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    if (error) {
      setError(
        /invalid/i.test(error.message)
          ? 'Correo o contraseña incorrectos.'
          : /fetch|network/i.test(error.message)
            ? 'No hay conexión con el servidor. Revisá internet.'
            : `No se pudo entrar: ${error.message}`,
      );
    }
  }

  return (
    <>
      <div className="cmyk-strip" aria-hidden="true">
        <span />
        <span />
        <span />
        <span />
      </div>
      <main className="login">
        <form className="card login-card" onSubmit={onSubmit}>
          <div className="login-brand">
            Copy-Paste
            <small>Producción</small>
          </div>
          <div className="title-bar" />
          <label className="field">
            <span>Correo</span>
            <input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <label className="field">
            <span>Contraseña</span>
            <input
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          {error && (
            <p className="login-error" role="alert">
              {error}
            </p>
          )}
          <button className="btn btn-primary" type="submit" disabled={busy}>
            {busy ? 'Entrando…' : 'Entrar'}
          </button>
          <p className="hint">Las cuentas las crea el dueño del local desde Supabase.</p>
        </form>
      </main>
    </>
  );
}
