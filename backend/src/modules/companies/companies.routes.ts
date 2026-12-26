import { Router } from "express";
import { z } from "zod";
import * as XLSX from "xlsx";
import PDFDocument from "pdfkit";
import path from "path";
import multer from "multer";
import crypto from "crypto";
import bcrypt from "bcryptjs";
import { prisma } from "../../db";
import { AuthenticatedRequest, requireAuth, requirePermission, requireAreaAccess } from "../../middleware/auth";
import { logAudit } from "../../middleware/audit";
import { getLogoPath } from "../../shared/assets";
import { buildCompanyReport } from "./report";
import { buildCompanyMonthlyLiquidacion } from "./liquidacionMensual";

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });
router.use(requireAuth);

// Cualquier usuario autenticado puede listar (se necesita para elegir la
// empresa al cargar/editar un afiliado), pero solo el administrador puede
// crear o modificar empresas.
router.get("/", async (_req, res) => {
  const companies = await prisma.company.findMany({ orderBy: { name: "asc" } });
  res.json(companies);
});

// Detalle de una empresa con los afiliados que trabajan ahi (para el
// descuento por recibo de sueldo). En Etapa 3 tambien va a listar los
// beneficios en los que esta empresa figura como proveedor.

// ---------------- Acceso de la empresa al portal (un usuario por empresa) ----------------
// Solo quien puede administrar usuarios. La clave temporal se muestra una sola
// vez y la persona tiene que cambiarla en su primer ingreso.
function makeTempPassword(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  let out = "";
  for (let i = 0; i < 12; i++) out += chars[crypto.randomInt(chars.length)];
  return out + "7";
}

function usernameFrom(name: string): string {
  const base = name
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 24) || "empresa";
  return `rrhh-${base}`;
}

async function findPortalUser(companyId: number) {
  return prisma.user.findFirst({ where: { companyId, role: { name: "Empresa" } }, include: { role: true } });
}

router.get("/:id/portal-user", requirePermission("users.manage"), async (req, res) => {
  const user = await findPortalUser(Number(req.params.id));
  if (!user) return res.json({ exists: false });
  res.json({
    exists: true,
    username: user.username,
    fullName: user.fullName,
    active: user.active,
    mustChangePassword: user.mustChangePassword,
    lastLoginAt: user.lastLoginAt,
    locked: !!(user.lockedUntil && user.lockedUntil.getTime() > Date.now()),
  });
});

router.post("/:id/portal-user", requirePermission("users.manage"), async (req: AuthenticatedRequest, res) => {
  const companyId = Number(req.params.id);
  const company = await prisma.company.findUnique({ where: { id: companyId } });
  if (!company) return res.status(404).json({ error: "Empresa no encontrada" });
  if (await findPortalUser(companyId)) return res.status(400).json({ error: "Esta empresa ya tiene un acceso al portal" });

  const role = await prisma.role.findUnique({ where: { name: "Empresa" } });
  if (!role) return res.status(500).json({ error: "Falta el rol Empresa: reiniciá el servidor" });

  const parsed = z.object({
    username: z.string().trim().min(4).max(40).optional(),
    fullName: z.string().trim().max(100).optional(),
  }).safeParse(req.body || {});
  if (!parsed.success) return res.status(400).json({ error: "Datos inválidos" });

  let username = parsed.data.username || usernameFrom(company.name);
  if (!parsed.data.username) {
    let n = 1;
    const base = username;
    while (await prisma.user.findUnique({ where: { username } })) username = `${base}-${++n}`;
  } else if (await prisma.user.findUnique({ where: { username } })) {
    return res.status(400).json({ error: "Ese nombre de usuario ya existe" });
  }

  const tempPassword = makeTempPassword();
  const created = await prisma.user.create({
    data: {
      username,
      passwordHash: await bcrypt.hash(tempPassword, 10),
      fullName: parsed.data.fullName || `RRHH ${company.name}`,
      roleId: role.id,
      companyId,
      mustChangePassword: true,
    },
  });
  await logAudit({
    userId: req.user?.id, action: "create", entityType: "portal_user", entityId: created.id,
    afterData: { username, companyId }, ipAddress: req.ip,
  });
  res.status(201).json({ username, temporaryPassword: tempPassword });
});

