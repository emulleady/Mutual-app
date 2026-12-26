import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { hasPermission } from "../utils/permissions";
import ServicesEditor from "../components/ServicesEditor";
import { api } from "../api/client";
import LoanPanel from "../components/LoanPanel";
import { affiliateStatusLabels, translate } from "../utils/labels";

// La fecha de nacimiento es un dia calendario guardado a medianoche UTC: se muestra en UTC
// para que no se corra un dia hacia atras (Argentina es UTC-3).
const fmtDateOnly = (v: any) => (v ? new Date(v).toLocaleDateString("es-AR", { timeZone: "UTC" }) : "—");
// La cobertura es un numero (porcentaje). Los valores viejos con texto se muestran como estan.
const fmtCoverage = (v: any) => (v == null || v === "" ? "—" : isNaN(Number(v)) ? String(v) : `${Number(v)}%`);
const numericOrEmpty = (v: any) => (v != null && v !== "" && !isNaN(Number(v)) ? String(v) : "");

type Tab = "resumen" | "datos" | "prestamos" | "familiares" | "historial";

const EMPTY_DEP_FORM = {
  fullName: "", dni: "", cuil: "", dependentNumber: "", parentesco: "Cónyuge", parentescoOtro: "", socioType: "", medifeFee: "", birthDate: "",
  healthProvider: "", coveragePercentage: "",
  address: "", addressNumber: "", addressType: "", floorApt: "", locality: "", province: "", phone: "", email: "",
};

