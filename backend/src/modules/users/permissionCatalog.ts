import { prisma } from "../../db";

// Catalogo completo de permisos del sistema. Al listar permisos se crean
// en la base los que falten, asi un permiso nuevo aparece en la pantalla
// de Roles sin necesidad de correr el seed en produccion.
export const ALL_PERMISSION_KEYS = [
  "affiliates.create",
  "affiliates.edit",
  "affiliates.view",
  "affiliates.deactivate",
  "users.manage",
  "audit.view",
  "settings.manage",
  "companies.manage",
  "orders.delete",
  "orders.setDate",
  "agreements.manage",
  "inventory.manage",
  "finance.manage",
  "orders.view",
  "companies.view",
  "agreements.view",
  "inventory.view",
  "finance.view",
  "settings.view",
  "pharmacy.view",
  "orders.create",
  "orders.pay",
  "orders.sign",
];

export async function ensurePermissionsExist(): Promise<void> {
  const existing = await prisma.permission.findMany({ select: { key: true } });
  const have = new Set(existing.map((p: any) => p.key));
  for (const key of ALL_PERMISSION_KEYS) {
    if (!have.has(key)) {
      const created = await prisma.permission.create({ data: { key } });
      // "Ver órdenes de compra" es nuevo: para que los roles existentes sigan
      // viendo lo que veían, se les otorga al crearse. Se exceptúan los roles
      // de Farmacia, que no deben ver órdenes de compra.
      if (key === "pharmacy.view") {
        // Los roles de Farmacia pasan a ver solo la consulta de Farmacia.
        const roles = await prisma.role.findMany();
        const aff = await prisma.permission.findUnique({ where: { key: "affiliates.view" } });
        for (const role of roles) {
          if (!/farmacia/i.test(role.name)) continue;
          await prisma.rolePermission.create({ data: { roleId: role.id, permissionId: created.id } });
          if (aff) await prisma.rolePermission.deleteMany({ where: { roleId: role.id, permissionId: aff.id } });
        }
      }
      if (key === "orders.create" || key === "orders.pay" || key === "orders.sign") {
        // Permisos nuevos que se desprenden de "Editar asociados": los roles que ya podian
        // editar asociados siguen pudiendo cargar, cobrar y firmar ordenes, como hasta ahora.
        const editPerm = await prisma.permission.findUnique({ where: { key: "affiliates.edit" } });
        if (editPerm) {
          const withEdit = await prisma.rolePermission.findMany({ where: { permissionId: editPerm.id } });
          for (const rp of withEdit) {
            await prisma.rolePermission.create({ data: { roleId: rp.roleId, permissionId: created.id } });
          }
        }
      }
      if (key === "orders.view") {
        const roles = await prisma.role.findMany();
        for (const role of roles) {
          if (/farmacia/i.test(role.name)) continue;
          await prisma.rolePermission.create({ data: { roleId: role.id, permissionId: created.id } });
        }
      }
    }
  }
}

// Rol de los accesos de empresa (portal). No tiene permisos internos: el
// backend solo les deja usar /api/portal (ver middleware/auth.ts).
export async function ensureCompanyRole(): Promise<void> {
  const found = await prisma.role.findUnique({ where: { name: "Empresa" } });
  if (!found) {
    await prisma.role.create({
      data: { name: "Empresa", description: "Acceso de solo lectura de una empresa a sus asociados (portal)" },
    });
  }
}
