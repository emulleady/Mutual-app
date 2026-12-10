import { useEffect, useState } from "react";
import { api } from "../api/client";

// Acceso de la empresa al portal (un usuario por empresa). La clave temporal
// se muestra una sola vez; la persona debe cambiarla en su primer ingreso.
export default function PortalAccess({ companyId, companyActive }: { companyId: number; companyActive: boolean }) {
  const [info, setInfo] = useState<any | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creds, setCreds] = useState<{ username: string; temporaryPassword: string } | null>(null);
  const [form, setForm] = useState({ username: "", fullName: "" });
  const [busy, setBusy] = useState(false);

  function load() {
    api.portalUser(companyId).then(setInfo).catch((e) => setError(e.message));
  }
  useEffect(() => {
    setCreds(null);
    setError(null);
    load();
  }, [companyId]);

  async function run(fn: () => Promise<any>, withCreds = false) {
    setBusy(true);
    setError(null);
    try {
      const r = await fn();
      if (withCreds) setCreds(r);
      load();
    } catch (e: any) {
      setError(e.message || "No se pudo completar");
    }
    setBusy(false);
  }

  if (!info) return null;

  return (
    <div style={{ border: "1px solid var(--line)", borderRadius: 4, padding: 14, margin: "16px 0", background: "var(--surface)" }}>
      <h3 style={{ marginTop: 0 }}>Acceso al portal de la empresa</h3>
      {error && <div className="error-box">{error}</div>}

      {creds && (
        <div style={{ background: "var(--warn-bg)", color: "var(--warn-text)", border: "1px solid var(--brass)", borderRadius: 4, padding: 10, marginBottom: 10 }}>
          <strong>Entregá estos datos a la empresa. La clave se muestra solo ahora.</strong>
          <div style={{ marginTop: 6 }}>Usuario: <code>{creds.username}</code></div>
          <div>Contraseña temporal: <code>{creds.temporaryPassword}</code></div>
          <div className="note" style={{ marginTop: 6 }}>Al ingresar por primera vez tendrán que elegir una contraseña propia.</div>
        </div>
      )}

      {!info.exists ? (
        <>
          <p className="note">Esta empresa todavía no tiene acceso. Solo podrá ver sus asociados, descargar la liquidación y avisar altas y bajas.</p>
          {!companyActive && <p className="note">La empresa está inactiva: activala antes de darle acceso.</p>}
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <input placeholder="Usuario (opcional, se genera solo)" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} />
            <input placeholder="Nombre de la persona (opcional)" value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} />
            <button
              disabled={busy || !companyActive}
              onClick={() =>
                run(() => api.createPortalUser(companyId, {
                  ...(form.username.trim() ? { username: form.username.trim() } : {}),
                  ...(form.fullName.trim() ? { fullName: form.fullName.trim() } : {}),
                }), true)
              }
            >
              Crear acceso
            </button>
          </div>
        </>
      ) : (
        <>
          <p>
            Usuario: <strong>{info.username}</strong>{" "}
            <span className={`badge badge-${info.active ? "active" : "inactive"}`}>{info.active ? "Habilitado" : "Deshabilitado"}</span>
            {info.mustChangePassword && <span className="note"> — todavía no cambió la clave temporal</span>}
            {info.locked && <span className="note" style={{ color: "var(--bad-text)" }}> — bloqueado por intentos fallidos (se libera solo)</span>}
            <br />
            <span className="note">
              Último ingreso: {info.lastLoginAt ? new Date(info.lastLoginAt).toLocaleString("es-AR") : "nunca"}
            </span>
          </p>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button className="small-button" disabled={busy}
              onClick={() => {
                if (window.confirm("Se genera una contraseña temporal nueva y la anterior deja de funcionar. ¿Continuar?"))
                  run(() => api.resetPortalUser(companyId), true);
              }}>
              Restablecer contraseña
            </button>
            <button className="small-button" disabled={busy} onClick={() => run(() => api.togglePortalUser(companyId))}>
              {info.active ? "Deshabilitar acceso" : "Habilitar acceso"}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
