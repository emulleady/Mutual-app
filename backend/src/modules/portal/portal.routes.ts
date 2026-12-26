import { Router } from "express";
import { z } from "zod";
import multer from "multer";
import { DOC_MAX_BYTES, DOC_TYPES_HELP, detectDocType, safeFileName } from "./documentFiles";
import { prisma } from "../../db";
import { AuthenticatedRequest, requireAuth } from "../../middleware/auth";
import { logAudit } from "../../middleware/audit";
import { buildCompanyMonthlyLiquidacion } from "../companies/liquidacionMensual";
import { generateOrdenCompraPdf } from "../loans/forms";

// Portal de empresas. REGLAS (todas se verifican acá, en el servidor):
//  - solo entra un usuario con rol "Empresa" asociado a una empresa;
//  - la empresa SIEMPRE sale del usuario, nunca de lo que mande el navegador;
//  - todo es de solo lectura, salvo enviar solicitudes de alta/baja, que no
//    cambian ningún dato: las revisa la Mutual.
const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } });

// Tipo real del archivo según sus primeros bytes (no se confía en lo que diga el navegador).
function detectAttachmentType(buf: Buffer): { mime: string; ext: string } | null {
  if (buf.length > 4 && buf.subarray(0, 4).toString("latin1") === "%PDF") return { mime: "application/pdf", ext: "pdf" };
  if (buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return { mime: "image/png", ext: "png" };
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { mime: "image/jpeg", ext: "jpg" };
  return null;
}
router.use(requireAuth);

router.use((req: AuthenticatedRequest, res, next) => {
  if (req.user?.roleName !== "Empresa" || !req.user.companyId) {
    return res.status(403).json({ error: "Sin acceso al portal de empresas" });
  }
  next();
});

const companyIdOf = (req: AuthenticatedRequest) => req.user!.companyId as number;

router.get("/me", async (req: AuthenticatedRequest, res) => {
  const [user, company, pending] = await Promise.all([
    prisma.user.findUnique({ where: { id: req.user!.id }, select: { fullName: true, username: true } }),
    prisma.company.findUnique({ where: { id: companyIdOf(req) }, select: { id: true, name: true, active: true } }),
    prisma.companyRequest.count({ where: { companyId: companyIdOf(req), status: "pendiente" } }),
  ]);
  if (!company || !company.active) return res.status(403).json({ error: "La empresa no tiene el acceso habilitado" });
  res.json({ fullName: user?.fullName, username: user?.username, company, pendingRequests: pending });
});

// Asociados de la empresa con los datos mínimos para liquidar.
// No incluye domicilio, teléfono, salud, obra social ni importes de compras.
router.get("/affiliates", async (req: AuthenticatedRequest, res) => {
  const status = String(req.query.status || "active");
  const where: any = { companyId: companyIdOf(req) };
  if (status === "active" || status === "inactive") where.status = status;
  const list = await prisma.affiliate.findMany({
    where,
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    select: {
      id: true,
      lastName: true,
      firstName: true,
      dni: true,
      socioType: true,
      status: true,
      healthProvider: true,
      dependents: {
        orderBy: { id: "asc" },
        select: { id: true, fullName: true, parentesco: true, dni: true, active: true, healthProvider: true },
      },
      // Órdenes de compra con cuotas pendientes (las mismas que entran en la liquidación).
      loans: {
        where: { status: { in: ["active", "overdue", "pending", "approved"] } },
        orderBy: { grantedAt: "asc" },
        select: {
          id: true,
          orderNumber: true,
          grantedAt: true,
          installmentsCount: true,
          installmentValue: true,
          installments: { where: { status: { not: "paid" } }, select: { id: true } },
        },
      },
    },
  });
  // Solo se informa número, fecha y estado de las cuotas: nunca qué se compró ni dónde.
  res.json(
    list.map(({ loans, ...a }: any) => ({
      ...a,
      orders: loans
        .filter((l: any) => l.installments.length > 0)
        .map((l: any) => ({
          id: l.id,
          orderNumber: l.orderNumber || String(l.id),
          grantedAt: l.grantedAt,
          installmentsCount: l.installmentsCount,
          pendingInstallments: l.installments.length,
          installmentValue: l.installmentValue,
        })),
    }))
  );
});

// Liquidación mensual en Excel (la misma que envía la Mutual). ?month=AAAA-MM
router.get("/liquidacion", async (req: AuthenticatedRequest, res) => {
  const month = String(req.query.month || "");
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    return res.status(400).json({ error: "Elegí un mes válido" });
  }
  const co = await prisma.company.findUnique({ where: { id: companyIdOf(req) }, select: { billingStartMonth: true } });
  if (co?.billingStartMonth && month < co.billingStartMonth) {
    return res.status(400).json({ error: `Su empresa se liquida desde ${co.billingStartMonth}: no corresponde ${month}.` });
  }
  const result = await buildCompanyMonthlyLiquidacion(companyIdOf(req), month);
  if (!result) return res.status(400).json({ error: "No se pudo generar la liquidación" });

  await logAudit({
    userId: req.user!.id,
    action: "create",
    entityType: "portal_liquidacion",
    entityId: companyIdOf(req),
    afterData: { month },
    ipAddress: req.ip,
  });

  const fileName = `liquidacion-${result.companyName.replace(/[^a-zA-Z0-9]/g, "_")}-${month}.xlsx`;
  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
  res.send(result.buffer);
});

