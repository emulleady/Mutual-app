import { Router } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { prisma } from "../../db";
import { logAudit } from "../../middleware/audit";
import { AuthenticatedRequest, requireAuth } from "../../middleware/auth";

const router = Router();
const MAX_FAILED_LOGINS = 5;
const LOCK_MINUTES = 15;

// Login: valida usuario/contraseña, devuelve JWT.
// No revela si fallo el usuario o la contraseña (mismo mensaje genérico)
// para no facilitar enumeracion de usuarios validos.
router.post("/login", async (req, res) => {
  const { username, password } = req.body as { username: string; password: string };

  if (!username || !password) {
    return res.status(400).json({ error: "Usuario y contraseña son obligatorios" });
  }

  const user = await prisma.user.findUnique({
    where: { username },
    include: { role: true },
  });

  const genericError = { error: "Usuario o contraseña incorrectos" };

  if (!user || !user.active) {
    return res.status(401).json(genericError);
  }

  // Bloqueo temporal tras varios intentos fallidos seguidos.
  if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
    return res.status(429).json({ error: "Demasiados intentos fallidos. Probá de nuevo en unos minutos." });
  }

  const valid = await bcrypt.compare(password, user.passwordHash);
  if (!valid) {
    const failed = (user.failedLogins || 0) + 1;
    const lock = failed >= MAX_FAILED_LOGINS;
    await prisma.user.update({
      where: { id: user.id },
      data: { failedLogins: lock ? 0 : failed, lockedUntil: lock ? new Date(Date.now() + LOCK_MINUTES * 60 * 1000) : null },
    });
    return res.status(401).json(genericError);
  }
  await prisma.user.update({
    where: { id: user.id },
    data: { failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() },
  });

  const token = jwt.sign({ userId: user.id }, process.env.JWT_SECRET as string, {
    expiresIn: process.env.JWT_EXPIRES_IN || "30m",
  } as jwt.SignOptions);

  // Permisos efectivos: los del rol más los otorgados puntualmente a este
  // usuario. El frontend los usa para mostrar u ocultar secciones (el
  // backend ya los exige igual en cada endpoint, esto es solo para no
  // mostrar botones a los que el usuario no tiene acceso).
  const [rolePerms, userPerms] = await Promise.all([
    prisma.rolePermission.findMany({
      where: { roleId: user.roleId },
      include: { permission: true },
    }),
    prisma.userPermission.findMany({
      where: { userId: user.id },
      include: { permission: true },
    }),
  ]);
  // Las excepciones por usuario pisan al rol: las "quitadas" (granted=false)
  // se sacan aunque el rol las tenga.
  const denied = new Set(userPerms.filter((p) => p.granted === false).map((p) => p.permission.key));
  let permissions = Array.from(
    new Set([
      ...rolePerms.map((p) => p.permission.key),
      ...userPerms.filter((p) => p.granted !== false).map((p) => p.permission.key),
    ])
  ).filter((k) => !denied.has(k));
  // El Administrador siempre recibe todos los permisos del sistema.
  if (user.role.name === "Administrador") {
    const all = await prisma.permission.findMany();
    permissions = all.map((p) => p.key);
  }

  await logAudit({
    userId: user.id,
    action: "login",
    entityType: "user",
    entityId: user.id,
    ipAddress: req.ip,
  });

  res.json({
    token,
    user: {
      id: user.id,
      username: user.username,
      fullName: user.fullName,
      role: user.role.name,
      permissions,
      mustChangePassword: user.mustChangePassword,
      companyId: user.companyId ?? null,
    },
  });
});

// Cambio de contraseña del propio usuario (obligatorio en el primer ingreso
// de un usuario de empresa).
router.post("/change-password", requireAuth, async (req: AuthenticatedRequest, res) => {
  const { currentPassword, newPassword } = req.body as { currentPassword?: string; newPassword?: string };
  if (!currentPassword || !newPassword) {
    return res.status(400).json({ error: "Completá la contraseña actual y la nueva" });
  }
  if (newPassword.length < 10 || !/[A-Za-z]/.test(newPassword) || !/[0-9]/.test(newPassword)) {
    return res.status(400).json({ error: "La nueva contraseña debe tener al menos 10 caracteres, con letras y números" });
  }
  const user = await prisma.user.findUnique({ where: { id: req.user!.id } });
  if (!user || !(await bcrypt.compare(currentPassword, user.passwordHash))) {
    return res.status(400).json({ error: "La contraseña actual no es correcta" });
  }
  if (await bcrypt.compare(newPassword, user.passwordHash)) {
    return res.status(400).json({ error: "La nueva contraseña tiene que ser distinta de la actual" });
  }
  await prisma.user.update({
    where: { id: user.id },
    data: { passwordHash: await bcrypt.hash(newPassword, 10), mustChangePassword: false },
  });
  await logAudit({ userId: user.id, action: "update", entityType: "user", entityId: user.id, afterData: { passwordChanged: true }, ipAddress: req.ip });
  res.json({ ok: true });
});

export default router;