router.post("/:id/portal-user/reset-password", requirePermission("users.manage"), async (req: AuthenticatedRequest, res) => {
  const user = await findPortalUser(Number(req.params.id));
  if (!user) return res.status(404).json({ error: "Esta empresa no tiene acceso al portal" });
  const tempPassword = makeTempPassword();
  await prisma.user.update({
    where: { id: user.id },
    data: { passwordHash: await bcrypt.hash(tempPassword, 10), mustChangePassword: true, failedLogins: 0, lockedUntil: null },
  });
  await logAudit({ userId: req.user?.id, action: "update", entityType: "portal_user", entityId: user.id, afterData: { passwordReset: true }, ipAddress: req.ip });
  res.json({ username: user.username, temporaryPassword: tempPassword });
});

router.post("/:id/portal-user/toggle-active", requirePermission("users.manage"), async (req: AuthenticatedRequest, res) => {
  const user = await findPortalUser(Number(req.params.id));
  if (!user) return res.status(404).json({ error: "Esta empresa no tiene acceso al portal" });
  const updated = await prisma.user.update({ where: { id: user.id }, data: { active: !user.active } });
  await logAudit({
    userId: req.user?.id, action: "update", entityType: "portal_user", entityId: user.id,
    beforeData: { active: user.active }, afterData: { active: updated.active }, ipAddress: req.ip,
  });
  res.json({ active: updated.active });
});

// Cambia la persona a cargo (nombre) y, si hace falta, el usuario de acceso.
router.put("/:id/portal-user", requirePermission("users.manage"), async (req: AuthenticatedRequest, res) => {
  const user = await findPortalUser(Number(req.params.id));
  if (!user) return res.status(404).json({ error: "Esta empresa no tiene acceso al portal" });
  const parsed = z.object({
    fullName: z.string().trim().min(1).max(100).optional(),
    username: z.string().trim().min(4).max(40).optional(),
  }).safeParse(req.body || {});
  if (!parsed.success) return res.status(400).json({ error: "Datos inválidos: el nombre no puede quedar vacío y el usuario necesita al menos 4 caracteres" });
  const data: any = {};
  if (parsed.data.fullName && parsed.data.fullName !== user.fullName) data.fullName = parsed.data.fullName;
  if (parsed.data.username && parsed.data.username !== user.username) {
    if (await prisma.user.findUnique({ where: { username: parsed.data.username } })) {
      return res.status(400).json({ error: "Ese nombre de usuario ya existe" });
    }
    data.username = parsed.data.username;
  }
  if (Object.keys(data).length === 0) return res.json({ ok: true, changed: false });
  const updated = await prisma.user.update({ where: { id: user.id }, data });
  await logAudit({
    userId: req.user?.id, action: "update", entityType: "portal_user", entityId: user.id,
    beforeData: { fullName: user.fullName, username: user.username },
    afterData: { fullName: updated.fullName, username: updated.username }, ipAddress: req.ip,
  });
  res.json({ ok: true, changed: true, username: updated.username, fullName: updated.fullName });
});

// Quita el acceso de la persona: queda deshabilitada y desvinculada de la empresa
// (el usuario se libera para crear uno nuevo). No se borra el registro porque
// tiene historial de auditoría de lo que hizo.
router.delete("/:id/portal-user", requirePermission("users.manage"), async (req: AuthenticatedRequest, res) => {
  const user = await findPortalUser(Number(req.params.id));
  if (!user) return res.status(404).json({ error: "Esta empresa no tiene acceso al portal" });
  await prisma.user.update({
    where: { id: user.id },
    data: { active: false, companyId: null, username: `${user.username}-eliminada-${user.id}` },
  });
  await logAudit({
    userId: req.user?.id, action: "delete", entityType: "portal_user", entityId: user.id,
    beforeData: { username: user.username, fullName: user.fullName, companyId: user.companyId }, ipAddress: req.ip,
  });
  res.json({ ok: true });
});