// ---------------- Solicitudes de alta / baja ----------------
router.get("/requests", async (req: AuthenticatedRequest, res) => {
  const list = await prisma.companyRequest.findMany({
    where: { companyId: companyIdOf(req) },
    orderBy: { createdAt: "desc" },
    take: 200,
    select: {
      id: true, type: true, status: true, personName: true, personDni: true, note: true,
      createdAt: true, resolvedAt: true, resolutionNote: true, attachmentName: true,
    },
  });
  res.json(list);
});

const requestSchema = z.object({
  type: z.enum(["alta", "baja"]),
  affiliateId: z.number().int().optional(),
  personName: z.string().trim().max(120).optional(),
  personDni: z.string().trim().max(20).optional(),
  note: z.string().trim().max(500).optional(),
});

router.post(
  "/requests",
  (req, res, next) => {
    upload.single("file")(req, res, (err: any) => {
      if (err) {
        return res.status(400).json({
          error: err.code === "LIMIT_FILE_SIZE" ? "El archivo supera los 5 MB" : "No se pudo leer el archivo adjunto",
        });
      }
      next();
    });
  },
  async (req: AuthenticatedRequest, res) => {
  // Llega como formulario (con archivo): los números vienen como texto.
  const body: any = { ...req.body };
  if (body.affiliateId !== undefined && body.affiliateId !== "") body.affiliateId = Number(body.affiliateId);
  else delete body.affiliateId;
  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) return res.status(400).json({ error: "Datos inválidos" });
  const data = parsed.data;
  const companyId = companyIdOf(req);

  let personName = data.personName || "";
  let personDni = (data.personDni || "").replace(/\D/g, "");
  let affiliateId: number | null = null;
  const file = (req as any).file as Express.Multer.File | undefined;
  let attachment: { name: string; mime: string; data: Buffer } | null = null;

  if (data.type === "baja") {
    // La baja se pide con el formulario de baja firmado.
    if (!file) return res.status(400).json({ error: "Adjuntá el formulario de baja firmado" });
    const kind = detectAttachmentType(file.buffer);
    if (!kind) return res.status(400).json({ error: "El formulario debe ser un PDF o una foto (JPG o PNG)" });
    attachment = { name: `formulario-baja.${kind.ext}`, mime: kind.mime, data: file.buffer };
    if (!data.affiliateId) return res.status(400).json({ error: "Elegí el asociado a dar de baja" });
    // El asociado tiene que ser de LA EMPRESA del usuario.
    const aff = await prisma.affiliate.findFirst({
      where: { id: data.affiliateId, companyId, status: "active" },
      select: { id: true, lastName: true, firstName: true, dni: true },
    });
    if (!aff) return res.status(400).json({ error: "El asociado no pertenece a su empresa o ya está dado de baja" });
    affiliateId = aff.id;
    personName = `${aff.lastName} ${aff.firstName}`;
    personDni = aff.dni;
  } else {
    if (!personName || personDni.length < 6) {
      return res.status(400).json({ error: "Completá nombre y apellido y DNI de la persona" });
    }
  }

  const duplicate = await prisma.companyRequest.findFirst({
    where: { companyId, type: data.type, personDni, status: "pendiente" },
  });
  if (duplicate) return res.status(400).json({ error: "Ya enviaste una solicitud pendiente para esa persona" });

  const created = await prisma.companyRequest.create({
    data: {
      companyId,
      type: data.type,
      affiliateId,
      personName,
      personDni,
      note: data.note || null,
      requestedByUserId: req.user!.id,
      ...(attachment ? { attachmentName: attachment.name, attachmentMime: attachment.mime, attachmentData: attachment.data } : {}),
    },
    select: { id: true, type: true },
  });
  await logAudit({
    userId: req.user!.id,
    action: "create",
    entityType: "company_request",
    entityId: created.id,
    afterData: { type: created.type, personDni, withAttachment: !!attachment },
    ipAddress: req.ip,
  });
  res.status(201).json({ id: created.id });
  }
);

