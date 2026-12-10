import { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { prisma } from "../db";

export interface AuthenticatedRequest extends Request {
  user?: {
    id: number;
    username: string;
    roleId: number;
    roleName: string;
    companyId: number | null;
  };
}

// Verifica el JWT y adjunta el usuario autenticado al request.
// Cualquier endpoint que necesite proteccion debe usar este middleware
// ANTES de la logica de negocio: la verificacion de permisos nunca
// depende solo del frontend.
export async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) {
    return res.status(401).json({ error: "No autenticado" });
  }

  const token = header.slice("Bearer ".length);
  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET as string) as unknown as {
      userId: number;
    };

    const user = await prisma.user.findUnique({
      where: { id: payload.userId },
      include: { role: true },
    });

    if (!user || !user.active) {
      return res.status(401).json({ error: "Usuario inactivo o inexistente" });
    }

    req.user = {
      id: user.id,
      username: user.username,
      roleId: user.roleId,
      roleName: user.role.name,
      companyId: user.companyId ?? null,
    };

    const path = req.baseUrl || "";
    const isAuthArea = path.startsWith("/api/auth");
    // Clave temporal: hasta cambiarla solo se puede usar el cambio de contraseña.
    if (user.mustChangePassword && !isAuthArea) {
      return res.status(403).json({ error: "Tenés que cambiar la contraseña para continuar", code: "MUST_CHANGE_PASSWORD" });
    }
    // Los usuarios de empresa SOLO pueden usar el portal. Todo lo demás de la
    // aplicación les está vedado por defecto, aunque algún día se agregue una
    // ruta nueva sin permisos propios.
    if (user.role.name === "Empresa" && !isAuthArea && !path.startsWith("/api/portal")) {
      return res.status(403).json({ error: "Sin acceso" });
    }
    next();
  } catch {
    return res.status(401).json({ error: "Token invalido o expirado" });
  }
}

// Indica si el usuario tiene un permiso (por su rol o por un permiso
// individual). El Administrador siempre tiene acceso total, aunque todavia
// no se hayan sembrado en la base los permisos mas nuevos.
export async function userHasPermission(
  user: NonNullable<AuthenticatedRequest["user"]>,
  permissionKey: string
): Promise<boolean> {
  if (user.roleName === "Administrador") return true;

  const [fromRole, fromUser] = await Promise.all([
    prisma.rolePermission.findFirst({
      where: { roleId: user.roleId, permission: { key: permissionKey } },
    }),
    prisma.userPermission.findFirst({
      where: { userId: user.id, permission: { key: permissionKey } },
    }),
  ]);
  // Una excepción por usuario manda sobre el rol: si se le quitó, no lo tiene.
  if (fromUser) return fromUser.granted !== false;
  return !!fromRole;
}

// Para un área con permisos "ver" y "gestionar": las lecturas (GET) piden
// "ver" o "gestionar"; cualquier otra acción pide "gestionar".
export function requireAreaAccess(area: string) {
  const view = requirePermission(`${area}.view`);
  const manage = requirePermission(`${area}.manage`);
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (req.method === "GET" || req.method === "HEAD") {
      if (req.user && (await userHasPermission(req.user, `${area}.manage`))) return next();
      return view(req, res, next);
    }
    return manage(req, res, next);
  };
}

// Middleware de autorizacion: exige que el rol del usuario, O un permiso
// otorgado directamente a ese usuario puntual, incluya el permiso pedido.
// Se verifica en el backend, no alcanza con ocultar botones en el frontend.
export function requirePermission(permissionKey: string) {
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({ error: "No autenticado" });
    }

    if (!(await userHasPermission(req.user, permissionKey))) {
      return res.status(403).json({ error: "No tiene permiso para esta accion" });
    }

    next();
  };
}