router.get("/:id", requireAreaAccess("companies"), async (req, res) => {
  const id = Number(req.params.id);
  const company = await prisma.company.findUnique({
    where: { id },
    include: {
      affiliates: {
        where: { status: "active" }, // la empresa solo ve (y se le liquida) a los activos
        orderBy: { lastName: "asc" },
      },
    },
  });

  if (!company) return res.status(404).json({ error: "Empresa no encontrada" });
  res.json(company);
});


// Importacion masiva de empresas desde Excel. Se reconocen las columnas por
// su titulo (Nombre/Empresa, CUIT, Domicilio, Telefono, Contacto). Si la
// empresa ya existe (mismo nombre) se completan los datos que falten; nunca
// se borra ni se desactiva nada.
function normH(h: any): string {
  return String(h ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

router.post("/import", requirePermission("companies.manage"), upload.single("file"), async (req: AuthenticatedRequest, res) => {
  if (!req.file) return res.status(400).json({ error: "No se recibió ningún archivo" });
  try {
    const wb = XLSX.read(req.file.buffer, { type: "buffer" });
    const rows: any[][] = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, blankrows: false });
    const header = (rows[0] || []).map(normH);
    const find = (...names: string[]) => header.findIndex((h) => names.includes(h));
    const iName = find("NOMBRE", "EMPRESA", "RAZONSOCIAL", "NOMBREDELAEMPRESA");
    if (iName < 0) {
      return res.status(400).json({ error: "No se encontró la columna 'Nombre' (o 'Empresa'). Usá la plantilla." });
    }
    const iCuit = find("CUIT", "CUIL");
    const iAddr = find("DOMICILIO", "DIRECCION");
    const iPhone = find("TELEFONO", "TEL");
    const iContact = find("CONTACTO", "PERSONADECONTACTO", "NOMBREDECONTACTO", "CONTACTONOMBRE");
    const iMobile = find("CELULAR", "MOVIL", "CELULARDECONTACTO");
    // "EMAIL" suele aparecer dos veces: la primera es de la empresa y la segunda del contacto.
    const emailCols = header.map((h, i) => (["EMAIL", "CORREO", "MAIL"].includes(h) ? i : -1)).filter((i) => i >= 0);
    const iEmail = emailCols[0] ?? -1;
    const iContactEmail = emailCols[1] ?? -1;

    const txt = (v: any) => { const t = v === undefined || v === null ? "" : String(v).trim(); return t || undefined; };
    const result = { created: 0, updated: 0, errors: [] as { row: number; reason: string }[] };
    const existing = await prisma.company.findMany();
    const byName = new Map(existing.map((c) => [c.name.trim().toLowerCase(), c]));

    for (let i = 1; i < rows.length; i++) {
      const r = rows[i];
      if (!r || r.every((c) => c === undefined || c === "")) continue;
      const name = txt(r[iName]);
      if (!name) { result.errors.push({ row: i + 1, reason: "Falta el nombre de la empresa" }); continue; }
      const data = {
        cuit: iCuit >= 0 ? txt(r[iCuit]) : undefined,
        address: iAddr >= 0 ? txt(r[iAddr]) : undefined,
        phone: iPhone >= 0 ? txt(r[iPhone]) : undefined,
        contactName: iContact >= 0 ? txt(r[iContact]) : undefined,
        contactMobile: iMobile >= 0 ? txt(r[iMobile]) : undefined,
        email: iEmail >= 0 ? txt(r[iEmail]) : undefined,
        contactEmail: iContactEmail >= 0 ? txt(r[iContactEmail]) : undefined,
      };
      try {
        const found = byName.get(name.toLowerCase());
        if (found) {
          await prisma.company.update({ where: { id: found.id }, data });
          result.updated++;
        } else {
          const created = await prisma.company.create({ data: { name, ...data } });
          byName.set(name.toLowerCase(), created);
          result.created++;
        }
      } catch (err: any) {
        result.errors.push({ row: i + 1, reason: `No se pudo guardar: ${err.message || err}` });
      }
    }

    await logAudit({ userId: req.user?.id, action: "create", entityType: "company", afterData: result, ipAddress: req.ip });
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ error: `No se pudo procesar el archivo: ${err.message || err}` });
  }
});

