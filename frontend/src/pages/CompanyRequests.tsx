import { useEffect, useState } from "react";
import { api } from "../api/client";
import { hasPermission } from "../utils/permissions";

// Bandeja de la Mutual: altas y bajas que avisan las empresas desde su portal.
// Marcar una solicitud como resuelta NO cambia el asociado: el alta o la baja
// se hace en la ficha, como siempre; acá queda constancia y se le avisa a la empresa.
export default function CompanyRequests() {
  const [status, setStatus] = useState<"pendiente" | "resuelta" | "rechazada" | "todas">("pendiente");
  const [list, setList] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<number, string>>({});
  const canManage = hasPermission("companies.manage");

  function load() {
    api.companyRequests(status).then(setList).catch((e) => setError(e.message));
  }
  useEffect(load, [status]);

  async function download(id: number) {
    setError(null);
    try {
      await api.downloadRequestAttachment(id);
    } catch (e: any) {
      setError(e.message || "No se pudo descargar");
    }
  }

  async function resolve(id: number, newStatus: "resuelta" | "rechazada") {
    setError(null);
    try {
      await api.resolveCompanyRequest(id, newStatus, notes[id] || "");
      load();
    } catch (e: any) {
      setError(e.message || "No se pudo guardar");
    }
  }

  return (
    <div>
      <div className="page-header">
        <h1>Solicitudes de empresas</h1>
        <select value={status} onChange={(e) => setStatus(e.target.value as any)}>
          <option value="pendiente">Pendientes</option>
          <option value="resuelta">Resueltas</option>
          <option value="rechazada">Rechazadas</option>
          <option value="todas">Todas</option>
        </select>
      </div>
      <p className="note">
        Las bajas llegan con el formulario firmado: descargalo, dá de baja al asociado desde su ficha y marcá la solicitud como resuelta.
        En las altas, enviá a la empresa el formulario de alta. El cambio en el asociado siempre lo hace la Mutual.
      </p>
      {error && <div className="error-box">{error}</div>}
      <table className="data-table">
        <thead>
          <tr><th>Fecha</th><th>Empresa</th><th>Tipo</th><th>Persona</th><th>DNI</th><th>Formulario / Observaciones</th><th>Estado</th><th></th></tr>
        </thead>
        <tbody>
          {list.map((r) => (
            <tr key={r.id}>
              <td>{new Date(r.createdAt).toLocaleDateString("es-AR")}</td>
              <td>{r.company?.name}</td>
              <td>{r.type === "alta" ? "Alta" : "Baja"}</td>
              <td>{r.personName}</td>
              <td>{r.personDni}</td>
              <td style={{ maxWidth: 260 }}>
                {r.attachmentName && (
                  <button className="small-button" style={{ marginBottom: 4 }} onClick={() => download(r.id)}>Descargar formulario</button>
                )}
                <div>{r.note || (r.attachmentName ? "" : "—")}</div>
              </td>
              <td>{r.status === "pendiente" ? "Pendiente" : r.status === "resuelta" ? "Resuelta" : "Rechazada"}{r.resolutionNote ? ` — ${r.resolutionNote}` : ""}</td>
              <td style={{ minWidth: 220 }}>
                {r.status === "pendiente" && canManage && (
                  <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                    <input
                      placeholder="Respuesta para la empresa (opcional)"
                      value={notes[r.id] || ""}
                      onChange={(e) => setNotes({ ...notes, [r.id]: e.target.value })}
                    />
                    <div style={{ display: "flex", gap: 6 }}>
                      <button className="small-button" onClick={() => resolve(r.id, "resuelta")}>Resuelta</button>
                      <button className="small-button" onClick={() => resolve(r.id, "rechazada")}>Rechazar</button>
                    </div>
                  </div>
                )}
              </td>
            </tr>
          ))}
          {list.length === 0 && <tr><td colSpan={8}>No hay solicitudes</td></tr>}
        </tbody>
      </table>
    </div>
  );
}
