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
  const [editing, setEditing] = useState(false);
  const [edit, setEdit] = useState({ fullName: "", username: "" });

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
            Persona a cargo: <strong>{info.fullName || "—"}</strong> · Usuario: <strong>{info.username}</strong>{" "}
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
            <button className="small-button" disabled={busy}
              onClick={() => { setEdit({ fullName: info.fullName || "", username: info.username || "" }); setEditing((v) => !v); }}>
              Cambiar persona a cargo
            </button>
            <button className="small-button" style={{ color: "var(--bad-text)" }} disabled={busy}
              onClick={() => {
                if (window.confirm(`Se quita el acceso de ${info.fullName || info.username}. Ya no podrá entrar y podés crear un acceso nuevo para otra persona. ¿Continuar?`))
                  run(() => api.removePortalUser(companyId));
              }}>
              Quitar acceso
            </button>
          </div>
          {editing && (
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
              <input placeholder="Nombre de la persona" value={edit.fullName} onChange={(e) => setEdit({ ...edit, fullName: e.target.value })} />
              <input placeholder="Usuario" value={edit.username} onChange={(e) => setEdit({ ...edit, username: e.target.value })} />
              <button disabled={busy || !edit.fullName.trim() || edit.username.trim().length < 4}
                onClick={async () => { await run(() => api.updatePortalUser(companyId, { fullName: edit.fullName.trim(), username: edit.username.trim() })); setEditing(false); }}>
                Guardar
              </button>
              <span className="note" style={{ margin: 0 }}>Si cambia el usuario, la persona tiene que ingresar con el nuevo. La contraseña no cambia.</span>
            </div>
          )}
        </>
      )}
    </div>
  );
}