const companySchema = z.object({
  name: z.string().min(1),
  cuit: z.string().optional().nullable(),
  address: z.string().optional().nullable(),
  phone: z.string().optional().nullable(),
  contactName: z.string().optional().nullable(),
  email: z.string().optional().nullable(),
  contactEmail: z.string().optional().nullable(),
  contactMobile: z.string().optional().nullable(),
  // Primer mes que se liquida (AAAA-MM). Vacío = sin límite.
  billingStartMonth: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Mes inválido (AAAA-MM)").optional().nullable(),
});

// Mes actual en hora argentina (AAAA-MM).
function currentMonthAR(): string {
  return new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 7);
}

router.post("/", requirePermission("companies.manage"), async (req: AuthenticatedRequest, res) => {
  const parsed = companySchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  // Una empresa nueva se liquida desde el mes en que se crea (o el que se indique):
  // no le corresponden los meses anteriores.
  const created = await prisma.company.create({
    data: { ...parsed.data, billingStartMonth: parsed.data.billingStartMonth || currentMonthAR() },
  });

  await logAudit({
    userId: req.user?.id,
    action: "create",
    entityType: "company",
    entityId: created.id,
    afterData: created,
    ipAddress: req.ip,
  });

  res.status(201).json(created);
});

router.put("/:id", requirePermission("companies.manage"), async (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  const parsed = companySchema.partial().safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  const before = await prisma.company.findUnique({ where: { id } });
  if (!before) return res.status(404).json({ error: "Empresa no encontrada" });

  const updated = await prisma.company.update({ where: { id }, data: parsed.data });

  await logAudit({
    userId: req.user?.id,
    action: "update",
    entityType: "company",
    entityId: id,
    beforeData: before,
    afterData: updated,
    ipAddress: req.ip,
  });

  res.json(updated);
});

// Baja logica: nunca se borra, solo se desactiva (para no perder la
// referencia de los afiliados que la tienen cargada como empleador).
router.post("/:id/toggle-active", requirePermission("companies.manage"), async (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  const company = await prisma.company.findUnique({ where: { id } });
  if (!company) return res.status(404).json({ error: "Empresa no encontrada" });

  const updated = await prisma.company.update({
    where: { id },
    data: { active: !company.active },
  });

  await logAudit({
    userId: req.user?.id,
    action: "update",
    entityType: "company",
    entityId: id,
    beforeData: { active: company.active },
    afterData: { active: updated.active },
    ipAddress: req.ip,
  });

  res.json(updated);
});

