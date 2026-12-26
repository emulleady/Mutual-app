import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../db";
import { AuthenticatedRequest, requireAuth, requireAreaAccess, requirePermission } from "../../middleware/auth";
import { logAudit } from "../../middleware/audit";

// Mensajes que la Mutual le escribe a cada empresa (por ejemplo, para pedir el
// pago de la liquidación) y las respuestas de la empresa.
const router = Router();
router.use(requireAuth);
router.use(requireAreaAccess("companies"));

const select = { id: true, companyId: true, direction: true, subject: true, body: true, createdAt: true, readAt: true };

// Respuestas nuevas de las empresas (para la bandeja de Solicitudes).
router.get("/received", async (req, res) => {
  const status = String(req.query.status || "nuevos");
  const where: any = { direction: "empresa" };
  if (status === "nuevos") where.readAt = null;
  const list = await prisma.companyMessage.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: 300,
    select: { ...select, company: { select: { id: true, name: true } } },
  });
  res.json(list);
});

router.get("/company/:companyId", async (req, res) => {
  const companyId = Number(req.params.companyId);
  if (!Number.isInteger(companyId)) return res.status(400).json({ error: "Empresa inválida" });
  const list = await prisma.companyMessage.findMany({ where: { companyId }, orderBy: { createdAt: "desc" }, take: 200, select });
  res.json(list);
});

router.post("/company/:companyId", requirePermission("companies.manage"), async (req: AuthenticatedRequest, res) => {
  const companyId = Number(req.params.companyId);
  if (!Number.isInteger(companyId)) return res.status(400).json({ error: "Empresa inválida" });
  const company = await prisma.company.findUnique({ where: { id: companyId }, select: { id: true } });
  if (!company) return res.status(404).json({ error: "Empresa no encontrada" });
  const parsed = z.object({
    subject: z.string().trim().min(1, "Escribí el asunto").max(120),
    body: z.string().trim().min(1, "Escribí el mensaje").max(2000),
  }).safeParse(req.body || {});
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || "Datos inválidos" });
  const created = await prisma.companyMessage.create({
    data: { companyId, direction: "mutual", subject: parsed.data.subject, body: parsed.data.body, createdByUserId: req.user!.id },
    select: { id: true },
  });
  await logAudit({
    userId: req.user!.id, action: "create", entityType: "company_message", entityId: created.id,
    afterData: { companyId, direction: "mutual", subject: parsed.data.subject }, ipAddress: req.ip,
  });
  res.status(201).json({ id: created.id });
});

// La Mutual marca como leído un mensaje de la empresa.
router.post("/:id/read", requirePermission("companies.manage"), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: "Mensaje inválido" });
  await prisma.companyMessage.updateMany({ where: { id, direction: "empresa", readAt: null }, data: { readAt: new Date() } });
  res.json({ ok: true });
});

export default router;