export default function AffiliateProfile() {
  const { id } = useParams();
  const [affiliate, setAffiliate] = useState<any | null>(null);
  const [tab, setTab] = useState<Tab>(() => {
    const t = new URLSearchParams(window.location.search).get("tab");
    return t === "prestamos" || t === "familiares" || t === "historial" || t === "datos" ? (t as Tab) : "resumen";
  });
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<any>({});
  const [error, setError] = useState<string | null>(null);
  const [companies, setCompanies] = useState<any[]>([]);
  const [showDependentForm, setShowDependentForm] = useState(false);
  const [dependentForm, setDependentForm] = useState({ ...EMPTY_DEP_FORM });
  const [editingDepId, setEditingDepId] = useState<number | null>(null);
  const [dependentError, setDependentError] = useState<string | null>(null);
  const [membershipFees, setMembershipFees] = useState<any[]>([]);
  const [serviceCatalog, setServiceCatalog] = useState<any[]>([]);

  function load() {
    if (id) api.getAffiliate(Number(id)).then(setAffiliate).catch(() => {});
  }

  useEffect(load, [id]);
  useEffect(() => { api.listCompanies().then(setCompanies).catch(() => {}); }, []);
  useEffect(() => { api.getMembershipFees().then(setMembershipFees).catch(() => {}); }, []);
  useEffect(() => { api.getServiceTypes().then((l: any[]) => setServiceCatalog(l.filter((t) => t.active))).catch(() => {}); }, []);

  // Al cambiar el tipo de socio, el valor de cuota pasa al que está configurado
  // en Configuración para ese tipo (se puede corregir a mano después). Si ese
  // tipo no tiene valor configurado, se deja lo que había.
  function handleSocioTypeChange(value: string) {
    const match = membershipFees.find((f) => f.socioType === value);
    setForm((f: any) => ({
      ...f,
      socioType: value,
      feeAmount: match ? String(match.feeAmount) : f.feeAmount,
    }));
  }

  function startEditing() {
    setForm({
      affiliateNumber: affiliate.affiliateNumber,
      firstName: affiliate.firstName,
      lastName: affiliate.lastName,
      dni: affiliate.dni,
      cuil: affiliate.cuil || "",
      address: affiliate.address || "",
      addressNumber: affiliate.addressNumber || "",
      addressType: affiliate.addressType || "",
      floorApt: affiliate.floorApt || "",
      locality: affiliate.locality || "",
      province: affiliate.province || "",
      phone: affiliate.phone || "",
      email: affiliate.email || "",
      birthDate: affiliate.birthDate ? affiliate.birthDate.slice(0, 10) : "",
      companyId: affiliate.companyId ?? "",
      yacimiento: affiliate.yacimiento || "",
      puesto: affiliate.puesto || "",
      healthProvider: affiliate.healthProvider || "",
      coveragePercentage: numericOrEmpty(affiliate.coveragePercentage),
      socioType: affiliate.socioType || "",
      feeAmount: affiliate.feeAmount != null ? String(affiliate.feeAmount) : "",
      medifeFee: affiliate.medifeFee != null ? String(affiliate.medifeFee) : "",
      medifeSignedAt: affiliate.medifeSignedAt ? String(affiliate.medifeSignedAt).slice(0, 10) : "",
      membershipDate: (affiliate.membershipDate || affiliate.createdAt)
        ? (affiliate.membershipDate || affiliate.createdAt).slice(0, 10)
        : "",
    });
    setError(null);
    setEditing(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await api.updateAffiliate(affiliate.id, {
        ...form,
        birthDate: form.birthDate ? new Date(form.birthDate).toISOString() : null,
        membershipDate: form.membershipDate ? new Date(form.membershipDate).toISOString() : null,
        companyId: form.companyId ? Number(form.companyId) : null,
        feeAmount: form.feeAmount ? Number(form.feeAmount) : null,
        medifeFee: form.medifeFee ? Number(form.medifeFee) : null,
        medifeSignedAt: form.medifeSignedAt ? new Date(form.medifeSignedAt).toISOString() : null,
      });
      setEditing(false);
      load();
    } catch (err: any) {
      setError(err.message || "No se pudieron guardar los cambios");
    }
  }

  const today = new Date().toISOString().slice(0, 10);
  const [statusDialog, setStatusDialog] = useState<null | { date: string; companyId: string; note: string }>(null);
  const [statusError, setStatusError] = useState<string | null>(null);

  function handleToggleStatus() {
    setStatusError(null);
    setStatusDialog({ date: today, companyId: affiliate.companyId ? String(affiliate.companyId) : "", note: "" });
  }

  async function confirmStatusChange(e: React.FormEvent) {
    e.preventDefault();
    if (!statusDialog) return;
    try {
      if (affiliate.status === "active") {
        await api.deactivateAffiliate(affiliate.id, { date: statusDialog.date, note: statusDialog.note });
      } else {
        await api.activateAffiliate(affiliate.id, {
          date: statusDialog.date,
          companyId: statusDialog.companyId ? Number(statusDialog.companyId) : null,
          note: statusDialog.note,
        });
      }
      setStatusDialog(null);
      load();
    } catch (err: any) {
      setStatusError(err.message || "No se pudo guardar");
    }
  }

  async function handleDownloadLiquidacion() {
    const obraSocial = Number(window.prompt("Monto adeudado de Obra Social (dejar 0 si no aplica)", "0")) || 0;
    const cuotaMutual = Number(window.prompt("Monto de Cuota Mutual adeudada (dejar 0 si no aplica)", "0")) || 0;
    // El sueldo bruto lo completa la empresa en la planilla y el 1% se calcula solo.
    const sueldoBruto = 0;
    await api.downloadLiquidacion(
      affiliate.id,
      `${affiliate.lastName}-${affiliate.firstName}`,
      { obraSocial, cuotaMutual, sueldoBruto }
    );
  }

  async function handleAddDependent(e: React.FormEvent) {
    e.preventDefault();
    setDependentError(null);
    const parentesco = dependentForm.parentesco === "Otro" ? dependentForm.parentescoOtro : dependentForm.parentesco;
    if (!parentesco) {
      setDependentError("Indicá el parentesco");
      return;
    }
    try {
      const call = (payload: Record<string, unknown>) =>
        editingDepId
          ? api.updateDependent(affiliate.id, editingDepId, payload)
          : api.createDependent(affiliate.id, payload);
      await call({
        fullName: dependentForm.fullName,
        dni: dependentForm.dni || null,
        cuil: dependentForm.cuil || null,
        dependentNumber: dependentForm.dependentNumber || null,
        parentesco,
        socioType: dependentForm.socioType || null,
        medifeFee: dependentForm.medifeFee ? Number(dependentForm.medifeFee) : null,
        birthDate: dependentForm.birthDate ? new Date(dependentForm.birthDate).toISOString() : null,
        healthProvider: dependentForm.healthProvider || null,
        coveragePercentage: dependentForm.coveragePercentage || null,
        address: dependentForm.address || null,
        addressNumber: dependentForm.addressNumber || null,
        addressType: dependentForm.addressType || null,
        floorApt: dependentForm.floorApt || null,
        locality: dependentForm.locality || null,
        province: dependentForm.province || null,
        phone: dependentForm.phone || null,
        email: dependentForm.email || null,
      });
      setShowDependentForm(false);
      setEditingDepId(null);
      setDependentForm(EMPTY_DEP_FORM);
      load();
    } catch (err: any) {
      setDependentError(err.message || "No se pudo agregar el familiar");
    }
  }

  function startEditDependent(d: any) {
    const known = ["Cónyuge", "Esposo/a", "Hijo/a", "Concubino/a", "Hijastro/a"];
    const isKnown = known.includes(d.parentesco);
    setDependentError(null);
    setEditingDepId(d.id);
    setDependentForm({
      fullName: d.fullName || "",
      dni: d.dni || "",
      cuil: d.cuil || "",
      dependentNumber: d.dependentNumber || "",
      parentesco: isKnown ? d.parentesco : "Otro",
      parentescoOtro: isKnown ? "" : d.parentesco || "",
      socioType: d.socioType || "",
      medifeFee: d.medifeFee != null ? String(d.medifeFee) : "",
      birthDate: d.birthDate ? String(d.birthDate).slice(0, 10) : "",
      healthProvider: d.healthProvider || "",
      coveragePercentage: numericOrEmpty(d.coveragePercentage),
      address: d.address || "",
      addressNumber: d.addressNumber || "",
      addressType: d.addressType || "",
      floorApt: d.floorApt || "",
      locality: d.locality || "",
      province: d.province || "",
      phone: d.phone || "",
      email: d.email || "",
    });
    setShowDependentForm(true);
  }

  async function toggleDependentActive(d: any) {
    const next = !(d.active !== false);
    const msg = next ? `¿Reactivar a ${d.fullName}?` : `¿Dar de baja a ${d.fullName}? Deja de sumar cuota social.`;
    if (!window.confirm(msg)) return;
    try {
      await api.updateDependent(affiliate.id, d.id, { active: next });
      load();
    } catch (err: any) {
      setDependentError(err.message || "No se pudo actualizar el familiar");
    }
  }

  if (!affiliate) return <p>Cargando...</p>;

  return (
    <div>
      <div className="affiliate-header">
        <div>
          <h1>{affiliate.lastName} {affiliate.firstName}</h1>
          <p>DNI: {affiliate.dni} — N° de asociado: {affiliate.affiliateNumber}</p>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <span className={`badge badge-${affiliate.status}`}>{translate(affiliateStatusLabels, affiliate.status)}</span>
          <button className="small-button" onClick={() => api.downloadFichaAlta(affiliate.id, `${affiliate.lastName}-${affiliate.firstName}`)}>
            Ficha de Alta (PDF)
          </button>
          <button className="small-button" onClick={handleDownloadLiquidacion}>
            Liquidación (Excel)
          </button>
          <button className="small-button" onClick={handleToggleStatus}>
            {affiliate.status === "active" ? "Dar de baja" : "Reactivar"}
          </button>
        </div>
      </div>

      <div className="tabs">
        <button className={tab === "resumen" ? "active" : ""} onClick={() => setTab("resumen")}>Resumen</button>
        <button className={tab === "datos" ? "active" : ""} onClick={() => setTab("datos")}>Datos personales</button>
        {hasPermission("orders.view") && <button className={tab === "prestamos" ? "active" : ""} onClick={() => setTab("prestamos")}>Órdenes de compra</button>}
        <button className={tab === "familiares" ? "active" : ""} onClick={() => setTab("familiares")}>Familiares</button>
        <button className={tab === "historial" ? "active" : ""} onClick={() => setTab("historial")}>Historial</button>
      </div>

      {statusDialog && (
        <form onSubmit={confirmStatusChange} className="tab-panel" style={{ border: "1px solid #ccc", borderRadius: 8, padding: 16, marginBottom: 16 }}>
          <h3>{affiliate.status === "active" ? "Dar de baja" : "Re-alta del asociado"}</h3>
          <p style={{ fontSize: 13, opacity: 0.8 }}>
            {affiliate.status === "active"
              ? "Se conserva todo su historial (órdenes, pagos, eventos)."
              : "Es el mismo asociado: se conserva todo su historial anterior. Indicá la fecha real de alta y, si cambió, la nueva empresa."}
          </p>
          <label>
            {affiliate.status === "active" ? "Fecha de baja" : "Fecha real de alta"}
            <input type="date" required max={today} value={statusDialog.date}
              onChange={(e) => setStatusDialog({ ...statusDialog, date: e.target.value })} />
          </label>
          {affiliate.status !== "active" && (
            <label>
              Empresa
              <select value={statusDialog.companyId} onChange={(e) => setStatusDialog({ ...statusDialog, companyId: e.target.value })}>
                <option value="">Sin empresa</option>
                {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
          )}
          <label>
            Nota (opcional)
            <input type="text" value={statusDialog.note} onChange={(e) => setStatusDialog({ ...statusDialog, note: e.target.value })} />
          </label>
          {statusError && <p className="error">{statusError}</p>}
          <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
            <button type="submit" className="small-button">Confirmar</button>
            <button type="button" className="small-button" onClick={() => setStatusDialog(null)}>Cancelar</button>
          </div>
        </form>
      )}

      {tab === "resumen" && (
        <div className="tab-panel">
          <p>Sucursal: {affiliate.branch?.name || "—"}</p>
          <p>Empresa donde trabaja: {affiliate.company?.name || "—"}</p>
          <p>Yacimiento: {affiliate.yacimiento || "—"} — Puesto: {affiliate.puesto || "—"}</p>
          <p>Obra social: {affiliate.healthProvider || "—"} ({fmtCoverage(affiliate.coveragePercentage)})</p>
          <p>Familiares a cargo: {affiliate.dependents?.length ?? 0}</p>
          <p>Asociado desde: {new Date(affiliate.membershipDate || affiliate.createdAt).toLocaleDateString("es-AR")}</p>
          <p className="note">
            Los módulos de servicios y beneficios se incorporan en las etapas
            siguientes del proyecto y se sumarán a este resumen.
          </p>
        </div>
      )}

      {tab === "datos" && (
        <div className="tab-panel">
          {!editing ? (
            <>
              <dl className="data-list">
                <dt>Nombre</dt><dd>{affiliate.firstName}</dd>
                <dt>Apellido</dt><dd>{affiliate.lastName}</dd>
                <dt>DNI</dt><dd>{affiliate.dni}</dd>
                <dt>CUIL</dt><dd>{affiliate.cuil || "—"}</dd>
                <dt>Fecha de nacimiento</dt>
                <dd>{fmtDateOnly(affiliate.birthDate)}</dd>
                <dt>Dirección</dt><dd>{affiliate.address || "—"} {affiliate.addressNumber ? `N° ${affiliate.addressNumber}` : ""} {affiliate.addressType ? `(${affiliate.addressType})` : ""} {affiliate.floorApt ? `- Piso ${affiliate.floorApt}` : ""}</dd>
                <dt>Tipo de socio</dt><dd>{affiliate.socioType || "—"}</dd>
                <dt>Valor de cuota</dt><dd>{affiliate.feeAmount != null ? `$${affiliate.feeAmount.toLocaleString("es-AR")}` : "—"}</dd>
                <dt>Firma cobertura Medife</dt><dd>{affiliate.medifeSignedAt ? new Date(affiliate.medifeSignedAt).toLocaleDateString("es-AR", { timeZone: "UTC" }) : "—"}</dd>
                <dt>Cuota Medife</dt><dd>{affiliate.medifeFee != null ? `$${affiliate.medifeFee.toLocaleString("es-AR")}` : "—"}</dd>
                <dt>Localidad</dt><dd>{affiliate.locality || "—"}, {affiliate.province || "—"}</dd>
                <dt>Teléfono</dt><dd>{affiliate.phone || "—"}</dd>
                <dt>Email</dt><dd>{affiliate.email || "—"}</dd>
                <dt>Empresa</dt><dd>{affiliate.company?.name || "—"}</dd>
                <dt>Yacimiento</dt><dd>{affiliate.yacimiento || "—"}</dd>
                <dt>Puesto</dt><dd>{affiliate.puesto || "—"}</dd>
                <dt>Obra social</dt><dd>{affiliate.healthProvider || "—"} ({fmtCoverage(affiliate.coveragePercentage)})</dd>
                <dt>Fecha de Asociación</dt>
                <dd>{new Date(affiliate.membershipDate || affiliate.createdAt).toLocaleDateString("es-AR")}</dd>
              </dl>
              <button style={{ marginTop: 16 }} onClick={startEditing}>Editar datos</button>
            </>
          ) : (
            <form className="inline-form" onSubmit={handleSave} style={{ flexDirection: "column", alignItems: "stretch" }}>
              {localStorage.getItem("role") === "Administrador" && (
                <>
                  <label>N° de Asociado</label>
                  <input value={form.affiliateNumber} onChange={(e) => setForm({ ...form, affiliateNumber: e.target.value })} required />
                  <label>Fecha de Asociación</label>
                  <input type="date" value={form.membershipDate} onChange={(e) => setForm({ ...form, membershipDate: e.target.value })} />
                </>
              )}
              <label>Nombre</label>
              <input value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} required />
              <label>Apellido</label>
              <input value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} required />
              <label>DNI</label>
              <input value={form.dni} onChange={(e) => setForm({ ...form, dni: e.target.value })} required />
              <label>CUIL</label>
              <input value={form.cuil} onChange={(e) => setForm({ ...form, cuil: e.target.value })} />
              <label>Fecha de nacimiento</label>
              <input type="date" value={form.birthDate} onChange={(e) => setForm({ ...form, birthDate: e.target.value })} />
              <label>Dirección (calle)</label>
              <input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
              <label>N° de puerta</label>
              <input value={form.addressNumber} onChange={(e) => setForm({ ...form, addressNumber: e.target.value })} />
              <label>Tipo</label>
              <select value={form.addressType} onChange={(e) => setForm({ ...form, addressType: e.target.value })}>
                <option value="">Sin especificar</option>
                <option value="Casa">Casa</option>
                <option value="Dpto">Dpto.</option>
              </select>
              <label>Piso y Dpto</label>
              <input value={form.floorApt} onChange={(e) => setForm({ ...form, floorApt: e.target.value })} />
              <label>Localidad</label>
              <input value={form.locality} onChange={(e) => setForm({ ...form, locality: e.target.value })} />
              <label>Provincia</label>
              <input value={form.province} onChange={(e) => setForm({ ...form, province: e.target.value })} />
              <label>Teléfono</label>
              <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
              <label>Email</label>
              <input value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
              <label>Empresa donde trabaja</label>
              <select value={form.companyId} onChange={(e) => setForm({ ...form, companyId: e.target.value })}>
                <option value="">Sin empresa asignada</option>
                {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <label>Yacimiento</label>
              <input value={form.yacimiento} onChange={(e) => setForm({ ...form, yacimiento: e.target.value })} />
              <label>Puesto</label>
              <input value={form.puesto} onChange={(e) => setForm({ ...form, puesto: e.target.value })} />
              <label>Obra social</label>
              <input value={form.healthProvider} onChange={(e) => setForm({ ...form, healthProvider: e.target.value })} />
              <label>Cobertura (%)</label>
              <input type="number" min="0" max="100" step="0.01" placeholder="Ej: 100" value={form.coveragePercentage}
                onChange={(e) => setForm({ ...form, coveragePercentage: e.target.value })} />
              <label>Tipo de socio</label>
              <select value={form.socioType} onChange={(e) => handleSocioTypeChange(e.target.value)}>
                <option value="">Sin especificar</option>
                <option value="Activo">Activo</option>
                <option value="Adherente">Adherente</option>
                <option value="Participante">Participante</option>
                <option value="Socio Deportivo">Socio Deportivo</option>
                <option value="Honorario">Honorario</option>
                <option value="No socio">No socio</option>
              </select>
              <label>Valor de cuota</label>
              <input type="number" step="0.01" value={form.feeAmount} onChange={(e) => setForm({ ...form, feeAmount: e.target.value })} />
              <label>Cuota Medife (va en la columna MEDIFE de la liquidación)</label>
              <input type="number" step="0.01" min="0" value={form.medifeFee ?? ""} onChange={(e) => setForm({ ...form, medifeFee: e.target.value })} />
              <label>Fecha de firma de cobertura Medife</label>
              <input type="date" value={form.medifeSignedAt ?? ""} onChange={(e) => setForm({ ...form, medifeSignedAt: e.target.value })} />
              {error && <div className="error-box">{error}</div>}
              <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                <button type="submit">Guardar cambios</button>
                <button type="button" className="small-button" onClick={() => setEditing(false)}>Cancelar</button>
              </div>
            </form>
          )}
        </div>
      )}

      {tab === "prestamos" && hasPermission("orders.view") && (
        <div className="tab-panel">
          <LoanPanel affiliateId={affiliate.id} />
        </div>
      )}

      {tab === "familiares" && (
        <div className="tab-panel">
          <div className="page-header">
            <h3>Familiares a cargo</h3>
            <div style={{ display: "flex", gap: 8 }}>
              <button className="small-button" onClick={() => api.downloadFichaFamiliares(affiliate.id, `${affiliate.lastName}-${affiliate.firstName}`)}>
                Ficha de Familiares + Actualización de datos (PDF)
              </button>
              <button onClick={() => {
                if (showDependentForm) { setEditingDepId(null); setDependentForm(EMPTY_DEP_FORM); }
                setShowDependentForm((v) => !v);
              }}>
                {showDependentForm ? "Cancelar" : "Agregar familiar"}
              </button>
            </div>
          </div>

          {showDependentForm && (
            <form className="inline-form" onSubmit={handleAddDependent}>
              <input placeholder="Nombre completo" value={dependentForm.fullName}
                onChange={(e) => setDependentForm({ ...dependentForm, fullName: e.target.value })} required />
              <input placeholder="N° de asociado (opcional)" value={dependentForm.dependentNumber}
                onChange={(e) => setDependentForm({ ...dependentForm, dependentNumber: e.target.value })} />
              <input placeholder="DNI (opcional)" value={dependentForm.dni}
                onChange={(e) => setDependentForm({ ...dependentForm, dni: e.target.value })} />
              <select value={dependentForm.parentesco}
                onChange={(e) => setDependentForm({ ...dependentForm, parentesco: e.target.value })}>
                <option value="Cónyuge">Cónyuge</option>
                <option value="Esposo/a">Esposo/a</option>
                <option value="Hijo/a">Hijo/a</option>
                <option value="Concubino/a">Concubino/a</option>
                <option value="Hijastro/a">Hijastro/a</option>
                <option value="Otro">Otro</option>
              </select>
              {dependentForm.parentesco === "Otro" && (
                <input placeholder="Especificar parentesco" value={dependentForm.parentescoOtro}
                  onChange={(e) => setDependentForm({ ...dependentForm, parentescoOtro: e.target.value })} required />
              )}
              <select value={dependentForm.socioType}
                onChange={(e) => setDependentForm({ ...dependentForm, socioType: e.target.value })}>
                <option value="">Tipo de socio (define la cuota social)</option>
                <option value="Adherente">Adherente</option>
                <option value="Participante">Participante</option>
                <option value="Socio Deportivo">Socio Deportivo</option>
                <option value="No socio">No socio</option>
              </select>
              <input type="number" step="0.01" min="0" placeholder="Cuota Medife (si corresponde)" value={dependentForm.medifeFee}
                onChange={(e) => setDependentForm({ ...dependentForm, medifeFee: e.target.value })} />
              <input type="date" value={dependentForm.birthDate}
                onChange={(e) => setDependentForm({ ...dependentForm, birthDate: e.target.value })} />
              <input placeholder="Obra social" value={dependentForm.healthProvider}
                onChange={(e) => setDependentForm({ ...dependentForm, healthProvider: e.target.value })} />
              <input type="number" min="0" max="100" step="0.01" placeholder="Cobertura (%)" value={dependentForm.coveragePercentage}
                onChange={(e) => setDependentForm({ ...dependentForm, coveragePercentage: e.target.value })} />
              <input placeholder="CUIL" value={dependentForm.cuil}
                onChange={(e) => setDependentForm({ ...dependentForm, cuil: e.target.value })} />
              <input placeholder="Domicilio (calle)" value={dependentForm.address}
                onChange={(e) => setDependentForm({ ...dependentForm, address: e.target.value })} />
              <input placeholder="N° de puerta" value={dependentForm.addressNumber}
                onChange={(e) => setDependentForm({ ...dependentForm, addressNumber: e.target.value })} />
              <select value={dependentForm.addressType}
                onChange={(e) => setDependentForm({ ...dependentForm, addressType: e.target.value })}>
                <option value="">Casa/Dpto</option>
                <option value="Casa">Casa</option>
                <option value="Dpto">Dpto.</option>
              </select>
              <input placeholder="Piso" value={dependentForm.floorApt}
                onChange={(e) => setDependentForm({ ...dependentForm, floorApt: e.target.value })} />
              <input placeholder="Localidad" value={dependentForm.locality}
                onChange={(e) => setDependentForm({ ...dependentForm, locality: e.target.value })} />
              <input placeholder="Provincia" value={dependentForm.province}
                onChange={(e) => setDependentForm({ ...dependentForm, province: e.target.value })} />
              <input placeholder="Teléfono" value={dependentForm.phone}
                onChange={(e) => setDependentForm({ ...dependentForm, phone: e.target.value })} />
              <input placeholder="Email" value={dependentForm.email}
                onChange={(e) => setDependentForm({ ...dependentForm, email: e.target.value })} />
              {dependentError && <div className="error-box">{dependentError}</div>}
              <button type="submit">{editingDepId ? "Guardar cambios del familiar" : "Guardar"}</button>
            </form>
          )}

          <div style={{ marginBottom: 16 }}>
            <h4 style={{ margin: "0 0 6px" }}>Servicios del titular</h4>
            <ServicesEditor items={affiliate.services || []} catalog={serviceCatalog} affiliateId={affiliate.id} onChanged={load} />
          </div>

          <table className="data-table">
            <thead><tr><th>N° asociado</th><th>Nombre</th><th>Parentesco</th><th>Tipo de socio</th><th>Servicios</th><th>DNI</th><th>Obra social</th><th>Cobertura</th><th>Estado</th><th></th></tr></thead>
            <tbody>
              {(affiliate.dependents || []).map((d: any) => (
                <tr key={d.id} style={d.active === false ? { opacity: 0.55 } : undefined}>
                  <td>{d.dependentNumber || "—"}</td>
                  <td>{d.fullName}</td>
                  <td>{d.parentesco}</td>
                  <td>
                    <select value={d.socioType || ""} onChange={async (e) => {
                      try {
                        await api.updateDependent(affiliate.id, d.id, { socioType: e.target.value || null });
                        load();
                      } catch (err: any) {
                        setDependentError(err.message || "No se pudo actualizar el tipo de socio");
                      }
                    }}>
                      <option value="">Sin especificar</option>
                      <option value="Adherente">Adherente</option>
                      <option value="Participante">Participante</option>
                      <option value="Socio Deportivo">Socio Deportivo</option>
                      <option value="No socio">No socio</option>
                    </select>
                  </td>
                  <td>
                    <ServicesEditor items={d.services || []} catalog={serviceCatalog} dependentId={d.id} onChanged={load} />
                  </td>
                  <td>{d.dni || "—"}</td>
                  <td>{d.healthProvider || "—"}</td>
                  <td>{fmtCoverage(d.coveragePercentage)}</td>
                  <td>{d.active === false ? "De baja" : "Activo"}</td>
                  <td style={{ whiteSpace: "nowrap" }}>
                    <button className="small-button" onClick={() => startEditDependent(d)}>Editar</button>{" "}
                    <button className="small-button" onClick={() => toggleDependentActive(d)}>
                      {d.active === false ? "Reactivar" : "Dar de baja"}
                    </button>
                  </td>
                </tr>
              ))}
              {(!affiliate.dependents || affiliate.dependents.length === 0) && (
                <tr><td colSpan={10}>Sin familiares a cargo cargados.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {tab === "historial" && (
        <div className="tab-panel">
          {affiliate.periods && affiliate.periods.length > 0 && (
            <>
              <h4>Períodos como asociado</h4>
              <table>
                <thead><tr><th>Alta</th><th>Baja</th><th>Empresa</th><th>Nota</th></tr></thead>
                <tbody>
                  {affiliate.periods.map((p: any) => (
                    <tr key={p.id}>
                      <td>{new Date(p.startDate).toLocaleDateString("es-AR")}</td>
                      <td>{p.endDate ? new Date(p.endDate).toLocaleDateString("es-AR") : "Vigente"}</td>
                      <td>{p.company?.name || "—"}</td>
                      <td>{p.note || ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <h4>Eventos</h4>
            </>
          )}
          <ul className="timeline">
            {affiliate.events.map((e: any) => (
              <li key={e.id}>
                <span className="timeline-date">{new Date(e.occurredAt).toLocaleDateString("es-AR")}</span>
                <span>{e.description}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