// Eliminación definitiva de una empresa: solo el Administrador, y solo si no tiene
// historia. Si tiene asociados (activos o dados de baja), períodos o pagos cargados
// NO se puede borrar (se perdería la referencia de la liquidación): hay que
// desactivarla. El nombre se confirma escribiéndolo para evitar borrados por error.
router.post("/:id/delete", async (req: AuthenticatedRequest, res) => {
  if (req.user?.roleName !== "Administrador") {
    return res.status(403).json({ error: "Solo el Administrador puede eliminar empresas" });
  }
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: "Empresa inválida" });
  const company = await prisma.company.findUnique({ where: { id } });
  if (!company) return res.status(404).json({ error: "Empresa no encontrada" });

  const confirmName = String(req.body?.confirmName || "").trim();
  if (confirmName.toLowerCase() !== company.name.trim().toLowerCase()) {
    return res.status(400).json({ error: "El nombre escrito no coincide con el de la empresa" });
  }

  const [affiliates, periods, payments, deposits, documents] = await Promise.all([
    prisma.affiliate.count({ where: { companyId: id } }),
    prisma.affiliateMembershipPeriod.count({ where: { companyId: id } }),
    prisma.companyPayment.count({ where: { companyId: id } }),
    prisma.companyDeposit.count({ where: { companyId: id } }),
    prisma.companyDocument.count({ where: { companyId: id } }),
  ]);
  if (affiliates > 0 || periods > 0 || payments > 0 || deposits > 0 || documents > 0) {
    const parts: string[] = [];
    if (affiliates > 0) parts.push(`${affiliates} asociado(s) (activos o dados de baja)`);
    if (periods > 0) parts.push(`${periods} período(s) de afiliación`);
    if (payments > 0) parts.push(`${payments} pago(s) registrado(s)`);
    if (deposits > 0) parts.push(`${deposits} comprobante(s) de depósito`);
    if (documents > 0) parts.push(`${documents} documento(s) intercambiado(s)`);
    return res.status(400).json({
      error: `No se puede eliminar: tiene ${parts.join(", ")}. Desactivala en su lugar, o pasá los asociados a otra empresa.`,
    });
  }

  // El acceso al portal no se borra (tiene historial de auditoría): se deshabilita,
  // se desvincula y se libera el nombre de usuario.
  await prisma.$transaction(async (tx: any) => {
    const portalUsers = await tx.user.findMany({ where: { companyId: id }, select: { id: true, username: true } });
    for (const u of portalUsers) {
      await tx.user.update({
        where: { id: u.id },
        data: { active: false, companyId: null, username: `${u.username}-eliminada-${u.id}` },
      });
    }
    await tx.companyRequest.deleteMany({ where: { companyId: id } });
    await tx.companyMessage.deleteMany({ where: { companyId: id } });
    await tx.company.delete({ where: { id } });
  });

  await logAudit({
    userId: req.user?.id,
    action: "delete",
    entityType: "company",
    entityId: id,
    beforeData: { name: company.name, cuit: company.cuit },
    ipAddress: req.ip,
  });
  res.json({ ok: true });
});

// Reporte para enviarle a la empresa: estado y deuda total de cada
// afiliado que trabaja ahí. Cualquier usuario autenticado puede
// descargarlo (lo usan los secretarios, no solo el administrador).

// Liquidación mensual para la empresa: cuotas de órdenes de compra que
// vencen en el mes elegido (?month=AAAA-MM) y siguen impagas.
router.get("/:id/liquidacion", requireAreaAccess("companies"), async (req, res) => {
  const id = Number(req.params.id);
  const month = String(req.query.month || "");
  const co = await prisma.company.findUnique({ where: { id }, select: { billingStartMonth: true } });
  if (co?.billingStartMonth && /^\d{4}-\d{2}$/.test(month) && month < co.billingStartMonth) {
    return res.status(400).json({ error: `Esta empresa se liquida desde ${co.billingStartMonth}: no corresponde liquidar ${month}.` });
  }
  const result = await buildCompanyMonthlyLiquidacion(id, month);
  if (!result) return res.status(400).json({ error: "Empresa no encontrada o mes inválido (usar AAAA-MM)" });

  const fileName = `liquidacion-${result.companyName.replace(/[^a-zA-Z0-9]/g, "_")}-${month}.xlsx`;
  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
  res.send(result.buffer);
});

