import { Router } from "express";
import multer from "multer";
import { prisma } from "../../db";
import { AuthenticatedRequest, requireAuth, requireAreaAccess, requirePermission } from "../../middleware/auth";
import { logAudit } from "../../middleware/audit";
import { DOC_MAX_BYTES, DOC_TYPES_HELP, detectDocType, safeFileName } from "./documentFiles";

// Documentos que la Mutual le envía a cada empresa (y lo que la empresa devuelve).
const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: DOC_MAX_BYTES, files: 1 } });
router.use(requireAuth);
router.use(requireAreaAccess("companies"));

const listSelect = {
  id: true, companyId: true, direction: true, title: true, note: true, fileName: true, size: true,
  createdAt: true, downloadedAt: true,
};

// Archivos que subieron las empresas (para la bandeja de Solicitudes).
router.get("/received", async (req, res) => {
  const status = String(req.query.status || "nuevos");
  const where: any = { direction: "empresa" };
  if (status === "nuevos") where.downloadedAt = null;
  const list = await prisma.companyDocument.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: 300,
    select: { ...listSelect, company: { select: { id: true, name: true } } },
  });
  res.json(list);
});

router.get("/company/:companyId", async (req, res) => {
  const companyId = Number(req.params.companyId);
  if (!Number.isInteger(companyId)) return res.status(400).json({ error: "Empresa inválida" });
  const list = await prisma.companyDocument.findMany({
    where: { companyId },
    orderBy: { createdAt: "desc" },
    take: 300,
    select: listSelect,
  });
  res.json(list);
});

router.post(
  "/company/:companyId",
  requirePermission("companies.manage"),
  (req, res, next) => {
    upload.single("file")(req, res, (err: any) => {
      if (err) {
        return res.status(400).json({
          error: err.code === "LIMIT_FILE_SIZE" ? "El archivo supera los 10 MB" : "No se pudo leer el archivo",
        });
      }
      next();
    });
  },
  async (req: AuthenticatedRequest, res) => {
    const companyId = Number(req.params.companyId);
    if (!Number.isInteger(companyId)) return res.status(400).json({ error: "Empresa inválida" });
    const company = await prisma.company.findUnique({ where: { id: companyId }, select: { id: true } });
    if (!company) return res.status(404).json({ error: "Empresa no encontrada" });

    const file = (req as any).file as Express.Multer.File | undefined;
    if (!file) return res.status(400).json({ error: "Elegí el archivo a enviar" });
    const kind = detectDocType(file.buffer, file.originalname || "");
    if (!kind) return res.status(400).json({ error: `Formato no permitido. Usá ${DOC_TYPES_HELP}` });

    const title = String(req.body?.title || "").trim().slice(0, 120) || file.originalname.replace(/\.[^.]*$/, "").slice(0, 120);
    const note = String(req.body?.note || "").trim().slice(0, 500) || null;
    const created = await prisma.companyDocument.create({
      data: {
        companyId,
        direction: "mutual",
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
      afterData: { companyId, title, direction: "mutual" },
      ipAddress: req.ip,
    });
    res.status(201).json({ id: created.id });
  }
);

router.get("/:id/file", async (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: "Documento inválido" });
  const d = await prisma.companyDocument.findUnique({ where: { id } });
  if (!d) return res.status(404).json({ error: "Documento no encontrado" });
  // Un archivo que subió la empresa queda "visto" cuando la Mutual lo descarga.
  if (d.direction === "empresa" && !d.downloadedAt) {
    await prisma.companyDocument.update({ where: { id }, data: { downloadedAt: new Date() }, select: { id: true } });
  }
  await logAudit({ userId: req.user!.id, action: "create", entityType: "company_document_file", entityId: id, ipAddress: req.ip });
  res.setHeader("Content-Type", d.mime);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Disposition", `attachment; filename="${d.fileName}"`);
  res.send(Buffer.from(d.data));
});

// Solo se pueden borrar los que subió la Mutual (lo que mandó la empresa queda como constancia).
router.delete("/:id", requirePermission("companies.manage"), async (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: "Documento inválido" });
  const d = await prisma.companyDocument.findUnique({ where: { id }, select: { direction: true, title: true, companyId: true } });
  if (!d) return res.status(404).json({ error: "Documento no encontrado" });
  if (d.direction !== "mutual") return res.status(400).json({ error: "Los archivos que envió la empresa no se pueden borrar" });
  await prisma.companyDocument.delete({ where: { id } });
  await logAudit({
    userId: req.user!.id,
    action: "delete",
    entityType: "company_document",
    entityId: id,
    beforeData: { title: d.title, companyId: d.companyId },
    ipAddress: req.ip,
  });
  res.json({ ok: true });
});

export default router;
