import { Fragment, useEffect, useMemo, useState } from "react";
import { api } from "../api/client";

// Portal de la empresa: solo lectura de sus asociados, descarga de la liquidación
// y solicitudes de alta/baja (que la Mutual revisa). Todo se valida en el servidor.
type Tab = "asociados" | "ordenes" | "liquidacion" | "solicitudes" | "documentos" | "mensajes";

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

function fold(s: string) {
  return (s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

export default function Portal({ onLogout }: { onLogout: () => void }) {
  const [me, setMe] = useState<any | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("asociados");
  const [newDocs, setNewDocs] = useState(0);
  const refreshDocs = () =>
    api.portalDocuments().then((l: any[]) => setNewDocs(l.filter((d) => d.direction === "mutual" && !d.downloadedAt).length)).catch(() => {});
  useEffect(() => { refreshDocs(); }, []);
  const [newMsgs, setNewMsgs] = useState(0);
  const refreshMsgs = () => api.portalUnreadMessages().then((r: any) => setNewMsgs(r.unread || 0)).catch(() => {});
  useEffect(() => { refreshMsgs(); }, []);

  useEffect(() => {
    api.portalMe().then(setMe).catch((e) => setError(e.message || "No se pudo cargar el portal"));
  }, []);

  return (
    <div className="portal-shell">
      <header className="portal-top">
        <img src="/logo.png" alt="Mutual Petrolero Privado" />
        <div>
          <div className="portal-title">Mutual Petrolero Privado</div>
          <div className="portal-company">{me ? me.company.name : "Portal de empresas"}</div>
        </div>
        <div className="spacer" />
        {me && <span className="portal-company">{me.fullName}</span>}
        <button onClick={onLogout}>Salir</button>
      </header>

      <div className="portal-body">
        {error && <div className="error-box">{error}</div>}
        {me && (
          <>
            <div className="portal-tabs">
              <button className={tab === "asociados" ? "on" : ""} onClick={() => setTab("asociados")}>Mis asociados</button>
              <button className={tab === "ordenes" ? "on" : ""} onClick={() => setTab("ordenes")}>Órdenes de compra</button>
              <button className={tab === "liquidacion" ? "on" : ""} onClick={() => setTab("liquidacion")}>Liquidación mensual</button>
              <button className={tab === "solicitudes" ? "on" : ""} onClick={() => setTab("solicitudes")}>Altas y bajas</button>
              <button className={tab === "documentos" ? "on" : ""} onClick={() => setTab("documentos")}>Documentos{newDocs > 0 ? ` (${newDocs})` : ""}</button>
              <button className={tab === "mensajes" ? "on" : ""} onClick={() => setTab("mensajes")}>Mensajes{newMsgs > 0 ? ` (${newMsgs})` : ""}</button>
            </div>
            {tab === "asociados" && <Affiliates />}
            {tab === "ordenes" && <Orders />}
            {tab === "liquidacion" && <Liquidacion />}
            {tab === "solicitudes" && <Requests />}
            {tab === "documentos" && <Documents onChanged={refreshDocs} />}
            {tab === "mensajes" && <Messages onRead={refreshMsgs} />}
          </>
        )}
      </div>
    </div>
  );
}

function Affiliates() {
  const [status, setStatus] = useState<"active" | "inactive" | "all">("active");
  const [list, setList] = useState<any[]>([]);
  const [q, setQ] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<number | null>(null);

  useEffect(() => {
    setError(null);
    api.portalAffiliates(status).then(setList).catch((e) => setError(e.message));
  }, [status]);

  const filtered = useMemo(() => {
    const tokens = fold(q.replace(/[,;]/g, " ")).split(/\s+/).filter(Boolean);
    if (tokens.length === 0) return list;
    return list.filter((a) => {
      const hay = fold(`${a.lastName} ${a.firstName} ${a.dni}`);
      return tokens.every((t) => hay.includes(t));
    });
  }, [list, q]);

  return (
    <div className="portal-card">
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", marginBottom: 10 }}>
        <input
          placeholder="Buscar por nombre o DNI..."
          value={q}
          onChange={(e) => setQ(e.target.value)}
          style={{ flex: 1, minWidth: 240 }}
        />
        <select value={status} onChange={(e) => setStatus(e.target.value as any)}>
          <option value="active">Activos</option>
          <option value="inactive">Inactivos</option>
          <option value="all">Todos</option>
        </select>
        <span className="portal-note">{filtered.length} de {list.length}</span>
      </div>
      {error && <div className="error-box">{error}</div>}
      <table className="data-table">
        <thead>
          <tr><th>Apellido y nombre</th><th>DNI</th><th>Tipo de socio</th><th>Obra social</th><th>Órdenes activas</th><th>Estado</th><th>Detalle</th></tr>
        </thead>
        <tbody>
          {filtered.map((a) => {
            const deps = (a.dependents || []).filter((d: any) => d.active);
            const orders = a.orders || [];
            const hasDetail = deps.length > 0 || orders.length > 0;
            return (
              <Fragment key={a.id}>
                <tr>
                  <td>{a.lastName} {a.firstName}</td>
                  <td>{a.dni}</td>
                  <td>{a.socioType || "Activo"}</td>
                  <td>{a.healthProvider || "—"}</td>
                  <td>{orders.length}</td>
                  <td>{a.status === "active" ? "Activo" : "Inactivo"}</td>
                  <td>
                    {hasDetail ? (
                      <button className="small-button" onClick={() => setOpen(open === a.id ? null : a.id)}>
                        {open === a.id ? "Ocultar" : "Ver"}
                      </button>
                    ) : "—"}
                  </td>
                </tr>
                {open === a.id && (
                  <tr>
                    <td colSpan={7} style={{ background: "var(--surface-2)" }}>
                      {orders.length > 0 && (
                        <div style={{ marginBottom: deps.length > 0 ? 10 : 0 }}>
                          <strong>Órdenes activas</strong>
                          {orders.map((o: any) => (
                            <div key={o.id}>
                              Orden N° {o.orderNumber} — {new Date(o.grantedAt).toLocaleDateString("es-AR")} — {o.pendingInstallments} de {o.installmentsCount} cuotas pendientes
                            </div>
                          ))}
                        </div>
                      )}
                      {deps.length > 0 && (
                        <div>
                          <strong>Familiares</strong>
                          {deps.map((d: any) => (
                            <div key={d.id}>
                              {d.fullName} — {d.parentesco || "Familiar"}{d.dni ? ` — DNI ${d.dni}` : ""}{d.healthProvider ? ` — Obra social: ${d.healthProvider}` : ""}
                            </div>
                          ))}
                        </div>
                      )}
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
          {filtered.length === 0 && <tr><td colSpan={7}>Sin resultados</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

const money = (n: number) => `$ ${Number(n || 0).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// Órdenes de compra FIRMADAS de los asociados de la empresa (solo lectura).
function Orders() {
  const now = new Date();
  const [month, setMonth] = useState(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`);
  const [list, setList] = useState<any[]>([]);
  const [q, setQ] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setError(null);
    setLoading(true);
    api.portalOrders(month).then(setList).catch((e) => setError(e.message)).finally(() => setLoading(false));
  }, [month]);

  const filtered = useMemo(() => {
    const tokens = fold(q.replace(/[,;]/g, " ")).split(/\s+/).filter(Boolean);
    if (tokens.length === 0) return list;
    return list.filter((o) => {
      const hay = fold(`${o.affiliate.lastName} ${o.affiliate.firstName} ${o.affiliate.dni} ${o.orderNumber || ""} ${o.loanType || ""}`);
      return tokens.every((t) => hay.includes(t));
    });
  }, [list, q]);

  async function pdf(id: number) {
    setError(null);
    try {
      await api.downloadPortalOrder(id);
    } catch (e: any) {
      setError(e.message || "No se pudo descargar");
    }
  }

  return (
    <div className="portal-card">
      <h3 style={{ marginTop: 0 }}>Órdenes de compra firmadas</h3>
      <p className="portal-note">
        Órdenes de compra firmadas por sus trabajadores. Podés descargar cada una en PDF. Dejá el mes vacío para ver todas.
      </p>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", marginBottom: 10 }}>
        <input
          placeholder="Buscar por nombre, DNI, N° de orden o comercio..."
          value={q}
          onChange={(e) => setQ(e.target.value)}
          style={{ flex: 1, minWidth: 240 }}
        />
        <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
        <span className="portal-note">{loading ? "Cargando..." : `${filtered.length} orden(es)`}</span>
      </div>
      {error && <div className="error-box">{error}</div>}
      <table className="data-table">
        <thead>
          <tr><th>Fecha</th><th>N° orden</th><th>Apellido y nombre</th><th>DNI</th><th>Comercio</th><th>Importe</th><th>Cuotas</th><th></th></tr>
        </thead>
        <tbody>
          {filtered.map((o) => (
            <tr key={o.id}>
              <td>{new Date(o.grantedAt).toLocaleDateString("es-AR")}</td>
              <td>{o.orderNumber || o.id}</td>
              <td>{o.affiliate.lastName} {o.affiliate.firstName}</td>
              <td>{o.affiliate.dni}</td>
              <td>{o.loanType || "—"}</td>
              <td>{money(o.amount)}</td>
              <td>{o.installmentsCount} x {money(o.installmentValue)}</td>
              <td><button className="small-button" onClick={() => pdf(o.id)}>Descargar PDF</button></td>
            </tr>
          ))}
          {filtered.length === 0 && !loading && <tr><td colSpan={8}>No hay órdenes firmadas para mostrar</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

// Comprobante del depósito de la liquidación (PDF o foto). La Mutual lo revisa.
function Deposits() {
  const now = new Date();
  const [month, setMonth] = useState(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [fileKey, setFileKey] = useState(0);
  const [list, setList] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = () => api.portalDeposits().then(setList).catch(() => {});
  useEffect(() => { load(); }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setOk(null);
    if (!file) {
      setError("Adjuntá el comprobante de depósito");
      return;
    }
    setSaving(true);
    try {
      await api.portalCreateDeposit({ month, amount: amount.trim(), note: note.trim() }, file);
      setAmount("");
      setNote("");
      setFile(null);
      setFileKey((k) => k + 1);
      setOk("Comprobante enviado. La Mutual lo va a revisar.");
      load();
    } catch (err: any) {
      setError(err.message || "No se pudo enviar el comprobante");
    }
    setSaving(false);
  }

  const statusText: Record<string, string> = { pendiente: "Pendiente de revisión", confirmado: "Confirmado", rechazado: "Rechazado" };

  return (
    <>
      <div className="portal-card">
        <h3 style={{ marginTop: 0 }}>Comprobante de depósito</h3>
        <p className="portal-note">Cargá el comprobante del depósito o transferencia que hicieron por la liquidación (PDF o foto, hasta 5 MB).</p>
        <form onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: 10, maxWidth: 520 }}>
          <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <span className="portal-note" style={{ margin: 0 }}>Liquidación del mes</span>
            <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} required />
          </label>
          <input placeholder="Importe depositado (opcional)" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
          <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <span className="portal-note" style={{ margin: 0 }}>Comprobante</span>
            <input key={fileKey} type="file" accept="application/pdf,image/png,image/jpeg" onChange={(e) => setFile(e.target.files?.[0] || null)} required />
          </label>
          <textarea placeholder="Observaciones (opcional)" value={note} maxLength={500} rows={2} onChange={(e) => setNote(e.target.value)} />
          {error && <div className="error-box">{error}</div>}
          {ok && <div className="portal-ok">{ok}</div>}
          <div><button type="submit" disabled={saving}>{saving ? "Enviando..." : "Enviar comprobante"}</button></div>
        </form>
      </div>

      <div className="portal-card">
        <h3 style={{ marginTop: 0 }}>Mis comprobantes</h3>
        <table className="data-table">
          <thead><tr><th>Enviado</th><th>Liquidación</th><th>Importe</th><th>Estado</th><th>Respuesta de la Mutual</th><th></th></tr></thead>
          <tbody>
            {list.map((d) => {
              const [yy, mm] = d.month.split("-").map(Number);
              return (
                <tr key={d.id}>
                  <td>{new Date(d.createdAt).toLocaleDateString("es-AR")}</td>
                  <td>{MONTHS[mm - 1]} {yy}</td>
                  <td>{d.amount ? money(d.amount) : "—"}</td>
                  <td>{statusText[d.status] || d.status}</td>
                  <td>{d.resolutionNote || "—"}</td>
                  <td><button className="small-button" onClick={() => api.downloadPortalDeposit(d.id).catch((e: any) => setError(e.message))}>Ver archivo</button></td>
                </tr>
              );
            })}
            {list.length === 0 && <tr><td colSpan={6}>Todavía no cargaste comprobantes</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}

const fmtSize = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

// Archivos que la Mutual le manda a la empresa, y lo que la empresa le devuelve (firmado, etc.).
function Documents({ onChanged }: { onChanged: () => void }) {
  const [list, setList] = useState<any[]>([]);
  const [title, setTitle] = useState("");
  const [note, setNote] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [fileKey, setFileKey] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = () => api.portalDocuments().then(setList).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  async function download(d: any) {
    setError(null);
    try {
      await api.downloadPortalDocument(d.id, d.fileName);
      load();
      onChanged();
    } catch (e: any) {
      setError(e.message || "No se pudo descargar");
    }
  }

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!file) return;
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      await api.portalUploadDocument({ title: title.trim(), note: note.trim() }, file);
      setTitle("");
      setNote("");
      setFile(null);
      setFileKey((k) => k + 1);
      setOk("Archivo enviado a la Mutual.");
      load();
    } catch (err: any) {
      setError(err.message || "No se pudo enviar el archivo");
    }
    setBusy(false);
  }

  const fromMutual = list.filter((d) => d.direction === "mutual");
  const fromUs = list.filter((d) => d.direction === "empresa");

  return (
    <>
      <div className="portal-card">
        <h3 style={{ marginTop: 0 }}>Documentos de la Mutual</h3>
        <p className="portal-note">Formularios y archivos que la Mutual te envía. Descargalos, completalos o firmalos y devolvelos desde acá abajo.</p>
        {error && <div className="error-box">{error}</div>}
        <table className="data-table">
          <thead><tr><th>Fecha</th><th>Título</th><th>Archivo</th><th></th></tr></thead>
          <tbody>
            {fromMutual.map((d) => (
              <tr key={d.id}>
                <td>{new Date(d.createdAt).toLocaleDateString("es-AR")}</td>
                <td>
                  <strong>{d.title}</strong> {!d.downloadedAt && <span className="portal-ok" style={{ padding: "1px 6px" }}>Nuevo</span>}
                  {d.note && <div className="portal-note" style={{ margin: 0 }}>{d.note}</div>}
                </td>
                <td>{d.fileName} · {fmtSize(d.size)}</td>
                <td><button className="small-button" onClick={() => download(d)}>Descargar</button></td>
              </tr>
            ))}
            {fromMutual.length === 0 && <tr><td colSpan={4}>La Mutual todavía no te envió documentos</td></tr>}
          </tbody>
        </table>
      </div>

      <div className="portal-card">
        <h3 style={{ marginTop: 0 }}>Enviar un archivo a la Mutual</h3>
        <p className="portal-note">Por ejemplo, el formulario o la orden firmada. PDF, foto, Word o Excel, hasta 10 MB.</p>
        <form onSubmit={send} style={{ display: "flex", flexDirection: "column", gap: 10, maxWidth: 520 }}>
          <input placeholder="Título (por ejemplo: Formulario de alta firmado)" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} />
          <input key={fileKey} type="file" accept=".pdf,.png,.jpg,.jpeg,.docx,.xlsx" onChange={(e) => setFile(e.target.files?.[0] || null)} required />
          <input placeholder="Mensaje (opcional)" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
          {ok && <div className="portal-ok">{ok}</div>}
          <div><button type="submit" disabled={busy || !file}>{busy ? "Enviando..." : "Enviar a la Mutual"}</button></div>
        </form>
        {fromUs.length > 0 && (
          <>
            <h4 style={{ marginBottom: 6 }}>Enviados por ustedes</h4>
            <table className="data-table">
              <thead><tr><th>Fecha</th><th>Título</th><th>Archivo</th><th>Estado</th></tr></thead>
              <tbody>
                {fromUs.map((d) => (
                  <tr key={d.id}>
                    <td>{new Date(d.createdAt).toLocaleDateString("es-AR")}</td>
                    <td>{d.title}</td>
                    <td>{d.fileName} · {fmtSize(d.size)}</td>
                    <td>{d.downloadedAt ? "Recibido por la Mutual" : "Enviado"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </div>
    </>
  );
}

// Mensajes con la Mutual (por ejemplo, pedidos de pago) y respuestas de la empresa.
function Messages({ onRead }: { onRead: () => void }) {
  const [list, setList] = useState<any[]>([]);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = () => api.portalMessages().then(setList).catch((e) => setError(e.message));
  useEffect(() => {
    load();
    // Al abrir la solapa, los mensajes de la Mutual quedan como leídos.
    api.portalMarkMessagesRead().then(onRead).catch(() => {});
  }, []);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      await api.portalSendMessage({ subject: subject.trim(), body: body.trim() });
      setSubject("");
      setBody("");
      setOk("Mensaje enviado a la Mutual.");
      load();
    } catch (err: any) {
      setError(err.message || "No se pudo enviar el mensaje");
    }
    setBusy(false);
  }

  return (
    <>
      <div className="portal-card">
        <h3 style={{ marginTop: 0 }}>Mensajes con la Mutual</h3>
        {error && <div className="error-box">{error}</div>}
        {list.map((m) => (
          <div key={m.id} style={{ borderTop: "1px solid var(--line)", padding: "10px 0" }}>
            <div>
              <strong>{m.subject}</strong>{" "}
              <span className="portal-note">
                — {m.direction === "mutual" ? "de la Mutual" : "enviado por ustedes"}, {new Date(m.createdAt).toLocaleString("es-AR")}
              </span>
            </div>
            <div style={{ whiteSpace: "pre-wrap", marginTop: 4 }}>{m.body}</div>
          </div>
        ))}
        {list.length === 0 && <p className="portal-note">Todavía no hay mensajes.</p>}
      </div>

      <div className="portal-card">
        <h3 style={{ marginTop: 0 }}>Escribir a la Mutual</h3>
        <form onSubmit={send} style={{ display: "flex", flexDirection: "column", gap: 10, maxWidth: 520 }}>
          <input placeholder="Asunto" value={subject} maxLength={120} onChange={(e) => setSubject(e.target.value)} required />
          <textarea placeholder="Mensaje" rows={4} value={body} maxLength={2000} onChange={(e) => setBody(e.target.value)} required />
          {ok && <div className="portal-ok">{ok}</div>}
          <div><button type="submit" disabled={busy || !subject.trim() || !body.trim()}>{busy ? "Enviando..." : "Enviar a la Mutual"}</button></div>
        </form>
      </div>
    </>
  );
}

function Liquidacion() {
  const now = new Date();
  const [month, setMonth] = useState(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function download() {
    setBusy(true);
    setError(null);
    try {
      await api.downloadPortalLiquidacion(month);
    } catch (e: any) {
      setError(e.message || "No se pudo descargar");
    }
    setBusy(false);
  }

  const [y, m] = month.split("-").map(Number);
  return (
    <>
    <div className="portal-card">
      <h3 style={{ marginTop: 0 }}>Liquidación mensual</h3>
      <p className="portal-note">
        Elegí el mes y descargá el Excel con el detalle a descontar de sus trabajadores. La columna SUELDO la completa la empresa.
      </p>
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
        <button disabled={busy || !month} onClick={download}>
          {busy ? "Generando..." : `Descargar liquidación de ${MONTHS[(m || 1) - 1]} ${y || ""}`}
        </button>
      </div>
      {error && <div className="error-box" style={{ marginTop: 10 }}>{error}</div>}
    </div>
    <Deposits />
    </>
  );
}

function Requests() {
  const [list, setList] = useState<any[]>([]);
  const [affiliates, setAffiliates] = useState<any[]>([]);
  const [type, setType] = useState<"alta" | "baja">("alta");
  const [form, setForm] = useState({ personName: "", personDni: "", affiliateId: "", note: "" });
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [fileKey, setFileKey] = useState(0);
  const [saving, setSaving] = useState(false);

  function load() {
    api.portalRequests().then(setList).catch(() => {});
  }
  useEffect(() => {
    load();
    api.portalAffiliates("active").then(setAffiliates).catch(() => {});
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setOk(null);
    if (type === "baja" && !file) {
      setError("Adjuntá el formulario de baja firmado");
      return;
    }
    setSaving(true);
    try {
      await api.portalCreateRequest(
        {
          type,
          ...(type === "baja"
            ? { affiliateId: Number(form.affiliateId) }
            : { personName: form.personName, personDni: form.personDni }),
          ...(form.note.trim() ? { note: form.note.trim() } : {}),
        },
        type === "baja" ? file : null
      );
      setForm({ personName: "", personDni: "", affiliateId: "", note: "" });
      setFile(null);
      setFileKey((k) => k + 1);
      setOk(type === "baja" ? "Baja enviada con su formulario. La Mutual la va a procesar." : "Aviso enviado. La Mutual te va a enviar el formulario de alta.");
      load();
    } catch (err: any) {
      setError(err.message || "No se pudo enviar");
    }
    setSaving(false);
  }

  const statusText: Record<string, string> = { pendiente: "Pendiente", resuelta: "Resuelta", rechazada: "Rechazada" };

  return (
    <>
      <div className="portal-card">
        <h3 style={{ marginTop: 0 }}>Avisar un alta o una baja</h3>
        <p className="portal-note">
          Las altas y bajas las realiza únicamente la Mutual. Para una <strong>baja</strong>, adjuntá el formulario de baja firmado.
          Para un <strong>alta</strong>, avisá los datos y la Mutual te envía el formulario de alta. Verás el estado acá abajo.
        </p>
        <form onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: 10, maxWidth: 520 }}>
          <div>
            <label style={{ marginRight: 16 }}>
              <input type="radio" checked={type === "alta"} onChange={() => setType("alta")} /> Alta (nuevo trabajador)
            </label>
            <label>
              <input type="radio" checked={type === "baja"} onChange={() => setType("baja")} /> Baja
            </label>
          </div>
          {type === "alta" ? (
            <>
              <input placeholder="Apellido y nombre" value={form.personName} onChange={(e) => setForm({ ...form, personName: e.target.value })} required />
              <input placeholder="DNI" value={form.personDni} onChange={(e) => setForm({ ...form, personDni: e.target.value })} required />
            </>
          ) : (
            <select value={form.affiliateId} onChange={(e) => setForm({ ...form, affiliateId: e.target.value })} required>
              <option value="">Elegí el trabajador...</option>
              {affiliates.map((a) => (
                <option key={a.id} value={a.id}>{a.lastName} {a.firstName} — DNI {a.dni}</option>
              ))}
            </select>
          )}
          {type === "baja" && (
            <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <span className="portal-note" style={{ margin: 0 }}>Formulario de baja firmado (PDF o foto, hasta 5 MB)</span>
              <input
                key={fileKey}
                type="file"
                accept="application/pdf,image/png,image/jpeg"
                onChange={(e) => setFile(e.target.files?.[0] || null)}
                required
              />
            </label>
          )}
          <textarea
            placeholder={type === "alta" ? "Observaciones (fecha de ingreso, puesto, etc.)" : "Observaciones (fecha de egreso, motivo, etc.)"}
            value={form.note}
            maxLength={500}
            rows={3}
            onChange={(e) => setForm({ ...form, note: e.target.value })}
          />
          {error && <div className="error-box">{error}</div>}
          {ok && <div className="portal-ok">{ok}</div>}
          <div><button type="submit" disabled={saving}>{saving ? "Enviando..." : type === "baja" ? "Enviar baja" : "Avisar alta"}</button></div>
        </form>
      </div>

      <div className="portal-card">
        <h3 style={{ marginTop: 0 }}>Mis solicitudes</h3>
        <table className="data-table">
          <thead><tr><th>Fecha</th><th>Tipo</th><th>Persona</th><th>DNI</th><th>Estado</th><th>Respuesta de la Mutual</th></tr></thead>
          <tbody>
            {list.map((r) => (
              <tr key={r.id}>
                <td>{new Date(r.createdAt).toLocaleDateString("es-AR")}</td>
                <td>{r.type === "alta" ? "Alta" : "Baja"}</td>
                <td>{r.personName}</td>
                <td>{r.personDni}</td>
                <td>{statusText[r.status] || r.status}</td>
                <td>{r.resolutionNote || "—"}</td>
              </tr>
            ))}
            {list.length === 0 && <tr><td colSpan={6}>Todavía no enviaste solicitudes</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
