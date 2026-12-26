import { useEffect, useState } from "react";
import { api } from "../api/client";
import PermissionGroups from "../components/PermissionGroups";

export default function Users() {
  const [users, setUsers] = useState<any[]>([]);
  const [roles, setRoles] = useState<any[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ username: "", password: "", fullName: "", roleId: "" });
  const [error, setError] = useState<string | null>(null);
  // Usuarios separados en grupos: comisión (internos), empresas (portal) y comercios.
  const [group, setGroup] = useState<"comision" | "empresa" | "comercio">("comision");

  const [editingPermissionsFor, setEditingPermissionsFor] = useState<any | null>(null);
  const [permissions, setPermissions] = useState<any[]>([]);
  const [permissionsSaving, setPermissionsSaving] = useState(false);

  function load() {
    api.listUsers().then(setUsers).catch(() => {});
    api.listRoles().then(setRoles).catch(() => {});
  }
  useEffect(load, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await api.createUser({ ...form, roleId: Number(form.roleId) });
      setShowForm(false);
      setForm({ username: "", password: "", fullName: "", roleId: "" });
      load();
    } catch (err: any) {
      setError(err.message || "No se pudo crear el usuario");
    }
  }

  async function handleToggle(id: number) {
    try {
      await api.toggleUserActive(id);
      load();
    } catch (err: any) {
      alert(err.message);
    }
  }

  async function handleRename(user: any) {
    const fullName = window.prompt(`Nombre de la persona a cargo del usuario ${user.username}:`, user.fullName);
    if (fullName === null || !fullName.trim() || fullName.trim() === user.fullName) return;
    try {
      await api.updateUser(user.id, { fullName: fullName.trim() });
      load();
    } catch (err: any) {
      alert(err.message || "No se pudo cambiar el nombre");
    }
  }

  async function handleRemove(user: any) {
    if (!window.confirm(`Se quita a ${user.fullName} (${user.username}). Deja de poder ingresar y desaparece de esta lista; su historial de auditoría se conserva. ¿Continuar?`)) return;
    try {
      await api.removeUser(user.id);
      load();
    } catch (err: any) {
      alert(err.message || "No se pudo quitar el usuario");
    }
  }

  async function handleReset(id: number) {
    const password = window.prompt("Nueva contraseña (mínimo 8 caracteres)");
    if (!password) return;
    try {
      await api.resetUserPassword(id, password);
      alert("Contraseña actualizada.");
    } catch (err: any) {
      alert(err.message);
    }
  }

  async function handleChangeRole(user: any, roleId: number) {
    if (roleId === user.roleId) return;
    const role = roles.find((r) => r.id === roleId);
    if (!window.confirm(`¿Cambiar el rol de ${user.fullName} a "${role?.name}"?`)) return;
    try {
      await api.changeUserRole(user.id, roleId);
    } catch (err: any) {
      alert(err.message || "No se pudo cambiar el rol");
    }
    load();
  }

  async function openPermissions(user: any) {
    setEditingPermissionsFor(user);
    const perms = await api.getUserPermissions(user.id);
    // "on" = estado final que tendrá la persona (rol + extras − quitados).
    setPermissions(perms.map((p: any) => ({ ...p, on: (p.fromRole && !p.denied) || p.fromUser })));
  }

  function togglePermission(key: string) {
    setPermissions((prev) =>
      prev.map((p) => (p.key === key ? { ...p, on: !p.on } : p))
    );
  }

  async function savePermissions() {
    setPermissionsSaving(true);
    try {
      // Tildado y el rol no lo da → permiso extra. Destildado y el rol sí lo da → permiso quitado.
      const keys = permissions.filter((p) => p.on && !p.fromRole).map((p) => p.key);
      const deny = permissions.filter((p) => !p.on && p.fromRole).map((p) => p.key);
      await api.setUserPermissions(editingPermissionsFor.id, keys, deny);
      setEditingPermissionsFor(null);
    } catch (err: any) {
      alert(err.message || "No se pudieron guardar los permisos");
    } finally {
      setPermissionsSaving(false);
    }
  }

  if (editingPermissionsFor) {
    return (
      <div>
        <button className="link-button-dark" onClick={() => setEditingPermissionsFor(null)}>
          ← Volver a usuarios
        </button>
        <h1>Permisos de {editingPermissionsFor.fullName}</h1>
        <p className="note">
          Rol actual: {editingPermissionsFor.role}. Los permisos del rol vienen tildados de
          entrada: destildá los que NO querés que tenga esta persona, o tildá los que quieras
          sumarle, aunque su rol no los incluya. El cambio vale solo para este usuario (la
          próxima vez que inicie sesión). El Administrador siempre tiene todo.
        </p>
        <PermissionGroups
          disabled={editingPermissionsFor.role === "Administrador"}
          items={permissions.map((p) => ({
            key: p.key,
            on: !!p.on,
            badge:
              p.fromRole && !p.on ? <span className="badge badge-inactive">quitado</span>
              : !p.fromRole && p.on ? <span className="badge badge-active">extra</span>
              : p.fromRole ? <span className="note">por rol</span> : null,
          }))}
          onToggle={togglePermission}
          onToggleMany={(keys, on) =>
            setPermissions((prev) => prev.map((p) => (keys.includes(p.key) ? { ...p, on } : p)))
          }
        />
        <button style={{ marginTop: 16 }} onClick={savePermissions} disabled={permissionsSaving}>
          {permissionsSaving ? "Guardando..." : "Guardar permisos"}
        </button>
      </div>
    );
  }

  return (
    <div>
      <div className="page-header">
        <h1>Usuarios</h1>
        <button onClick={() => setShowForm((v) => !v)}>{showForm ? "Cancelar" : "Nuevo usuario"}</button>
      </div>

      {showForm && (
        <form className="inline-form" onSubmit={handleCreate}>
          <input placeholder="Usuario" value={form.username}
            onChange={(e) => setForm({ ...form, username: e.target.value })} required />
          <input placeholder="Nombre completo" value={form.fullName}
            onChange={(e) => setForm({ ...form, fullName: e.target.value })} required />
          <input placeholder="Contraseña provisoria" type="password" value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })} required />
          <select value={form.roleId} onChange={(e) => setForm({ ...form, roleId: e.target.value })} required>
            <option value="">Rol...</option>
            {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
          {error && <div className="error-box">{error}</div>}
          <button type="submit">Crear usuario</button>
        </form>
      )}

      <div className="portal-tabs" style={{ margin: "12px 0" }}>
        {([["comision", "Comisión"], ["empresa", "Empresas"], ["comercio", "Comercios"]] as const).map(([key, label]) => (
          <button key={key} className={group === key ? "on" : ""} onClick={() => setGroup(key)}>
            {label} ({users.filter((u) => u.group === key).length})
          </button>
        ))}
      </div>
      {group === "empresa" && (
        <p className="note">
          Los accesos de empresa se crean y se restablecen desde Empresas → Acceso al portal. Desde acá podés cambiar el nombre de la persona a cargo o quitarla.
        </p>
      )}
      {group === "comercio" && (
        <p className="note">Usuarios con un rol de comercio o farmacia (el nombre del rol incluye "comercio" o "farmacia").</p>
      )}

      <table className="data-table">
        <thead>
          <tr>
            <th>Usuario</th><th>Nombre</th>
            <th>{group === "empresa" ? "Empresa" : "Rol"}</th>
            <th>Estado</th><th></th>
          </tr>
        </thead>
        <tbody>
          {users.filter((u) => u.group === group).map((u) => (
            <tr key={u.id}>
              <td>{u.username}</td>
              <td>{u.fullName}</td>
              <td>
                {group === "empresa" ? (
                  u.companyName || "—"
                ) : (
                  <select value={u.roleId} onChange={(e) => handleChangeRole(u, Number(e.target.value))}>
                    {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                  </select>
                )}
              </td>
              <td><span className={`badge badge-${u.active ? "active" : "inactive"}`}>{u.active ? "activo" : "inactivo"}</span></td>
              <td style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {group !== "empresa" && <button className="small-button" onClick={() => openPermissions(u)}>Permisos</button>}
                <button className="small-button" onClick={() => handleRename(u)}>Cambiar nombre</button>
                {group !== "empresa" && <button className="small-button" onClick={() => handleReset(u.id)}>Restablecer contraseña</button>}
                <button className="small-button" onClick={() => handleToggle(u.id)}>
                  {u.active ? "Desactivar" : "Activar"}
                </button>
                <button className="small-button" style={{ color: "var(--bad-text)" }} onClick={() => handleRemove(u)}>Quitar</button>
              </td>
            </tr>
          ))}
          {users.filter((u) => u.group === group).length === 0 && (
            <tr><td colSpan={5}>No hay usuarios en este grupo</td></tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
