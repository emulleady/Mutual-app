import { useState } from "react";
import { api } from "../api/client";

// Pantalla obligatoria en el primer ingreso (clave temporal): hay que elegir una propia.
export default function ChangePassword({ onDone, onLogout }: { onDone: () => void; onLogout: () => void }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (next !== again) return setError("Las contraseñas nuevas no coinciden");
    if (next.length < 10 || !/[A-Za-z]/.test(next) || !/[0-9]/.test(next)) {
      return setError("Usá al menos 10 caracteres, con letras y números");
    }
    setSaving(true);
    try {
      await api.changePassword(current, next);
      onDone();
    } catch (err: any) {
      setError(err.message || "No se pudo cambiar la contraseña");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="login-screen">
      <form className="login-card" onSubmit={handleSubmit}>
        <img src="/logo.png" alt="Mutual Petrolero Privado" className="login-logo" />
        <h1>Elegí tu contraseña</h1>
        <p className="subtitle">Por seguridad, antes de continuar tenés que reemplazar la contraseña temporal.</p>

        <label>Contraseña actual (la temporal)</label>
        <input type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoFocus />

        <label>Contraseña nueva (mínimo 10 caracteres, con letras y números)</label>
        <input type="password" value={next} onChange={(e) => setNext(e.target.value)} />

        <label>Repetir la contraseña nueva</label>
        <input type="password" value={again} onChange={(e) => setAgain(e.target.value)} />

        {error && <div className="error-box">{error}</div>}

        <button type="submit" disabled={saving}>{saving ? "Guardando..." : "Guardar y continuar"}</button>
        <button type="button" className="link-button-dark" style={{ marginTop: 8 }} onClick={onLogout}>Salir</button>
      </form>
    </div>
  );
}
