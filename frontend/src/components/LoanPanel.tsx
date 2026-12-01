import { useEffect, useState } from "react";
import { api } from "../api/client";
import { installmentStatusLabels, loanStatusLabels, translate } from "../utils/labels";
import { hasPermission } from "../utils/permissions";
import SignaturePad from "./SignaturePad";

export default function LoanPanel({ affiliateId }: { affiliateId: number }) {
  const [loans, setLoans] = useState<any[]>([]);
  const [selectedLoan, setSelectedLoan] = useState<any | null>(null);
  const [showForm, setShowForm] = useState(false);
  const EMPTY_FORM = { loanType: "", amount: "", installmentsCount: "", orderDate: "", orderNumber: "", authorizedName: "", authorizedDni: "" };
  const [form, setForm] = useState(EMPTY_FORM);
  // Familiares del asociado: se pueden elegir como autorizados a retirar la orden.
  const [family, setFamily] = useState<any[]>([]);
  const [authEditing, setAuthEditing] = useState(false);
  const [authForm, setAuthForm] = useState({ name: "", dni: "" });
  const [authError, setAuthError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const canSetDate = hasPermission("orders.setDate");
  const [editing, setEditing] = useState(false);
  const [editForm, setEditForm] = useState({ orderNumber: "", orderDate: "" });
  const [editError, setEditError] = useState<string | null>(null);
  // Orden recien cargada o abierta a la que se le va a tomar la firma del asociado.
  const [askSign, setAskSign] = useState<any | null>(null);
  const [signing, setSigning] = useState<any | null>(null);
  const canSign = hasPermission("orders.sign");
  const canCreate = hasPermission("orders.create");
  const canPay = hasPermission("orders.pay");

  function loadLoans() {
    api.loansByAffiliate(affiliateId).then(setLoans).catch(() => {});
  }

  useEffect(loadLoans, [affiliateId]);
  useEffect(() => {
    api.getAffiliate(affiliateId)
      .then((a: any) => setFamily((a?.dependents || []).filter((d: any) => d.active !== false)))
      .catch(() => {});
  }, [affiliateId]);

  async function openLoan(id: number) {
    const detail = await api.getLoan(id);
    setSelectedLoan(detail);
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const created = await api.createLoan({
        affiliateId,
        loanType: form.loanType,
        amount: Number(form.amount),
        installmentsCount: Number(form.installmentsCount),
        // La fecha solo se manda si se cargo una (y el usuario tiene permiso).
        // Se usa el mediodia para que no se corra de dia por la zona horaria.
        ...(canSetDate && form.orderDate
          ? { grantedAt: new Date(`${form.orderDate}T12:00:00`).toISOString() }
          : {}),
        ...(canSetDate && form.orderNumber.trim() ? { orderNumber: form.orderNumber.trim() } : {}),
        ...(form.authorizedName.trim() ? { authorizedName: form.authorizedName.trim() } : {}),
        ...(form.authorizedDni.trim() ? { authorizedDni: form.authorizedDni.trim() } : {}),
      });
      setShowForm(false);
      setForm(EMPTY_FORM);
      loadLoans();
      if (canSign && created?.id) setAskSign(created);
    } catch (err: any) {
      setError(err.message || "No se pudo crear la orden de compra");
    }
  }

  async function handlePay(installmentId: number, suggested: number) {
    const input = window.prompt("Monto a pagar", suggested.toString());
    if (!input) return;
    await api.registerPayment({ loanInstallmentId: installmentId, amount: Number(input) });
    const refreshed = await api.getLoan(selectedLoan.id);
    setSelectedLoan(refreshed);
    loadLoans();
  }

  async function handleEditLoan(e: React.FormEvent) {
    e.preventDefault();
    setEditError(null);
    try {
      await api.updateLoan(selectedLoan.id, {
        orderNumber: editForm.orderNumber.trim() || undefined,
        grantedAt: editForm.orderDate
          ? new Date(`${editForm.orderDate}T12:00:00`).toISOString()
          : undefined,
      });
      setEditing(false);
      const refreshed = await api.getLoan(selectedLoan.id);
      setSelectedLoan(refreshed);
      loadLoans();
    } catch (err: any) {
      setEditError(err.message || "No se pudo guardar el cambio");
    }
  }

  function startEditLoan() {
    setEditForm({
      orderNumber: selectedLoan.orderNumber || "",
      orderDate: new Date(selectedLoan.grantedAt).toISOString().slice(0, 10),
    });
    setEditError(null);
    setEditing(true);
  }

  async function handleDelete() {
    if (!window.confirm(`¿Eliminar definitivamente la orden ${selectedLoan.orderNumber || selectedLoan.id}? Esta acción no se puede deshacer.`)) return;
    await api.deleteLoan(selectedLoan.id);
    setSelectedLoan(null);
    loadLoans();
  }

  const isAdmin = localStorage.getItem("role") === "Administrador";

  async function saveSignature(loan: any, image: string) {
    await api.signLoan(loan.id, image);
    setSigning(null);
    setAskSign(null);
    if (selectedLoan && selectedLoan.id === loan.id) setSelectedLoan(await api.getLoan(loan.id));
    loadLoans();
  }

  const signUi = (
    <>
      {askSign && !signing && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.55)", zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
          <div style={{ background: "#fff", borderRadius: 10, padding: 20, maxWidth: 420, color: "#111" }}>
            <h3 style={{ marginTop: 0 }}>Orden {askSign.orderNumber || askSign.id} cargada</h3>
            <p>¿El asociado quiere firmar digitalmente? Si no, podés imprimirla y firmarla a mano.</p>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button type="button" className="small-button" onClick={() => setAskSign(null)}>No, imprimir</button>
              <button type="button" onClick={() => setSigning(askSign)}>Firmar ahora</button>
            </div>
          </div>
        </div>
      )}
      {signing && (
        <SignaturePad
          title={`Firma del asociado — Orden ${signing.orderNumber || signing.id}`}
          onCancel={() => { setSigning(null); setAskSign(null); }}
          onConfirm={(img) => saveSignature(signing, img)}
        />
      )}
    </>
  );

  const activeLoans = loans.filter((l) => l.status === "active" || l.status === "overdue");
  const historicalLoans = loans.filter((l) => l.status !== "active" && l.status !== "overdue");

  async function saveAuthorized(e: React.FormEvent) {
    e.preventDefault();
    setAuthError(null);
    try {
      await api.setLoanAuthorized(selectedLoan.id, authForm.name.trim(), authForm.dni.trim());
      setAuthEditing(false);
      await openLoan(selectedLoan.id);
    } catch (err: any) {
      setAuthError(err.message || "No se pudo guardar");
    }
  }

  // Elegir un familiar completa nombre y DNI; igual se pueden escribir a mano.
  function pickFamily(id: string, apply: (name: string, dni: string) => void) {
    const d = family.find((f: any) => String(f.id) === id);
    if (d) apply(d.fullName || "", d.dni || "");
  }

  const authorizedFields = (name: string, dni: string, set: (name: string, dni: string) => void) => (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "flex-end" }}>
      {family.length > 0 && (
        <label style={{ display: "flex", flexDirection: "column", fontSize: 12, gap: 2 }}>
          Elegir un familiar
          <select defaultValue="" onChange={(e) => pickFamily(e.target.value, set)}>
            <option value="">—</option>
            {family.map((f: any) => (
              <option key={f.id} value={f.id}>{f.fullName}</option>
            ))}
          </select>
        </label>
      )}
      <label style={{ display: "flex", flexDirection: "column", fontSize: 12, gap: 2 }}>
        Nombre y apellido
        <input value={name} onChange={(e) => set(e.target.value, dni)} />
      </label>
      <label style={{ display: "flex", flexDirection: "column", fontSize: 12, gap: 2 }}>
        DNI
        <input value={dni} onChange={(e) => set(name, e.target.value)} />
      </label>
    </div>
  );

  if (selectedLoan) {
    return (
      <div>
        {signUi}
        <button className="link-button-dark" onClick={() => { setSelectedLoan(null); setEditing(false); }}>← Volver a órdenes de compra</button>
        <div className="page-header">
          <h3>{selectedLoan.loanType} — ${selectedLoan.amount} {selectedLoan.orderNumber ? `(N° ${selectedLoan.orderNumber})` : ""}</h3>
          <button className="small-button" onClick={() => api.downloadOrdenCompra(selectedLoan.id, selectedLoan.orderNumber || String(selectedLoan.id))}>
            Descargar orden (PDF)
          </button>
          {isAdmin && (
            <button className="small-button" style={{ color: "#991b1b", borderColor: "#991b1b" }} onClick={handleDelete}>
              Eliminar orden
            </button>
          )}
        </div>
        {selectedLoan.signatureImage ? (
          <p>
            Firmada digitalmente por el asociado el {new Date(selectedLoan.signedAt).toLocaleString("es-AR")}.
            <br />
            <img src={selectedLoan.signatureImage} alt="Firma del asociado" style={{ maxHeight: 70, border: "1px solid #ccd", background: "#fff", marginTop: 4 }} />
          </p>
        ) : (
          canSign && <p><button className="small-button" onClick={() => setSigning(selectedLoan)}>Firmar digitalmente</button></p>
        )}
        <p>
          Fecha de la orden: {new Date(selectedLoan.grantedAt).toLocaleDateString("es-AR")}{" "}
          {canSetDate && !editing && (
            <button className="small-button" onClick={startEditLoan}>Cambiar fecha / número</button>
          )}
        </p>
        {editing && (
          <form className="inline-form" onSubmit={handleEditLoan}>
            <label style={{ display: "flex", flexDirection: "column", fontSize: 12, gap: 2 }}>
              N° de orden
              <input
                value={editForm.orderNumber}
                onChange={(e) => setEditForm({ ...editForm, orderNumber: e.target.value })}
              />
            </label>
            <label style={{ display: "flex", flexDirection: "column", fontSize: 12, gap: 2 }}>
              Fecha de la orden
              <input
                type="date"
                max={new Date().toISOString().slice(0, 10)}
                value={editForm.orderDate}
                onChange={(e) => setEditForm({ ...editForm, orderDate: e.target.value })}
              />
            </label>
            <p className="note" style={{ margin: 0 }}>
              Si cambiás la fecha, se recalculan los vencimientos de las cuotas que todavía no están pagas.
            </p>
            {editError && <div className="error-box">{editError}</div>}
            <button type="submit">Guardar</button>
            <button type="button" className="small-button" onClick={() => setEditing(false)}>Cancelar</button>
          </form>
        )}
        <p>
          Socio autorizado:{" "}
          {selectedLoan.authorizedName
            ? <strong>{selectedLoan.authorizedName}{selectedLoan.authorizedDni ? ` — DNI ${selectedLoan.authorizedDni}` : ""}</strong>
            : <span className="note">no cargado (queda en blanco para completar a mano)</span>}{" "}
          {canCreate && !selectedLoan.signatureImage && !authEditing && (
            <button className="small-button" onClick={() => {
              setAuthForm({ name: selectedLoan.authorizedName || "", dni: selectedLoan.authorizedDni || "" });
              setAuthEditing(true);
            }}>{selectedLoan.authorizedName ? "Cambiar" : "Cargar socio autorizado"}</button>
          )}
        </p>
        {authEditing && (
          <form className="inline-form" onSubmit={saveAuthorized}>
            {authorizedFields(authForm.name, authForm.dni, (n, d) => setAuthForm({ name: n, dni: d }))}
            {authError && <div className="error-box">{authError}</div>}
            <button type="submit">Guardar</button>
            <button type="button" className="small-button" onClick={() => setAuthEditing(false)}>Cancelar</button>
          </form>
        )}
        <p>Estado: <span className={`badge badge-loan-${selectedLoan.status}`}>{translate(loanStatusLabels, selectedLoan.status)}</span></p>
        <table className="data-table">
          <thead>
            <tr><th>Cuota</th><th>Vencimiento</th><th>Monto</th><th>Pagado</th><th>Mora</th><th>Estado</th><th></th></tr>
          </thead>
          <tbody>
            {selectedLoan.installments.map((i: any) => (
              <tr key={i.id}>
                <td>{i.number}</td>
                <td>{new Date(i.dueDate).toLocaleDateString("es-AR")}</td>
                <td>${i.amount}</td>
                <td>${i.paidAmount}</td>
                <td>{i.penalties?.[0] ? `$${i.penalties[0].penaltyAmount} (${i.penalties[0].daysOverdue} días)` : "—"}</td>
                <td><span className={`badge badge-loan-${i.status}`}>{translate(installmentStatusLabels, i.status)}</span></td>
                <td>
                  {canPay && i.status !== "paid" && (
                    <button className="small-button" onClick={() => handlePay(i.id, i.amount - i.paidAmount)}>
                      Registrar pago
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <div>
      {signUi}
      <div className="page-header">
        <h3>Órdenes de compra activas</h3>
        {canCreate && <button onClick={() => setShowForm((v) => !v)}>{showForm ? "Cancelar" : "Nueva orden de compra"}</button>}
      </div>

      {canCreate && showForm && (
        <form className="inline-form" onSubmit={handleCreate}>
          <input placeholder="Comercio" value={form.loanType}
            onChange={(e) => setForm({ ...form, loanType: e.target.value })} required />
          <input placeholder="Importe total de compra" type="number" value={form.amount}
            onChange={(e) => setForm({ ...form, amount: e.target.value })} required />
          <input placeholder="Cantidad de cuotas" type="number" value={form.installmentsCount}
            onChange={(e) => setForm({ ...form, installmentsCount: e.target.value })} required />
          <div style={{ width: "100%" }}>
            <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 2 }}>Socio autorizado (opcional)</div>
            {authorizedFields(form.authorizedName, form.authorizedDni, (n, d) => setForm({ ...form, authorizedName: n, authorizedDni: d }))}
          </div>
          {error && <div className="error-box">{error}</div>}
          {canSetDate && (
            <label style={{ display: "flex", flexDirection: "column", fontSize: 12, gap: 2 }}>
              Fecha de la orden (dejar vacío para usar hoy)
              <input
                type="date"
                max={new Date().toISOString().slice(0, 10)}
                value={form.orderDate}
                onChange={(e) => setForm({ ...form, orderDate: e.target.value })}
              />
            </label>
          )}
          {canSetDate && (
            <label style={{ display: "flex", flexDirection: "column", fontSize: 12, gap: 2 }}>
              N° de orden (dejar vacío para el automático)
              <input
                placeholder="Ej: 1166 o A-000001166"
                value={form.orderNumber}
                onChange={(e) => setForm({ ...form, orderNumber: e.target.value })}
              />
            </label>
          )}
          <button type="submit">Generar orden de compra</button>
        </form>
      )}

      <table className="data-table">
        <thead><tr><th>N° Orden</th><th>Comercio</th><th>Monto</th><th>Cuotas</th><th>Saldo</th><th>Próximo vto.</th><th>Mora</th><th>Estado</th></tr></thead>
        <tbody>
          {activeLoans.map((l) => (
            <tr key={l.id} className="clickable-row" onClick={() => openLoan(l.id)}>
              <td>{l.orderNumber || "—"}</td>
              <td>{l.loanType}</td>
              <td>${l.amount}</td>
              <td>{l.paidInstallments}/{l.totalInstallments}</td>
              <td>${l.outstandingBalance}</td>
              <td>{l.nextDueDate ? new Date(l.nextDueDate).toLocaleDateString("es-AR") : "—"}</td>
              <td>{l.totalPenalty > 0 ? `$${l.totalPenalty}` : "—"}</td>
              <td><span className={`badge badge-loan-${l.status}`}>{translate(loanStatusLabels, l.status)}</span></td>
            </tr>
          ))}
          {activeLoans.length === 0 && <tr><td colSpan={8}>Sin órdenes de compra activas.</td></tr>}
        </tbody>
      </table>

      <h3 style={{ marginTop: 24 }}>Historial de órdenes de compra</h3>
      <table className="data-table">
        <thead><tr><th>N° Orden</th><th>Comercio</th><th>Monto</th><th>Cuotas</th><th>Saldo</th><th>Estado</th></tr></thead>
        <tbody>
          {historicalLoans.map((l) => (
            <tr key={l.id} className="clickable-row" onClick={() => openLoan(l.id)}>
              <td>{l.orderNumber || "—"}</td>
              <td>{l.loanType}</td>
              <td>${l.amount}</td>
              <td>{l.paidInstallments}/{l.totalInstallments}</td>
              <td>${l.outstandingBalance}</td>
              <td><span className={`badge badge-loan-${l.status}`}>{translate(loanStatusLabels, l.status)}</span></td>
            </tr>
          ))}
          {historicalLoans.length === 0 && <tr><td colSpan={6}>Sin órdenes de compra históricas.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}