router.get("/:id/report/excel", requireAreaAccess("companies"), async (req, res) => {
  const id = Number(req.params.id);
  const report = await buildCompanyReport(id);
  if (!report) return res.status(404).json({ error: "Empresa no encontrada" });

  const sheetData = report.rows.map((r) => ({
    "N° Asociado": r.affiliateNumber,
    "Apellido y Nombre": r.fullName,
    DNI: r.dni,
    Parentesco: r.parentesco,
    Estado: r.status,
    "Obra Social": r.healthProvider,
    "% Cobertura": r.coveragePercentage,
    "Deuda total": r.parentesco === "Titular" ? r.totalDebt : "",
  }));

  const worksheet = XLSX.utils.json_to_sheet(sheetData);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "Afiliados");
  const buffer = XLSX.write(workbook, { type: "buffer", bookType: "xlsx" });

  const fileName = `estado-afiliados-${report.companyName.replace(/[^a-zA-Z0-9]/g, "_")}.xlsx`;
  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
  res.send(buffer);
});

router.get("/:id/report/pdf", requireAreaAccess("companies"), async (req, res) => {
  const id = Number(req.params.id);
  const report = await buildCompanyReport(id);
  if (!report) return res.status(404).json({ error: "Empresa no encontrada" });

  const fileName = `estado-afiliados-${report.companyName.replace(/[^a-zA-Z0-9]/g, "_")}.pdf`;
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);

  const doc = new PDFDocument({ margin: 40, size: "A4" });
  doc.pipe(res);

  // Membrete.
  const logoPath = getLogoPath();
  if (logoPath) {
    try {
      doc.image(logoPath, 40, 30, { width: 50 });
    } catch {
      // Si falla al dibujarlo, se sigue sin él.
    }
  }
  doc
    .fontSize(14)
    .text("Mutual Petrolero Privado", 100, 35)
    .fontSize(9)
    .fillColor("#555555")
    .text("Ameghino 867, Río Grande, Tierra del Fuego — Tel: 2964 42-2060", 100, 55)
    .fillColor("#000000");

  doc.moveDown(3);
  doc.fontSize(12).text(`Estado de asociados — ${report.companyName}`, { underline: true });
  doc.fontSize(9).fillColor("#555555").text(`Generado el ${report.generatedAt.toLocaleDateString("es-AR")}`);
  doc.fillColor("#000000").moveDown(1);

  // Encabezado de tabla.
  const startX = 40;
  let y = doc.y;
  const colWidths = [60, 130, 65, 60, 55, 90, 55];
  const headers = ["N° Asociado", "Apellido y Nombre", "DNI", "Parentesco", "Estado", "Obra Social", "Deuda total"];

  doc.fontSize(8).font("Helvetica-Bold");
  headers.forEach((h, i) => {
    const x = startX + colWidths.slice(0, i).reduce((a, b) => a + b, 0);
    doc.text(h, x, y, { width: colWidths[i] });
  });
  doc.font("Helvetica");
  y += 14;
  doc.moveTo(startX, y).lineTo(startX + colWidths.reduce((a, b) => a + b, 0), y).strokeColor("#cccccc").stroke();
  y += 6;

  for (const row of report.rows) {
    if (y > 760) {
      doc.addPage();
      y = 40;
    }
    const isTitular = row.parentesco === "Titular";
    const values = [
      row.affiliateNumber,
      row.fullName,
      row.dni,
      row.parentesco,
      row.status,
      row.healthProvider,
      isTitular ? `$${row.totalDebt.toLocaleString("es-AR")}` : "",
    ];
    if (isTitular) doc.font("Helvetica-Bold");
    values.forEach((v, i) => {
      const x = startX + colWidths.slice(0, i).reduce((a, b) => a + b, 0);
      doc.fontSize(8).text(v, x, y, { width: colWidths[i] });
    });
    if (isTitular) doc.font("Helvetica");
    y += 16;
  }

  doc.end();
});

export default router;
