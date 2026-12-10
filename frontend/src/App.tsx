import { Navigate, Route, Routes } from "react-router-dom";
import { useState } from "react";
import Login from "./pages/Login";
import Dashboard from "./pages/Dashboard";
import Orders from "./pages/Orders";
import AffiliatesList from "./pages/AffiliatesList";
import AffiliateProfile from "./pages/AffiliateProfile";
import Settings from "./pages/Settings";
import Users from "./pages/Users";
import Companies from "./pages/Companies";
import AuditLog from "./pages/AuditLog";
import Agreements from "./pages/Agreements";
import Inventory from "./pages/Inventory";
import Collections from "./pages/Collections";
import Cash from "./pages/Cash";
import Roles from "./pages/Roles";
import Pharmacy from "./pages/Pharmacy";
import Sports from "./pages/Sports";
import CompanyRequests from "./pages/CompanyRequests";
import Portal from "./pages/Portal";
import ChangePassword from "./pages/ChangePassword";
import Layout from "./components/Layout";
import { canView } from "./utils/permissions";

function loadPermissions(): string[] {
  try {
    return JSON.parse(localStorage.getItem("permissions") || "[]");
  } catch {
    return [];
  }
}

export default function App() {
  const [token, setToken] = useState<string | null>(localStorage.getItem("token"));
  const [role, setRole] = useState<string | null>(localStorage.getItem("role"));
  const [permissions, setPermissions] = useState<string[]>(loadPermissions());

  const [mustChange, setMustChange] = useState<boolean>(localStorage.getItem("mustChange") === "1");

  function handleLogin(t: string, userRole: string, userPermissions: string[], mustChangePassword: boolean) {
    localStorage.setItem("token", t);
    if (mustChangePassword) localStorage.setItem("mustChange", "1");
    else localStorage.removeItem("mustChange");
    setMustChange(mustChangePassword);
    localStorage.setItem("role", userRole);
    localStorage.setItem("permissions", JSON.stringify(userPermissions));
    setToken(t);
    setRole(userRole);
    setPermissions(userPermissions);
  }

  function handleLogout() {
    localStorage.removeItem("token");
    localStorage.removeItem("role");
    localStorage.removeItem("permissions");
    localStorage.removeItem("mustChange");
    setMustChange(false);
    setToken(null);
    setRole(null);
    setPermissions([]);
  }

  if (!token) {
    return <Login onLogin={handleLogin} />;
  }

  // Clave temporal: antes de nada hay que elegir una propia.
  if (mustChange) {
    return (
      <ChangePassword
        onDone={() => { localStorage.removeItem("mustChange"); setMustChange(false); }}
        onLogout={handleLogout}
      />
    );
  }

  // Acceso de una empresa: solo ve su portal, nada de la aplicación interna.
  if (role === "Empresa") {
    return <Portal onLogout={handleLogout} />;
  }

  const isAdmin = role === "Administrador";
  // Cada seccion se muestra segun los permisos del usuario (los de su rol
  // mas los individuales). El Administrador siempre tiene todo. El
  // backend igual vuelve a exigir cada permiso en cada endpoint.
  const can = (key: string) => isAdmin || permissions.includes(key);
  const canSettings = canView("settings");
  const canUsers = can("users.manage");
  const canCompanies = canView("companies");
  const canAudit = can("audit.view");
  const canAgreements = canView("agreements");
  const canInventory = canView("inventory");
  const canFinance = canView("finance");
  const canOrders = can("orders.view");
  const canPharmacy = can("pharmacy.view");
  // Farmacia: si solo tiene la consulta de Farmacia (sin ver asociados), es lo unico que ve.
  const pharmacyOnly = canPharmacy && !isAdmin && !can("affiliates.view");

  return (
    <Layout
      onLogout={handleLogout}
      isAdmin={isAdmin}
      canSettings={canSettings}
      canUsers={canUsers}
      canCompanies={canCompanies}
      canAudit={canAudit}
      canAgreements={canAgreements}
      canInventory={canInventory}
      canFinance={canFinance}
      canOrders={canOrders}
      canPharmacy={canPharmacy}
      pharmacyOnly={pharmacyOnly}
    >
      {pharmacyOnly ? (
      <Routes>
        <Route path="/farmacia" element={<Pharmacy />} />
        <Route path="*" element={<Navigate to="/farmacia" replace />} />
      </Routes>
      ) : (
      <Routes>
        <Route path="/" element={isAdmin ? <Dashboard /> : <Navigate to="/afiliados" replace />} />
        {canPharmacy && <Route path="/farmacia" element={<Pharmacy />} />}
        <Route path="/deporte" element={<Sports />} />
        <Route path="/afiliados" element={<AffiliatesList />} />
        <Route path="/afiliados/:id" element={<AffiliateProfile />} />
        {canOrders && <Route path="/ordenes" element={<Orders />} />}
        {canSettings && <Route path="/configuracion" element={<Settings />} />}
        {canUsers && <Route path="/usuarios" element={<Users />} />}
        {canUsers && <Route path="/roles" element={<Roles />} />}
        {canCompanies && <Route path="/empresas" element={<Companies />} />}
        {canCompanies && <Route path="/solicitudes" element={<CompanyRequests />} />}
        {canAudit && <Route path="/auditoria" element={<AuditLog />} />}
        {canAgreements && <Route path="/convenios" element={<Agreements />} />}
        {canInventory && <Route path="/inventario" element={<Inventory />} />}
        {canFinance && <Route path="/cobranzas" element={<Collections />} />}
        {canFinance && <Route path="/caja" element={<Cash />} />}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      )}
    </Layout>
  );
}
