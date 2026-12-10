import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../db";
import { AuthenticatedRequest, requireAuth, requireAreaAccess } from "../../middleware/auth";
import { logAudit } from "../../middleware/audit";

// Bandeja interna (Mutual) de las solicitudes de alta/baja que envían las empresas.
const router = Router();
router.use(requireAuth);
router.use(requireAreaAccess("companies"));

router.get("/", async (req, res) => {
  const status = String(req.query.status || "pendiente");
  const where: any = {};
  if (status !== "todas") where.status = status;
  const list = await prisma.companyRequest.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: 500,
    select: {
      id: true, companyId: true, type: true, status: true, affiliateId: true, personName: true, personDni: true,
      note: true, createdAt: true, resolvedAt: true, resolutionNote: true, attachmentName: true,
      company: { select: { id: true, name: true } },
    },
  });
  res.json(list);
});

// Descarga del formulario de baja que adjuntó la empresa.
router.get("/:id/attachment", async (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: "Solicitud inválida" });
  const r = await prisma.companyRequest.findUnique({
    where: { id },
    select: { attachmentName: true, attachmentMime: true, attachmentData: true, personName: true },
  });
  if (!r || !r.attachmentData || !r.attachmentMime) return res.status(404).json({ error: "La solicitud no tiene adjunto" });
  const ext = r.attachmentMime === "application/pdf" ? "pdf" : r.attachmentMime === "image/png" ? "png" : "jpg";
  const who = r.personName.replace(/[^a-zA-Z0-9]/g, "_").slice(0, 40);
  await logAudit({
    userId: req.user!.id,
    action: "create",
    entityType: "company_request_attachment",
    entityId: id,
    ipAddress: req.ip,
  });
  res.setHeader("Content-Type", r.attachmentMime);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Disposition", `attachment; filename="formulario-baja-${who}.${ext}"`);
  res.send(Buffer.from(r.attachmentData));
});

router.get("/count", async (_req, res) => {
  const pending = await prisma.companyRequest.count({ where: { status: "pendiente" } });
  res.json({ pending });
});

const resolveSchema = z.object({
  status: z.enum(["resuelta", "rechazada"]),
  note: z.string().trim().max(500).optional(),
});

router.put("/:id", async (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  const parsed = resolveSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Datos inválidos" });
  const found = await prisma.companyRequest.findUnique({ where: { id } });
  if (!found) return res.status(404).json({ error: "Solicitud no encontrada" });
  if (found.status !== "pendiente") return res.status(400).json({ error: "La solicitud ya fue resuelta" });

  const updated = await prisma.companyRequest.update({
    where: { id },
    data: {
      status: parsed.data.status,
      resolutionNote: parsed.data.note || null,
      resolvedAt: new Date(),
      resolvedByUserId: req.user!.id,
    },
  });
  await logAudit({
    userId: req.user!.id,
    action: "update",
    entityType: "company_request",
    entityId: id,
    beforeData: { status: found.status },
    afterData: { status: updated.status },
    ipAddress: req.ip,
  });
  res.json({ ok: true });
});

export default router;