// ---------------- Órdenes de compra firmadas de los asociados de la empresa ----------------
// Solo las firmadas, solo de asociados de LA empresa del usuario y solo de lectura.
router.get("/orders", async (req: AuthenticatedRequest, res) => {
  const month = String(req.query.month || "");
  const where: any = {
    signedAt: { not: null },
    status: { notIn: ["cancelled", "rejected"] },
    affiliate: { companyId: companyIdOf(req) },
  };
  if (month) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return res.status(400).json({ error: "Mes inválido" });
    const [y, m] = month.split("-").map(Number);
    where.grantedAt = { gte: new Date(Date.UTC(y, m - 1, 1, 3)), lt: new Date(Date.UTC(y, m, 1, 3)) };
  }
  const list = await prisma.loan.findMany({
    where,
    orderBy: { grantedAt: "desc" },
    take: 500,
    select: {
      id: true,
      orderNumber: true,
      grantedAt: true,
      signedAt: true,
      loanType: true,
      amount: true,
      installmentsCount: true,
      installmentValue: true,
      affiliate: { select: { lastName: true, firstName: true, dni: true } },
    },
  });
  res.json(list);
});

// PDF de la orden firmada (la misma que queda en la Mutual).
router.get("/orders/:id/pdf", async (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: "Orden inválida" });
  const loan = await prisma.loan.findFirst({
    where: {
      id,
      signedAt: { not: null },
      status: { notIn: ["cancelled", "rejected"] },
      affiliate: { companyId: companyIdOf(req) },
    },
    include: {
      affiliate: { include: { company: true } },
      installments: { orderBy: { number: "asc" } },
    },
  });
  if (!loan) return res.status(404).json({ error: "Orden no encontrada" });

  let sealer: { name: string; role: string } | null = null;
  if (loan.createdByUserId) {
    const u = await prisma.user.findUnique({ where: { id: loan.createdByUserId }, include: { role: true } });
    if (u) sealer = { name: u.fullName, role: u.role?.name || "" };
  }
  await logAudit({
    userId: req.user!.id,
    action: "create",
    entityType: "portal_orden_pdf",
    entityId: id,
    ipAddress: req.ip,
  });
  generateOrdenCompraPdf(res, loan, loan.affiliate, sealer);
});

