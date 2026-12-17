import { useEffect, useState } from "react";
import { api } from "../api/client";

const fmtDate = (d: string) => new Date(d).toLocaleDateString("es-AR");
const fmtSize = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

// Archivos que la Mutual le envía a la empresa (y lo que la empresa devuelve).
export default function CompanyDocuments({ companyId, canManage }: { companyId: number; canManage: boolean }) {
  const [list, setList] = useState<any[]>([]);
  const [title, setTitle] = useState("");
  const [note, setNote] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [fileKey, setFileKey] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = () => api.companyDocuments(companyId).then(setList).catch((e) => setError(e.message));
  useEffect(() => {
    setError(null);
    setOk(null);
    load();
  }, [companyId]);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!file) return;
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      await api.uploadCompanyDocument(companyId, { title: title.trim(), note: note.trim() }, file);
      setTitle("");
      setNote("");
      setFile(null);
      setFileKey((k) => k + 1);
      setOk("Archivo enviado. La empresa lo ve en su portal, en Documentos.");
      load();
    } catch (err: any) {
      setError(err.message || "No se pudo enviar el archivo");
    }
    setBusy(false);
  }

  async function remove(id: number) {
    if (!window.confirm("¿Borrar este archivo? La empresa dejará de verlo.")) return;
    setError(null);
    try {
      await api.deleteCompanyDocument(id);
      load();
    } catch (err: any) {
      setError(err.message || "No se pudo borrar");
    }
  }

  return (
    <div style={{ border: "1px solid var(--line)", borderRadius: 4, padding: 14, margin: "16px 0", background: "var(--surface)" }}>
      <h3 style={{ marginTop: 0 }}>Documentos con la empresa</h3>
      <p className="note" style={{ marginTop: 0 }}>
        Subí formularios, órdenes para firmar o avisos: la empresa los ve en su portal y puede devolverte el archivo firmado.
      </p>
      {error && <div className="error-box">{error}</div>}
      {ok && <div className="portal-ok">{ok}</div>}

      {canManage && (
        <form onSubmit={send} style={{ display: "flex", flexDirection: "column", gap: 8, maxWidth: 520, marginBottom: 14 }}>
          <input placeholder="Título (por ejemplo: Formulario de alta)" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} />
          <input key={fileKey} type="file" accept=".pdf,.png,.jpg,.jpeg,.docx,.xlsx" onChange={(e) => setFile(e.target.files?.[0] || null)} required />
          <input placeholder="Mensaje para la empresa (opcional)" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
          <div><button type="submit" disabled={busy || !file}>{busy ? "Enviando..." : "Enviar a la empresa"}</button></div>
          <span className="note">PDF, foto, Word o Excel, hasta 10 MB.</span>
        </form>
      )}

      <table className="data-table">
        <thead><tr><th>Fecha</th><th>Sentido</th><th>Título</th><th>Archivo</th><th>Visto</th><th></th></tr></thead>
        <tbody>
          {list.map((d) => (
            <tr key={d.id}>
              <td>{fmtDate(d.createdAt)}</td>
              <td>{d.direction === "mutual" ? "Enviado por la Mutual" : "Recibido de la empresa"}</td>
              <td>
                <strong>{d.title}</strong>
                {d.note && <div className="note">{d.note}</div>}
              </td>
              <td>{d.fileName} · {fmtSize(d.size)}</td>
              <td>
                {d.downloadedAt
                  ? `${d.direction === "mutual" ? "La empresa lo descargó" : "Lo descargaste"} el ${fmtDate(d.downloadedAt)}`
                  : d.direction === "mutual" ? "La empresa todavía no lo descargó" : "Nuevo"}
              </td>
              <td style={{ whiteSpace: "nowrap" }}>
                <button className="small-button" onClick={() => api.downloadCompanyDocument(d.id, d.fileName).catch((e: any) => setError(e.message))}>Descargar</button>
                {canManage && d.direction === "mutual" && (
                  <button className="small-button" style={{ marginLeft: 6 }} onClick={() => remove(d.id)}>Borrar</button>
                )}
              </td>
            </tr>
          ))}
          {list.length === 0 && <tr><td colSpan={6}>Todavía no hay documentos con esta empresa</td></tr>}
        </tbody>
      </table>
    </div>
  );
}
