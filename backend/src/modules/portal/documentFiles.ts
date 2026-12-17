// Validación común de los archivos que se intercambian Mutual <-> empresa.
// El tipo se decide por los primeros bytes del archivo (no por lo que diga el navegador).
export const DOC_MAX_BYTES = 10 * 1024 * 1024;

const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

export function detectDocType(buf: Buffer, originalName: string): { mime: string; ext: string } | null {
  if (buf.length > 4 && buf.subarray(0, 4).toString("latin1") === "%PDF") return { mime: "application/pdf", ext: "pdf" };
  if (buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return { mime: "image/png", ext: "png" };
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { mime: "image/jpeg", ext: "jpg" };
  // Word y Excel modernos son ZIP: se distinguen por la extensión del nombre.
  if (buf.length > 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04) {
    const ext = originalName.toLowerCase().split(".").pop();
    if (ext === "xlsx") return { mime: XLSX_MIME, ext: "xlsx" };
    if (ext === "docx") return { mime: DOCX_MIME, ext: "docx" };
  }
  return null;
}

// Nombre de archivo seguro para guardar y para el encabezado de descarga.
export function safeFileName(originalName: string, ext: string): string {
  const base = originalName.replace(/\.[^.]*$/, "").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const clean = base.replace(/[^a-zA-Z0-9 _-]/g, "").trim().replace(/\s+/g, "_").slice(0, 60) || "archivo";
  return `${clean}.${ext}`;
}

export const DOC_TYPES_HELP = "PDF, foto (JPG/PNG), Word (.docx) o Excel (.xlsx), hasta 10 MB";
