import { useEffect, useState } from "react";
import { api } from "../api/client";

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const money = (n: number) => `$${Number(n || 0).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// Mensajes con la empresa. Incluye un atajo para pedir el pago de la
// liquidación de un mes, con el importe que corresponde ya escrito.
export default function CompanyMessages({ companyId, companyName, canManage }: { companyId: number; companyName: string; canManage: boolean }) {
  const [list, setList] = useState<any[]>([]);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = () => api.companyMessages(companyId).then(setList).catch((e) => setError(e.message));
  useEffect(() => {
    setError(null);
    setOk(null);
    setSubject("");
    setBody("");
    load();
  }, [companyId]);

  // Arma el texto del pedido de pago con el importe de la liquidación del mes.
  async function fillPaymentRequest() {
    setError(null);
    const [y, m] = month.split("-").map(Number);
    if (!y || !m) return;
    const label = `${MONTHS[m - 1]} ${y}`;
    let amountText = "";
    try {
      const st = await api.collectionPreview(companyId, month);
      if (st && st.remaining > 0) amountText = ` El importe pendiente de ${label} es de ${money(st.remaining)}.`;
      else if (st && st.expected > 0) amountText = ` La liquidación de ${label} figura como cobrada.`;
    } catch {
      /* si no se puede calcular, queda el texto sin importe */
    }
    setSubject(`Pedido de pago - liquidación ${label}`);
    setBody(
      `Estimados de ${companyName}: les solicitamos el depósito correspondiente a la liquidación de ${label}.${amountText}\n` +
        `Cuando lo realicen, por favor carguen el comprobante en el portal, en la solapa Liquidación mensual.\nMuchas gracias.`
    );
  }

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      await api.sendCompanyMessage(companyId, { subject: subject.trim(), body: body.trim() });
      setSubject("");
      setBody("");
      setOk("Mensaje enviado. La empresa lo ve en su portal, en Mensajes.");
      load();
    } catch (err: any) {
      setError(err.message || "No se pudo enviar el mensaje");
    }
    setBusy(false);
  }

  return (
    <div style={{ border: "1px solid var(--line)", borderRadius: 4, padding: 14, margin: "16px 0", background: "var(--surface)" }}>
      <h3 style={{ marginTop: 0 }}>Mensajes con la empresa</h3>
      <p className="note" style={{ marginTop: 0 }}>
        Escribile a la empresa, por ejemplo para pedir el pago de la liquidación. Lo ve en su portal y puede responder desde ahí.
      </p>
      {error && <div className="error-box">{error}</div>}
      {ok && <div className="portal-ok">{ok}</div>}

      {canManage && (
        <form onSubmit={send} style={{ display: "flex", flexDirection: "column", gap: 8, maxWidth: 560, marginBottom: 14 }}>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
            <button type="button" className="small-button" onClick={fillPaymentRequest} disabled={!month}>
              Armar pedido de pago
            </button>
          </div>
          <input placeholder="Asunto" value={subject} maxLength={120} onChange={(e) => setSubject(e.target.value)} required />
          <textarea placeholder="Mensaje para la empresa" rows={5} value={body} maxLength={2000} onChange={(e) => setBody(e.target.value)} required />
          <div><button type="submit" disabled={busy || !subject.trim() || !body.trim()}>{busy ? "Enviando..." : "Enviar a la empresa"}</button></div>
        </form>
      )}

      <table className="data-table">
        <thead><tr><th>Fecha</th><th>De</th><th>Mensaje</th><th>Leído</th></tr></thead>
        <tbody>
          {list.map((m) => (
            <tr key={m.id}>
              <td>{new Date(m.createdAt).toLocaleString("es-AR")}</td>
              <td>{m.direction === "mutual" ? "La Mutual" : "La empresa"}</td>
              <td><strong>{m.subject}</strong><div style={{ whiteSpace: "pre-wrap" }}>{m.body}</div></td>
              <td>{m.readAt ? new Date(m.readAt).toLocaleDateString("es-AR") : m.direction === "mutual" ? "Todavía no" : "Nuevo"}</td>
            </tr>
          ))}
          {list.length === 0 && <tr><td colSpan={4}>Todavía no hay mensajes con esta empresa</td></tr>}
        </tbody>
      </table>
    </div>
  );
}