// ---------------- Comprobantes de depósito de la liquidación ----------------
router.get("/deposits", async (req: AuthenticatedRequest, res) => {
  const list = await prisma.companyDeposit.findMany({
    where: { companyId: companyIdOf(req) },
    orderBy: { createdAt: "desc" },
    take: 200,
    select: { id: true, month: true, amount: true, note: true, status: true, createdAt: true, resolvedAt: true, resolutionNote: true, attachmentName: true },
  });
  res.json(list);
});

router.post(
  "/deposits",
  (req, res, next) => {
    upload.single("file")(req, res, (err: any) => {
      if (err) {
        return res.status(400).json({
          error: err.code === "LIMIT_FILE_SIZE" ? "El archivo supera los 5 MB" : "No se pudo leer el archivo adjunto",
        });
      }
      next();
    });
  },
  async (req: AuthenticatedRequest, res) => {
    const month = String(req.body?.month || "");
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return res.status(400).json({ error: "Elegí el mes de la liquidación" });
    let amount: number | null = null;
    const rawAmount = String(req.body?.amount || "").trim();
    if (rawAmount) {
      // Acepta "1.234.567,89" y "1234567.89".
      const n = Number(rawAmount.includes(",") ? rawAmount.replace(/\./g, "").replace(",", ".") : rawAmount);
      if (!Number.isFinite(n) || n <= 0 || n > 1e12) return res.status(400).json({ error: "El importe no es válido" });
      amount = Number(n.toFixed(2));
    }
    const note = String(req.body?.note || "").trim().slice(0, 500) || null;

    const file = (req as any).file as Express.Multer.File | undefined;
    if (!file) return res.status(400).json({ error: "Adjuntá el comprobante de depósito" });
    const kind = detectAttachmentType(file.buffer);
    if (!kind) return res.status(400).json({ error: "El comprobante debe ser un PDF o una foto (JPG o PNG)" });

    const created = await prisma.companyDeposit.create({
      data: {
        companyId: companyIdOf(req),
        month,
        amount,
        note,
        uploadedByUserId: req.user!.id,
        attachmentName: `comprobante-${month}.${kind.ext}`,
        attachmentMime: kind.mime,
        attachmentData: file.buffer,
      },
      select: { id: true },
    });
    await logAudit({
      userId: req.user!.id,
      action: "create",
      entityType: "company_deposit",
      entityId: created.id,
      afterData: { month, amount },
      ipAddress: req.ip,
    });
    res.status(201).json({ id: created.id });
  }
);

// La empresa puede volver a bajar sus propios comprobantes.
router.get("/deposits/:id/file", async (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: "Comprobante inválido" });
  const d = await prisma.companyDeposit.findFirst({
    where: { id, companyId: companyIdOf(req) },
    select: { attachmentName: true, attachmentMime: true, attachmentData: true },
  });
  if (!d) return res.status(404).json({ error: "Comprobante no encontrado" });
  res.setHeader("Content-Type", d.attachmentMime);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Disposition", `attachment; filename="${d.attachmentName}"`);
  res.send(Buffer.from(d.attachmentData));
});

// ---------------- Documentos que intercambia la empresa con la Mutual ----------------
const docUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: DOC_MAX_BYTES, files: 1 } });

router.get("/documents", async (req: AuthenticatedRequest, res) => {
  const list = await prisma.companyDocument.findMany({
    where: { companyId: companyIdOf(req) },
    orderBy: { createdAt: "desc" },
    take: 300,
    select: { id: true, direction: true, title: true, note: true, fileName: true, size: true, createdAt: true, downloadedAt: true },
  });
  res.json(list);
});

