import { can } from "../utils/permissions";
import { useEffect, useState } from "react";
import PortalAccess from "../components/PortalAccess";
import CompanyDocuments from "../components/CompanyDocuments";
import CompanyMessages from "../components/CompanyMessages";
import { hasPermission } from "../utils/permissions";
import { useNavigate } from "react-router-dom";
import { api } from "../api/client";
import { affiliateStatusLabels, translate } from "../utils/labels";

export default function Companies() {
  const canManage = can("companies.manage");
  const [companies, setCompanies] = useState<any[]>([]);
  const [selected, setSelected] = useState<any | null>(null);
  const [showForm, setShowForm] = useState(false);
  const emptyForm = () => ({ name: "", cuit: "", address: "", phone: "", email: "", contactName: "", contactEmail: "", contactMobile: "", billingStartMonth: new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 7) });
  const [form, setForm] = useState(emptyForm());
  const [search, setSearch] = useState("");
  // Por defecto se muestran solo las empresas activas.
  const [statusFilter, setStatusFilter] = useState<"" | "active" | "inactive">("active");
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();
  const [importing, setImporting] = useState(false);
  const [importMsg, setImportMsg] = useState<string | null>(null);
  const [importErrors, setImportErrors] = useState<any[]>([]);

  async function handleImport(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setImporting(true);
    setImportMsg(null);
    setImportErrors([]);
    try {
      const r = await api.importCompanies(file);
      setImportMsg(`Empresas: ${r.created} nuevas, ${r.updated} actualizadas.`);
      setImportErrors(r.errors || []);
      load();
    } catch (err: any) {
      setImportMsg(err.message || "No se pudo importar el archivo");
    } finally {
      setImporting(false);
      e.target.value = "";
    }
  }
  const [liqMonth, setLiqMonth] = useState(new Date().toISOString().slice(0, 7));
  const [liqError, setLiqError] = useState<string | null>(null);

  async function handleLiquidacion() {
    setLiqError(null);
    try {
      await api.downloadCompanyLiquidacion(selected.id, selected.name, liqMonth);
    } catch (err: any) {
      setLiqError(err.message || "No se pudo generar la liquidación");
    }
  }

  const [startMonth, setStartMonth] = useState("");
  useEffect(() => { setStartMonth(selected?.billingStartMonth || ""); }, [selected?.id, selected?.billingStartMonth]);
  async function saveStartMonth() {
    if (!selected) return;
    try {
      await api.updateCompany(selected.id, { billingStartMonth: startMonth || null });
      window.alert(startMonth ? `Listo: se liquida desde ${startMonth}.` : "Listo: sin límite de meses.");
      openCompany(selected.id);
      load();
    } catch (err: any) {
      window.alert(err.message || "No se pudo guardar");
    }
  }

  function load() {
    api.listCompanies().then(setCompanies).catch(() => {});
  }
  useEffect(load, []);

  async function openCompany(id: number) {
    const detail = await api.getCompany(id);
    setSelected(detail);
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await api.createCompany({ ...form, billingStartMonth: form.billingStartMonth || null });
      setShowForm(false);
      setForm(emptyForm());
      load();
    } catch (err: any) {
      setError(err.message || "No se pudo crear la empresa");
    }
  }

  async function handleDelete() {
    if (!selected) return;
    const typed = window.prompt(
      `Vas a ELIMINAR la empresa "${selected.name}". Esto no se puede deshacer.\n\nPara confirmar, escribí el nombre exacto de la empresa:`
    );
    if (typed === null) return;
    setError(null);
    try {
      await api.deleteCompany(selected.id, typed);
      setSelected(null);
      load();
    } catch (err: any) {
      window.alert(err.message || "No se pudo eliminar la empresa");
    }
  }

  async function handleToggle(id: number) {
    await api.toggleCompanyActive(id);
    load();
    if (selected?.id === id) openCompany(id);
  }

  const fold = (s: any) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const terms = fold(search.replace(/[,;]/g, " ")).split(/\s+/).filter(Boolean);
  const visibleCompanies = companies.filter((c) => {
    if (statusFilter === "active" && !c.active) return false;
    if (statusFilter === "inactive" && c.active) return false;
    const hay = fold([c.name, c.cuit, c.contactName, c.phone, c.email].join(" "));
    return terms.every((t) => hay.includes(t));
  });

  if (selected) {
    return (
      <div>
        <button className="link-button-dark" onClick={() => setSelected(null)}>← Volver a empresas</button>
        <div className="page-header">
          <h1>{selected.name}</h1>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <span className={`badge badge-${selected.active ? "active" : "inactive"}`}>
              {selected.active ? "Activa" : "Inactiva"}
            </span>
            <button className="small-button" onClick={() => api.downloadCompanyReportExcel(selected.id, selected.name)}>
              Descargar Excel
            </button>
            <button className="small-button" onClick={() => api.downloadCompanyReportPdf(selected.id, selected.name)}>
              Descargar PDF
            </button>
            {localStorage.getItem("role") === "Administrador" && (
              <button className="small-button" style={{ color: "var(--bad-text)" }} onClick={handleDelete}>
                Eliminar empresa
              </button>
            )}
          </div>
        </div>
        <div className="inline-form" style={{ marginBottom: 16 }}>
          <strong>Liquidación mensual para la empresa</strong>
          <input type="month" value={liqMonth} onChange={(e) => setLiqMonth(e.target.value)} />
          <button className="small-button" onClick={handleLiquidacion} disabled={!liqMonth}>
            Descargar liquidación (Excel)
          </button>
          {liqError && <div className="error-box">{liqError}</div>}
          <span className="note" style={{ margin: 0 }}>
            Cuotas de órdenes de compra que vencen en ese mes y siguen impagas, de los asociados activos.
          </span>
        </div>
        <dl className="data-list" style={{ marginBottom: 24 }}>
          <dt>CUIT</dt><dd>{selected.cuit || "—"}</dd>
          <dt>Dirección</dt><dd>{selected.address || "—"}</dd>
          <dt>Teléfono</dt><dd>{selected.phone || "—"}</dd>
          <dt>Email</dt><dd style={{ whiteSpace: "pre-line" }}>{selected.email || "—"}</dd>
          <dt>Contacto</dt><dd style={{ whiteSpace: "pre-line" }}>{selected.contactName || "—"}</dd>
          <dt>Email de contacto</dt><dd style={{ whiteSpace: "pre-line" }}>{selected.contactEmail || "—"}</dd>
          <dt>Celular de contacto</dt><dd style={{ whiteSpace: "pre-line" }}>{selected.contactMobile || "—"}</dd>
          <dt>Se liquida desde</dt>
          <dd>
            {canManage ? (
              <span style={{ display: "inline-flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                <input type="month" value={startMonth} onChange={(e) => setStartMonth(e.target.value)} />
                <button className="small-button" onClick={saveStartMonth}>Guardar</button>
                <span className="note" style={{ margin: 0 }}>Los meses anteriores no se liquidan ni se cobran. Vacío = sin límite.</span>
              </span>
            ) : (selected.billingStartMonth || "Sin límite")}
          </dd>
        </dl>

        {hasPermission("users.manage") && <PortalAccess companyId={selected.id} companyActive={selected.active} />}
        <CompanyMessages companyId={selected.id} companyName={selected.name} canManage={canManage} />
        <CompanyDocuments companyId={selected.id} canManage={canManage} />

        <h3>Asociados activos en esta empresa ({selected.affiliates.length})</h3>
        <table className="data-table">
          <thead><tr><th>N°</th><th>Apellido y nombre</th><th>DNI</th><th>Estado</th></tr></thead>
          <tbody>
            {selected.affiliates.map((a: any) => (
              <tr key={a.id} className="clickable-row" onClick={() => navigate(`/afiliados/${a.id}`)}>
                <td>{a.affiliateNumber}</td>
                <td>{a.lastName} {a.firstName}</td>
                <td>{a.dni}</td>
                <td><span className={`badge badge-${a.status}`}>{translate(affiliateStatusLabels, a.status)}</span></td>
              </tr>
            ))}
            {selected.affiliates.length === 0 && (
              <tr><td colSpan={4}>Todavía no hay asociados cargados con esta empresa.</td></tr>
            )}
          </tbody>
        </table>

        <p className="note" style={{ marginTop: 16 }}>
          Los beneficios en los que esta empresa figure como proveedor se van a listar acá
          cuando se incorpore el módulo de beneficios.
        </p>

        {canManage && (
          <button className="small-button" style={{ marginTop: 16 }} onClick={() => handleToggle(selected.id)}>
            {selected.active ? "Desactivar empresa" : "Activar empresa"}
          </button>
        )}
      </div>
    );
  }

  return (
    <div>
      <div className="page-header">
        <h1>Empresas</h1>
        <div style={{ display: "flex", gap: 8 }}>
          {canManage && (
            <label className="small-button" style={{ cursor: "pointer" }}>
              {importing ? "Importando..." : "Importar Excel"}
              <input type="file" accept=".xlsx,.xls" onChange={handleImport} disabled={importing} style={{ display: "none" }} />
            </label>
          )}
          {canManage && <button onClick={() => setShowForm((v) => !v)}>{showForm ? "Cancelar" : "Nueva empresa"}</button>}
        </div>
      </div>
      {importMsg && (
        <div className="tab-panel" style={{ marginBottom: 16 }}>
          <p>{importMsg}</p>
          {importErrors.length > 0 && (
            <ul>{importErrors.map((er, i) => <li key={i}>Fila {er.row}: {er.reason}</li>)}</ul>
          )}
        </div>
      )}
      <p className="note">
        Empresas donde trabajan los asociados, usadas para el descuento por recibo de sueldo.
      </p>

      {showForm && (
        <form className="inline-form" onSubmit={handleCreate}>
          <input placeholder="Nombre de la empresa" value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })} required />
          <input placeholder="CUIT" value={form.cuit}
            onChange={(e) => setForm({ ...form, cuit: e.target.value })} />
          <input placeholder="Dirección" value={form.address}
            onChange={(e) => setForm({ ...form, address: e.target.value })} />
          <input placeholder="Teléfono" value={form.phone}
            onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          <input placeholder="Email de la empresa" value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })} />
          <input placeholder="Contacto (nombre)" value={form.contactName}
            onChange={(e) => setForm({ ...form, contactName: e.target.value })} />
          <input placeholder="Email de contacto" value={form.contactEmail}
            onChange={(e) => setForm({ ...form, contactEmail: e.target.value })} />
          <input placeholder="Celular de contacto" value={form.contactMobile}
            onChange={(e) => setForm({ ...form, contactMobile: e.target.value })} />
          <label className="note" style={{ margin: 0 }}>Se liquida desde
            <input type="month" value={form.billingStartMonth} style={{ marginLeft: 6 }}
              onChange={(e) => setForm({ ...form, billingStartMonth: e.target.value })} />
          </label>
          {error && <div className="error-box">{error}</div>}
          <button type="submit">Guardar</button>
        </form>
      )}

      <div style={{ display: "flex", gap: 8, margin: "12px 0", flexWrap: "wrap" }}>
        <input
          placeholder="Buscar por nombre, CUIT, contacto o teléfono"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{ minWidth: 300 }}
        />
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as any)} aria-label="Filtrar por estado">
          <option value="active">Activas</option>
          <option value="inactive">Inactivas</option>
          <option value="">Todas</option>
        </select>
      </div>
      <p className="note">{visibleCompanies.length} empresa(s){statusFilter === "active" ? " activa(s)" : statusFilter === "inactive" ? " inactiva(s)" : ""}</p>

      <table className="data-table">
        <thead><tr><th>Nombre</th><th>CUIT</th><th>Contacto</th><th>Teléfono</th><th>Estado</th></tr></thead>
        <tbody>
          {visibleCompanies.map((c) => (
            <tr key={c.id} className="clickable-row" onClick={() => openCompany(c.id)}>
              <td>{c.name}</td>
              <td>{c.cuit || "—"}</td>
              <td>{c.contactName || "—"}</td>
              <td>{c.phone || "—"}</td>
              <td><span className={`badge badge-${c.active ? "active" : "inactive"}`}>{c.active ? "Activa" : "Inactiva"}</span></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
