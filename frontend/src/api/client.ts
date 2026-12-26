// En tu compu (npm run dev) esto queda vacío y usa el proxy de Vite hacia
// http://localhost:4000. En Render, se define VITE_API_URL con la
// dirección pública del backend (ver README) y el build la usa acá.
const API_BASE = import.meta.env.VITE_API_URL || "/api";

function getToken() {
  return localStorage.getItem("token");
}

async function request(path: string, options: RequestInit = {}) {
  const token = getToken();
  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    },
  });

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error?.toString() || `Error ${res.status}`);
  }

  return res.json();
}

async function uploadFile(path: string, file: File) {
  const token = getToken();
  const formData = new FormData();
  formData.append("file", file);

  const res = await fetch(`${API_BASE}${path}`, {
    method: "POST",
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    body: formData,
  });

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error?.toString() || `Error ${res.status}`);
  }

  return res.json();
}

async function sendForm(path: string, formData: FormData) {
  const token = getToken();
  const res = await fetch(`${API_BASE}${path}`, {
    method: "POST",
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    body: formData,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error?.toString() || `Error ${res.status}`);
  }
  return res.json();
}

async function downloadFile(path: string, fallbackFileName: string) {
  const token = getToken();
  const res = await fetch(`${API_BASE}${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
  });

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error?.toString() || `Error ${res.status}`);
  }

  const blob = await res.blob();
  const disposition = res.headers.get("Content-Disposition") || "";
  const match = disposition.match(/filename="(.+)"/);
  const fileName = match ? match[1] : fallbackFileName;

  const url = window.URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.URL.revokeObjectURL(url);
}

export const api = {
  login: (username: string, password: string) =>
    request("/auth/login", { method: "POST", body: JSON.stringify({ username, password }) }),
  changePassword: (currentPassword: string, newPassword: string) =>
    request("/auth/change-password", { method: "POST", body: JSON.stringify({ currentPassword, newPassword }) }),
  // Portal de empresas
  portalMe: () => request("/portal/me"),
  portalAffiliates: (status: string) => request(`/portal/affiliates?status=${status}`),
  downloadPortalLiquidacion: (month: string) =>
    downloadFile(`/portal/liquidacion?month=${month}`, `liquidacion-${month}.xlsx`),
  portalRequests: () => request("/portal/requests"),
  portalCreateRequest: (data: Record<string, string | number>, file?: File | null) => {
    const fd = new FormData();
    Object.entries(data).forEach(([k, v]) => fd.append(k, String(v)));
    if (file) fd.append("file", file);
    return sendForm("/portal/requests", fd);
  },
  portalOrders: (month: string) => request(`/portal/orders${month ? `?month=${month}` : ""}`),
  downloadPortalOrder: (id: number) => downloadFile(`/portal/orders/${id}/pdf`, "orden-de-compra.pdf"),
  portalDeposits: () => request("/portal/deposits"),
  portalCreateDeposit: (data: Record<string, string>, file: File) => {
    const fd = new FormData();
    Object.entries(data).forEach(([k, v]) => fd.append(k, v));
    fd.append("file", file);
    return sendForm("/portal/deposits", fd);
  },
  downloadPortalDeposit: (id: number) => downloadFile(`/portal/deposits/${id}/file`, "comprobante.pdf"),
  companyDeposits: (status: string) => request(`/company-requests/deposits?status=${status}`),
  downloadCompanyDeposit: (id: number) => downloadFile(`/company-requests/deposits/${id}/file`, "comprobante.pdf"),
  resolveCompanyDeposit: (id: number, status: string, note: string) =>
    request(`/company-requests/deposits/${id}`, { method: "PUT", body: JSON.stringify({ status, note }) }),
  companyDocuments: (companyId: number) => request(`/company-documents/company/${companyId}`),
  uploadCompanyDocument: (companyId: number, data: Record<string, string>, file: File) => {
    const fd = new FormData();
    Object.entries(data).forEach(([k, v]) => fd.append(k, v));
    fd.append("file", file);
    return sendForm(`/company-documents/company/${companyId}`, fd);
  },
  downloadCompanyDocument: (id: number, fileName: string) => downloadFile(`/company-documents/${id}/file`, fileName),
  deleteCompanyDocument: (id: number) => request(`/company-documents/${id}`, { method: "DELETE" }),
  receivedDocuments: (status: string) => request(`/company-documents/received?status=${status}`),
  portalDocuments: () => request("/portal/documents"),
  portalUploadDocument: (data: Record<string, string>, file: File) => {
    const fd = new FormData();
    Object.entries(data).forEach(([k, v]) => fd.append(k, v));
    fd.append("file", file);
    return sendForm("/portal/documents", fd);
  },
  downloadPortalDocument: (id: number, fileName: string) => downloadFile(`/portal/documents/${id}/file`, fileName),
  downloadRequestAttachment: (id: number) =>
    downloadFile(`/company-requests/${id}/attachment`, "formulario-baja.pdf"),
  // Acceso de una empresa al portal (lo administra la Mutual)
  portalUser: (companyId: number) => request(`/companies/${companyId}/portal-user`),
  createPortalUser: (companyId: number, data: unknown) =>
    request(`/companies/${companyId}/portal-user`, { method: "POST", body: JSON.stringify(data) }),
  resetPortalUser: (companyId: number) =>
    request(`/companies/${companyId}/portal-user/reset-password`, { method: "POST" }),
  togglePortalUser: (companyId: number) =>
    request(`/companies/${companyId}/portal-user/toggle-active`, { method: "POST" }),
  updatePortalUser: (companyId: number, data: { fullName?: string; username?: string }) =>
    request(`/companies/${companyId}/portal-user`, { method: "PUT", body: JSON.stringify(data) }),
  removePortalUser: (companyId: number) =>
    request(`/companies/${companyId}/portal-user`, { method: "DELETE" }),
  // Mensajes con las empresas
  companyMessages: (companyId: number) => request(`/company-messages/company/${companyId}`),
  sendCompanyMessage: (companyId: number, data: { subject: string; body: string }) =>
    request(`/company-messages/company/${companyId}`, { method: "POST", body: JSON.stringify(data) }),
  receivedMessages: (status: string) => request(`/company-messages/received?status=${status}`),
  markMessageRead: (id: number) => request(`/company-messages/${id}/read`, { method: "POST" }),
  portalMessages: () => request("/portal/messages"),
  portalUnreadMessages: () => request("/portal/messages/unread"),
  portalMarkMessagesRead: () => request("/portal/messages/read", { method: "POST" }),
  portalSendMessage: (data: { subject: string; body: string }) =>
    request("/portal/messages", { method: "POST", body: JSON.stringify(data) }),
  companyRequests: (status: string) => request(`/company-requests?status=${status}`),
  companyRequestsCount: () => request("/company-requests/count"),
  resolveCompanyRequest: (id: number, status: string, note: string) =>
    request(`/company-requests/${id}`, { method: "PUT", body: JSON.stringify({ status, note }) }),
  dashboard: () => request("/dashboard"),
  searchIndex: () => request("/affiliates/search-index"),
  searchAffiliates: (q: string) => request(`/affiliates/search?q=${encodeURIComponent(q)}`),
  listAffiliates: (params?: Record<string, string | undefined>) => {
    const qs = new URLSearchParams();
    Object.entries(params || {}).forEach(([k, v]) => { if (v) qs.set(k, v); });
    const q = qs.toString();
    return request(`/affiliates${q ? `?${q}` : ""}`);
  },
  affiliateFilterOptions: () => request("/affiliates/filter-options"),
  listLoans: (params?: Record<string, string | undefined>) => {
    const qs = new URLSearchParams();
    Object.entries(params || {}).forEach(([k, v]) => { if (v) qs.set(k, v); });
    const q = qs.toString();
    return request(`/loans${q ? `?${q}` : ""}`);
  },
  searchLoans: (q: string) => request(`/loans/search?q=${encodeURIComponent(q)}`),
  getAffiliate: (id: number) => request(`/affiliates/${id}`),
  createAffiliate: (data: unknown) =>
    request("/affiliates", { method: "POST", body: JSON.stringify(data) }),
  updateAffiliate: (id: number, data: unknown) =>
    request(`/affiliates/${id}`, { method: "PUT", body: JSON.stringify(data) }),
  deactivateAffiliate: (id: number, data?: { date?: string; note?: string }) =>
    request(`/affiliates/${id}/deactivate`, { method: "POST", body: JSON.stringify(data || {}) }),
  activateAffiliate: (id: number, data?: { date?: string; companyId?: number | null; note?: string }) =>
    request(`/affiliates/${id}/activate`, { method: "POST", body: JSON.stringify(data || {}) }),
  loansByAffiliate: (affiliateId: number) => request(`/loans/affiliate/${affiliateId}`),
  getLoan: (id: number) => request(`/loans/${id}`),
  setLoanAuthorized: (id: number, authorizedName: string, authorizedDni: string) =>
    request(`/loans/${id}/authorized`, { method: "PUT", body: JSON.stringify({ authorizedName, authorizedDni }) }),
  createLoan: (data: unknown) => request("/loans", { method: "POST", body: JSON.stringify(data) }),
  updateLoan: (id: number, data: unknown) =>
    request(`/loans/${id}`, { method: "PUT", body: JSON.stringify(data) }),
  registerPayment: (data: unknown) =>
    request("/loans/payments", { method: "POST", body: JSON.stringify(data) }),
  downloadOrdenCompra: (loanId: number, orderNumber: string) =>
    downloadFile(`/loans/${loanId}/forms/orden-compra`, `orden-compra-${orderNumber}.pdf`),
  signLoan: (loanId: number, image: string) =>
    request(`/loans/${loanId}/signature`, { method: "POST", body: JSON.stringify({ image }) }),
  deleteLoan: (loanId: number) => request(`/loans/${loanId}`, { method: "DELETE" }),
  downloadBackupExcel: () => downloadFile("/settings/backup-excel", "respaldo-mutual.xlsx"),
  getInterestRates: () => request("/settings/interest-rate"),
  setInterestRate: (data: unknown) =>
    request("/settings/interest-rate", { method: "POST", body: JSON.stringify(data) }),
  getOrderCounter: () => request("/settings/order-counter"),
  setOrderCounter: (nextNumber: number) =>
    request("/settings/order-counter", { method: "POST", body: JSON.stringify({ nextNumber }) }),
  getClosingDay: () => request("/settings/closing-day"),
  previewDueDates: () => request("/settings/closing-day/recalculate"),
  applyDueDates: () => request("/settings/closing-day/recalculate", { method: "POST" }),
  setClosingDay: (closingDay: number | null) =>
    request("/settings/closing-day", { method: "POST", body: JSON.stringify({ closingDay }) }),
  pharmacyLookup: (q: string) => request(`/pharmacy/lookup?q=${encodeURIComponent(q)}`),
  getPharmacyDiscounts: () => request("/settings/pharmacy-discounts"),
  setPharmacyDiscount: (socioType: string, medicinesPct: number, productsPct: number) =>
    request("/settings/pharmacy-discounts", { method: "POST", body: JSON.stringify({ socioType, medicinesPct, productsPct }) }),
  getMembershipFees: () => request("/settings/membership-fees"),
  getServiceTypes: () => request("/services/types"),
  createServiceType: (data: { name: string; defaultAmount: number }) =>
    request("/services/types", { method: "POST", body: JSON.stringify(data) }),
  updateServiceType: (id: number, data: { name?: string; defaultAmount?: number; active?: boolean }) =>
    request(`/services/types/${id}`, { method: "PUT", body: JSON.stringify(data) }),
  assignService: (data: { serviceTypeId: number; affiliateId?: number; dependentId?: number; amount: number }) =>
    request("/services/assign", { method: "POST", body: JSON.stringify(data) }),
  updatePersonService: (id: number, amount: number) =>
    request(`/services/assign/${id}`, { method: "PUT", body: JSON.stringify({ amount }) }),
  removePersonService: (id: number) => request(`/services/assign/${id}`, { method: "DELETE" }),
  setMembershipFee: (socioType: string, feeAmount: number) =>
    request("/settings/membership-fees", { method: "POST", body: JSON.stringify({ socioType, feeAmount }) }),
  listUsers: () => request("/users"),
  listRoles: () => request("/users/roles"),
  listPermissionKeys: () => request("/users/permissions"),
  createRole: (data: unknown) => request("/users/roles", { method: "POST", body: JSON.stringify(data) }),
  updateRole: (id: number, data: unknown) =>
    request(`/users/roles/${id}`, { method: "PUT", body: JSON.stringify(data) }),
  deleteRole: (id: number) => request(`/users/roles/${id}`, { method: "DELETE" }),
  changeUserRole: (id: number, roleId: number) =>
    request(`/users/${id}/role`, { method: "POST", body: JSON.stringify({ roleId }) }),
  createUser: (data: unknown) => request("/users", { method: "POST", body: JSON.stringify(data) }),
  updateUser: (id: number, data: { fullName?: string; username?: string }) =>
    request(`/users/${id}`, { method: "PUT", body: JSON.stringify(data) }),
  removeUser: (id: number) => request(`/users/${id}`, { method: "DELETE" }),
  toggleUserActive: (id: number) => request(`/users/${id}/toggle-active`, { method: "POST" }),
  resetUserPassword: (id: number, password: string) =>
    request(`/users/${id}/reset-password`, { method: "POST", body: JSON.stringify({ password }) }),
  getUserPermissions: (id: number) => request(`/users/${id}/permissions`),
  setUserPermissions: (id: number, permissionKeys: string[], denyKeys: string[] = []) =>
    request(`/users/${id}/permissions`, { method: "POST", body: JSON.stringify({ permissionKeys, denyKeys }) }),
  listCompanies: () => request("/companies"),
  getCompany: (id: number) => request(`/companies/${id}`),
  createCompany: (data: unknown) => request("/companies", { method: "POST", body: JSON.stringify(data) }),
  updateCompany: (id: number, data: unknown) =>
    request(`/companies/${id}`, { method: "PUT", body: JSON.stringify(data) }),
  deleteCompany: (id: number, confirmName: string) =>
    request(`/companies/${id}/delete`, { method: "POST", body: JSON.stringify({ confirmName }) }),
  toggleCompanyActive: (id: number) => request(`/companies/${id}/toggle-active`, { method: "POST" }),
  listAgreements: (kind?: string) => request(`/agreements${kind ? `?kind=${kind}` : ""}`),
  createAgreement: (data: unknown) => request("/agreements", { method: "POST", body: JSON.stringify(data) }),
  updateAgreement: (id: number, data: unknown) =>
    request(`/agreements/${id}`, { method: "PUT", body: JSON.stringify(data) }),
  toggleAgreementActive: (id: number) => request(`/agreements/${id}/toggle-active`, { method: "POST" }),
  listInventoryItems: () => request("/inventory/items"),
  createInventoryItem: (data: unknown) => request("/inventory/items", { method: "POST", body: JSON.stringify(data) }),
  updateInventoryItem: (id: number, data: unknown) =>
    request(`/inventory/items/${id}`, { method: "PUT", body: JSON.stringify(data) }),
  toggleInventoryItemActive: (id: number) => request(`/inventory/items/${id}/toggle-active`, { method: "POST" }),
  listInventoryLoans: (params?: { itemId?: number; active?: boolean }) => {
    const qs = new URLSearchParams();
    if (params?.itemId) qs.set("itemId", String(params.itemId));
    if (params?.active) qs.set("active", "true");
    const s = qs.toString();
    return request(`/inventory/loans${s ? `?${s}` : ""}`);
  },
  createInventoryLoan: (data: unknown) => request("/inventory/loans", { method: "POST", body: JSON.stringify(data) }),
  returnInventoryLoan: (id: number, data?: { kmIn?: number; notes?: string }) =>
    request(`/inventory/loans/${id}/return`, { method: "POST", body: JSON.stringify(data || {}) }),
  createInventoryPurchase: (itemId: number, data: unknown) =>
    request(`/inventory/items/${itemId}/purchases`, { method: "POST", body: JSON.stringify(data) }),
  getInventorySummary: (month: string) => request(`/inventory/summary?month=${month}`),
  // ---- Cobranzas y caja ----
  financeAccounts: () => request("/finance/accounts"),
  createFinanceAccount: (data: unknown) => request("/finance/accounts", { method: "POST", body: JSON.stringify(data) }),
  updateFinanceAccount: (id: number, data: unknown) =>
    request(`/finance/accounts/${id}`, { method: "PUT", body: JSON.stringify(data) }),
  financeCategories: () => request("/finance/categories"),
  createFinanceCategory: (data: unknown) => request("/finance/categories", { method: "POST", body: JSON.stringify(data) }),
  listMovements: (params: Record<string, string>) => {
    const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== "")).toString();
    return request(`/finance/movements${q ? `?${q}` : ""}`);
  },
  createMovement: (data: unknown) => request("/finance/movements", { method: "POST", body: JSON.stringify(data) }),
  voidMovement: (id: number, reason: string) =>
    request(`/finance/movements/${id}/void`, { method: "POST", body: JSON.stringify({ reason }) }),
  uploadMovementAttachment: (id: number, file: File) => uploadFile(`/finance/movements/${id}/attachments`, file),
  downloadMovementAttachment: (id: number, attId: number, name: string) =>
    downloadFile(`/finance/movements/${id}/attachments/${attId}`, name),
  financeSummary: (from: string, to: string) => request(`/finance/summary?from=${from}&to=${to}`),
  downloadFinanceExport: (from: string, to: string) =>
    downloadFile(`/finance/export?from=${from}&to=${to}`, `caja-${from}-a-${to}.xlsx`),
  collectionPreview: (companyId: number, month: string) =>
    request(`/finance/collections/preview?companyId=${companyId}&month=${month}`),
  collectionsOverdue: (month: string) => request(`/finance/collections/overdue?month=${month}`),
  collectionsSummary: (month: string) => request(`/finance/collections/summary?month=${month}`),
  listCollections: (month: string) => request(`/finance/collections?month=${month}`),
  createCollection: (data: unknown) => request("/finance/collections", { method: "POST", body: JSON.stringify(data) }),
  voidCollection: (id: number, reason: string) =>
    request(`/finance/collections/${id}/void`, { method: "POST", body: JSON.stringify({ reason }) }),
  importCompanies: (file: File) => uploadFile("/companies/import", file),
  importAffiliates: (file: File) => uploadFile("/affiliates/import", file),
  downloadCompanyReportExcel: (id: number, companyName: string) =>
    downloadFile(`/companies/${id}/report/excel`, `estado-afiliados-${companyName}.xlsx`),
  downloadCompanyLiquidacion: (id: number, companyName: string, month: string) =>
    downloadFile(`/companies/${id}/liquidacion?month=${month}`, `liquidacion-${companyName}-${month}.xlsx`),
  downloadCompanyReportPdf: (id: number, companyName: string) =>
    downloadFile(`/companies/${id}/report/pdf`, `estado-afiliados-${companyName}.pdf`),
  updateDependent: (affiliateId: number, depId: number, data: Record<string, unknown>) =>
    request(`/affiliates/${affiliateId}/dependents/${depId}`, { method: "PUT", body: JSON.stringify(data) }),
  createDependent: (affiliateId: number, data: unknown) =>
    request(`/affiliates/${affiliateId}/dependents`, { method: "POST", body: JSON.stringify(data) }),
  downloadMedifeAlta: (month: string) => downloadFile(`/affiliates/reports/medife-alta?month=${month}`, `alta-medife-${month}.xlsx`),
  downloadFichaAlta: (affiliateId: number, name: string) =>
    downloadFile(`/affiliates/${affiliateId}/forms/alta`, `ficha-alta-${name}.pdf`),
  downloadFichaFamiliares: (affiliateId: number, name: string) =>
    downloadFile(`/affiliates/${affiliateId}/forms/familiares`, `ficha-familiares-${name}.pdf`),
  downloadLiquidacion: (
    affiliateId: number,
    name: string,
    extras: { obraSocial: number; cuotaMutual: number; sueldoBruto: number }
  ) => {
    const query = new URLSearchParams({
      obraSocial: String(extras.obraSocial),
      cuotaMutual: String(extras.cuotaMutual),
      sueldoBruto: String(extras.sueldoBruto),
    }).toString();
    return downloadFile(`/affiliates/${affiliateId}/forms/liquidacion?${query}`, `liquidacion-${name}.xlsx`);
  },
  getAuditLogs: (params: Record<string, string>) => {
    const query = new URLSearchParams(params).toString();
    return request(`/audit${query ? `?${query}` : ""}`);
  },
  getAuditEntityTypes: () => request("/audit/entity-types"),
};