// La empresa devuelve un archivo (por ejemplo la orden o el formulario firmado).
router.post(
  "/documents",
  (req, res, next) => {
    docUpload.single("file")(req, res, (err: any) => {
      if (err) {
        return res.status(400).json({
          error: err.code === "LIMIT_FILE_SIZE" ? "El archivo supera los 10 MB" : "No se pudo leer el archivo",
        });
      }
      next();
    });
  },
  async (req: AuthenticatedRequest, res) => {
    const file = (req as any).file as Express.Multer.File | undefined;
    if (!file) return res.status(400).json({ error: "Elegí el archivo a enviar" });
    const kind = detectDocType(file.buffer, file.originalname || "");
    if (!kind) return res.status(400).json({ error: `Formato no permitido. Usá ${DOC_TYPES_HELP}` });
    const title = String(req.body?.title || "").trim().slice(0, 120) || file.originalname.replace(/\.[^.]*$/, "").slice(0, 120);
    const note = String(req.body?.note || "").trim().slice(0, 500) || null;
    const created = await prisma.companyDocument.create({
      data: {
        companyId: companyIdOf(req),
        direction: "empresa",
        title,
        note,
        fileName: safeFileName(file.originalname || "archivo", kind.ext),
        mime: kind.mime,
        size: file.size,
        data: file.buffer,
        uploadedByUserId: req.user!.id,
      },
      select: { id: true },
    });
    await logAudit({
      userId: req.user!.id,
      action: "create",
      entityType: "company_document",
      entityId: created.id,
      afterData: { title, direction: "empresa" },
      ipAddress: req.ip,
    });
    res.status(201).json({ id: created.id });
  }
);

router.get("/documents/:id/file", async (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: "Documento inválido" });
  const d = await prisma.companyDocument.findFirst({ where: { id, companyId: companyIdOf(req) } });
  if (!d) return res.status(404).json({ error: "Documento no encontrado" });
  if (d.direction === "mutual" && !d.downloadedAt) {
    await prisma.companyDocument.update({ where: { id }, data: { downloadedAt: new Date() }, select: { id: true } });
  }
  res.setHeader("Content-Type", d.mime);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Disposition", `attachment; filename="${d.fileName}"`);
  res.send(Buffer.from(d.data));
});

// ---------------- Mensajes con la Mutual ----------------
router.get("/messages", async (req: AuthenticatedRequest, res) => {
  const list = await prisma.companyMessage.findMany({
    where: { companyId: companyIdOf(req) },
    orderBy: { createdAt: "desc" },
    take: 200,
    select: { id: true, direction: true, subject: true, body: true, createdAt: true, readAt: true },
  });
  res.json(list);
});

router.get("/messages/unread", async (req: AuthenticatedRequest, res) => {
  const unread = await prisma.companyMessage.count({ where: { companyId: companyIdOf(req), direction: "mutual", readAt: null } });
  res.json({ unread });
});

// Marca como leídos los mensajes de la Mutual (al abrir la solapa).
router.post("/messages/read", async (req: AuthenticatedRequest, res) => {
  await prisma.companyMessage.updateMany({
    where: { companyId: companyIdOf(req), direction: "mutual", readAt: null },
    data: { readAt: new Date() },
  });
  res.json({ ok: true });
});

router.post("/messages", async (req: AuthenticatedRequest, res) => {
  const parsed = z.object({
    subject: z.string().trim().min(1, "Escribí el asunto").max(120),
    body: z.string().trim().min(1, "Escribí el mensaje").max(2000),
  }).safeParse(req.body || {});
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || "Datos inválidos" });
  const created = await prisma.companyMessage.create({
    data: { companyId: companyIdOf(req), direction: "empresa", subject: parsed.data.subject, body: parsed.data.body, createdByUserId: req.user!.id },
    select: { id: true },
  });
  await logAudit({
    userId: req.user!.id, action: "create", entityType: "company_message", entityId: created.id,
    afterData: { direction: "empresa", subject: parsed.data.subject }, ipAddress: req.ip,
  });
  res.status(201).json({ id: created.id });
});

export default router;
