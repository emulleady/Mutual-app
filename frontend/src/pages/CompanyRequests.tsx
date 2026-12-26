import { useEffect, useState } from "react";
import { api } from "../api/client";
import { hasPermission } from "../utils/permissions";

// Bandeja de la Mutual: altas y bajas que avisan las empresas desde su portal.
// Marcar una solicitud como resuelta NO cambia el asociado: el alta o la baja
// se hace en la ficha, como siempre; acá queda constancia y se le avisa a la empresa.
function RequestsPanel() {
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
        <h2 style={{ margin: 0 }}>Altas y bajas</h2>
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

const money = (n: number) => `$ ${Number(n || 0).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

// Comprobantes de depósito de la liquidación que cargan las empresas.
// Confirmar NO asienta el cobro: eso se sigue haciendo en Cobranzas.
function DepositsPanel() {
  const [status, setStatus] = useState<"pendiente" | "confirmado" | "rechazado" | "todas">("pendiente");
  const [list, setList] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<number, string>>({});
  const canManage = hasPermission("companies.manage");

  function load() {
    api.companyDeposits(status).then(setList).catch((e) => setError(e.message));
  }
  useEffect(load, [status]);

  async function resolve(id: number, newStatus: "confirmado" | "rechazado") {
    setError(null);
    try {
      await api.resolveCompanyDeposit(id, newStatus, notes[id] || "");
      load();
    } catch (e: any) {
      setError(e.message || "No se pudo guardar");
    }
  }

  return (
    <div>
      <div className="page-header">
        <h2 style={{ margin: 0 }}>Comprobantes de depósito</h2>
        <select value={status} onChange={(e) => setStatus(e.target.value as any)}>
          <option value="pendiente">Pendientes</option>
          <option value="confirmado">Confirmados</option>
          <option value="rechazado">Rechazados</option>
          <option value="todas">Todos</option>
        </select>
      </div>
      <p className="note">
        Comprobantes que suben las empresas por la liquidación. Descargalo, verificá el depósito y confirmalo; el cobro se asienta en Cobranzas.
      </p>
      {error && <div className="error-box">{error}</div>}
      <table className="data-table">
        <thead>
          <tr><th>Enviado</th><th>Empresa</th><th>Liquidación</th><th>Importe</th><th>Observaciones</th><th>Archivo</th><th>Estado</th><th></th></tr>
        </thead>
        <tbody>
          {list.map((d) => {
            const [yy, mm] = d.month.split("-").map(Number);
            return (
              <tr key={d.id}>
                <td>{new Date(d.createdAt).toLocaleDateString("es-AR")}</td>
                <td>{d.company?.name}</td>
                <td>{MONTHS[mm - 1]} {yy}</td>
                <td>{d.amount ? money(d.amount) : "—"}</td>
                <td style={{ maxWidth: 220 }}>{d.note || "—"}</td>
                <td>
                  <button className="small-button" onClick={() => api.downloadCompanyDeposit(d.id).catch((e: any) => setError(e.message))}>Descargar</button>
                </td>
                <td>{d.status === "pendiente" ? "Pendiente" : d.status === "confirmado" ? "Confirmado" : "Rechazado"}{d.resolutionNote ? ` — ${d.resolutionNote}` : ""}</td>
                <td style={{ minWidth: 220 }}>
                  {d.status === "pendiente" && canManage && (
                    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                      <input
                        placeholder="Respuesta para la empresa (opcional)"
                        value={notes[d.id] || ""}
                        onChange={(e) => setNotes({ ...notes, [d.id]: e.target.value })}
                      />
                      <div style={{ display: "flex", gap: 6 }}>
                        <button className="small-button" onClick={() => resolve(d.id, "confirmado")}>Confirmar</button>
                        <button className="small-button" onClick={() => resolve(d.id, "rechazado")}>Rechazar</button>
                      </div>
                    </div>
                  )}
                </td>
              </tr>
            );
          })}
          {list.length === 0 && <tr><td colSpan={8}>No hay comprobantes</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

// Archivos que las empresas le devuelven a la Mutual desde su portal.
function ReceivedDocsPanel() {
  const [status, setStatus] = useState<"nuevos" | "todos">("nuevos");
  const [list, setList] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);

  function load() {
    api.receivedDocuments(status).then(setList).catch((e) => setError(e.message));
  }
  useEffect(load, [status]);

  async function download(d: any) {
    setError(null);
    try {
      await api.downloadCompanyDocument(d.id, d.fileName);
      load();
    } catch (e: any) {
      setError(e.message || "No se pudo descargar");
    }
  }

  return (
    <div>
      <div className="page-header">
        <h2 style={{ margin: 0 }}>Documentos recibidos</h2>
        <select value={status} onChange={(e) => setStatus(e.target.value as any)}>
          <option value="nuevos">Sin descargar</option>
          <option value="todos">Todos</option>
        </select>
      </div>
      <p className="note">Archivos que las empresas envían desde su portal. Para mandarle un archivo a una empresa, entrá a su ficha en Empresas.</p>
      {error && <div className="error-box">{error}</div>}
      <table className="data-table">
        <thead><tr><th>Enviado</th><th>Empresa</th><th>Título</th><th>Archivo</th><th></th></tr></thead>
        <tbody>
          {list.map((d) => (
            <tr key={d.id}>
              <td>{new Date(d.createdAt).toLocaleDateString("es-AR")}</td>
              <td>{d.company?.name}</td>
              <td><strong>{d.title}</strong>{d.note && <div className="note">{d.note}</div>}</td>
              <td>{d.fileName}</td>
              <td><button className="small-button" onClick={() => download(d)}>Descargar</button></td>
            </tr>
          ))}
          {list.length === 0 && <tr><td colSpan={5}>No hay documentos</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

function ReceivedMessagesPanel() {
  const [status, setStatus] = useState<"nuevos" | "todos">("nuevos");
  const [list, setList] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);

  function load() {
    api.receivedMessages(status).then(setList).catch((e) => setError(e.message));
  }
  useEffect(load, [status]);

  async function markRead(id: number) {
    setError(null);
    try {
      await api.markMessageRead(id);
      load();
    } catch (e: any) {
      setError(e.message || "No se pudo marcar como leído");
    }
  }

  return (
    <div>
      <div className="page-header">
        <h2 style={{ margin: 0 }}>Mensajes de empresas</h2>
        <select value={status} onChange={(e) => setStatus(e.target.value as any)}>
          <option value="nuevos">Sin leer</option>
          <option value="todos">Todos</option>
        </select>
      </div>
      <p className="note">Respuestas y consultas que las empresas escriben desde su portal. Para escribirle a una empresa, entrá a su ficha en Empresas.</p>
      {error && <div className="error-box">{error}</div>}
      <table className="data-table">
        <thead><tr><th>Enviado</th><th>Empresa</th><th>Mensaje</th><th></th></tr></thead>
        <tbody>
          {list.map((m) => (
            <tr key={m.id}>
              <td>{new Date(m.createdAt).toLocaleString("es-AR")}</td>
              <td>{m.company?.name}</td>
              <td><strong>{m.subject}</strong><div style={{ whiteSpace: "pre-wrap" }}>{m.body}</div></td>
              <td>{!m.readAt && <button className="small-button" onClick={() => markRead(m.id)}>Marcar como leído</button>}</td>
            </tr>
          ))}
          {list.length === 0 && <tr><td colSpan={4}>No hay mensajes</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

export default function CompanyRequests() {
  const [tab, setTab] = useState<"altas" | "depositos" | "documentos" | "mensajes">("altas");
  return (
    <div>
      <h1>Solicitudes de empresas</h1>
      <div className="portal-tabs" style={{ marginBottom: 16 }}>
        <button className={tab === "altas" ? "on" : ""} onClick={() => setTab("altas")}>Altas y bajas</button>
        <button className={tab === "depositos" ? "on" : ""} onClick={() => setTab("depositos")}>Comprobantes de depósito</button>
        <button className={tab === "documentos" ? "on" : ""} onClick={() => setTab("documentos")}>Documentos recibidos</button>
        <button className={tab === "mensajes" ? "on" : ""} onClick={() => setTab("mensajes")}>Mensajes</button>
      </div>
      {tab === "altas" ? <RequestsPanel /> : tab === "depositos" ? <DepositsPanel /> : tab === "documentos" ? <ReceivedDocsPanel /> : <ReceivedMessagesPanel />}
    </div>
  );
}
