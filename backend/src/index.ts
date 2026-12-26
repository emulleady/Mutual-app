import "dotenv/config";
import express from "express";
import cors from "cors";
import authRoutes from "./modules/auth/auth.routes";
import affiliatesRoutes from "./modules/affiliates/affiliates.routes";
import dashboardRoutes from "./modules/affiliates/dashboard.routes";
import loansRoutes from "./modules/loans/loans.routes";
import settingsRoutes from "./modules/settings/settings.routes";
import servicesRoutes from "./modules/services/services.routes";
import { ensurePermissionsExist, ensureCompanyRole } from "./modules/users/permissionCatalog";
import portalRoutes from "./modules/portal/portal.routes";
import companyRequestsRoutes from "./modules/portal/companyRequests.routes";
import companyDocumentsRoutes from "./modules/portal/companyDocuments.routes";
import companyMessagesRoutes from "./modules/portal/companyMessages.routes";
import usersRoutes from "./modules/users/users.routes";
import companiesRoutes from "./modules/companies/companies.routes";
import auditRoutes from "./modules/audit/audit.routes";
import agreementsRoutes from "./modules/agreements/agreements.routes";
import inventoryRoutes from "./modules/inventory/inventory.routes";
import financeRoutes from "./modules/finance/finance.routes";
import { syncDependentsWithTitular } from "./modules/affiliates/sync";
import pharmacyRoutes from "./modules/pharmacy/pharmacy.routes";

const app = express();

// En producción (Render) solo se permite el dominio del frontend, para
// que ningún otro sitio pueda llamar a la API con las credenciales de
// un usuario logueado. En desarrollo local, sin FRONTEND_URL definida,
// se permite cualquier origen (para no trabar el proxy de Vite).
const frontendUrl = process.env.FRONTEND_URL;
app.use(cors(frontendUrl ? { origin: frontendUrl } : {}));
app.use(express.json({ limit: "1mb" }));

app.use("/api/auth", authRoutes);
app.use("/api/affiliates", affiliatesRoutes);
app.use("/api/dashboard", dashboardRoutes);
app.use("/api/loans", loansRoutes);
app.use("/api/settings", settingsRoutes);
app.use("/api/services", servicesRoutes);
app.use("/api/users", usersRoutes);
app.use("/api/companies", companiesRoutes);
app.use("/api/audit", auditRoutes);
app.use("/api/agreements", agreementsRoutes);
app.use("/api/inventory", inventoryRoutes);
app.use("/api/finance", financeRoutes);
app.use("/api/pharmacy", pharmacyRoutes);
app.use("/api/portal", portalRoutes);
app.use("/api/company-requests", companyRequestsRoutes);
app.use("/api/company-documents", companyDocumentsRoutes);
app.use("/api/company-messages", companyMessagesRoutes);

app.get("/api/health", (_req, res) => res.json({ status: "ok" }));

const port = process.env.PORT || 4000;
ensurePermissionsExist().catch((e) => console.error("No se pudieron crear los permisos:", e));
ensureCompanyRole().catch((e) => console.error("No se pudo crear el rol Empresa:", e));
syncDependentsWithTitular()
  .then((n) => n > 0 && console.log(`Familiares dados de baja junto con su titular: ${n}`))
  .catch((e) => console.error("No se pudo sincronizar familiares:", e));

app.listen(port, () => {
  console.log(`API escuchando en http://localhost:${port}`);
});
