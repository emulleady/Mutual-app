import ExcelJS from "exceljs";
import { prisma } from "../../db";

// Excel de respaldo y contingencia: toda la base en hojas, más una hoja
// "Liquidación" con fórmulas para poder seguir liquidando a las empresas si
// la aplicación no estuviera disponible.

const AR_MS = 3 * 3600 * 1000;
// Momentos (fecha y hora reales): se llevan a hora de Argentina para que el día coincida.
const art = (d?: Date | null): Date | null => (d ? new Date(d.getTime() - AR_MS) : null);
// Fechas de calendario (nacimiento, firma Medife): ya vienen a medianoche UTC.
const day = (d?: Date | null): Date | null => d ?? null;
const periodNum = (d: Date): number => {
  const a = new Date(d.getTime() - AR_MS);
  return a.getUTCFullYear() * 100 + (a.getUTCMonth() + 1);
};
const yn = (b: boolean) => (b ? "Sí" : "No");
const money = '#,##0.00;[Red]-#,##0.00';
const DATE = "dd/mm/yyyy";

type Col = { h: string; w?: number; fmt?: string };
const NAVY = "FF1F4A74";

function addSheet(wb: ExcelJS.Workbook, name: string, cols: Col[], rows: any[][], freezeCols = 0) {
  const ws = wb.addWorksheet(name, { views: [{ state: "frozen", xSplit: freezeCols, ySplit: 1 }] });
  ws.columns = cols.map((c) => ({ header: c.h, width: c.w ?? 16, style: c.fmt ? { numFmt: c.fmt } : {} }));
  const head = ws.getRow(1);
  head.font = { bold: true, color: { argb: "FFFFFFFF" } };
  head.alignment = { vertical: "middle", wrapText: true };
  head.height = 30;
  head.eachCell((c) => { c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: NAVY } }; });
  for (const r of rows) ws.addRow(r);
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } };
  return ws;
}

const sortKey = (s: string) => s.toLowerCase();

export async function buildBackupWorkbook(): Promise<ExcelJS.Workbook> {
  const generatedAt = new Date();
  const wb = new ExcelJS.Workbook();
  wb.creator = "Sistema de Gestión Integral de Asociados";
  wb.created = generatedAt;

  const [companies, affiliates, dependents, loans, loanPayments, companyPayments, accounts, movements,
    agreements, items, itemLoans, itemPurchases, services, personServices, fees, discounts, periods, events, closing] = await Promise.all([
    prisma.company.findMany({ orderBy: { name: "asc" } }),
    prisma.affiliate.findMany({ orderBy: [{ lastName: "asc" }, { firstName: "asc" }], include: { company: true, periods: true } }),
    prisma.dependent.findMany({ orderBy: { id: "asc" }, include: { affiliate: { include: { company: true } } } }),
    prisma.loan.findMany({ orderBy: { grantedAt: "asc" }, include: { affiliate: { include: { company: true } }, installments: { orderBy: { number: "asc" } } } }),
    prisma.loanPayment.findMany({ orderBy: { paidAt: "asc" }, include: { installment: { include: { loan: { include: { affiliate: true } } } } } }),
    prisma.companyPayment.findMany({ orderBy: { receivedAt: "asc" }, include: { company: true, account: true } }),
    prisma.cashAccount.findMany({ orderBy: { name: "asc" } }),
    prisma.cashMovement.findMany({ orderBy: { date: "asc" }, include: { account: true, category: true, _count: { select: { attachments: true } } } }),
    prisma.agreement.findMany({ orderBy: { name: "asc" } }),
    prisma.inventoryItem.findMany({ orderBy: { name: "asc" } }),
    prisma.inventoryLoan.findMany({ orderBy: { deliveredAt: "asc" }, include: { item: true, affiliate: true } }),
    prisma.inventoryPurchase.findMany({ orderBy: { purchasedAt: "asc" }, include: { item: true } }),
    prisma.serviceType.findMany({ orderBy: { name: "asc" } }),
    prisma.personService.findMany({ orderBy: { id: "asc" }, include: { serviceType: true, affiliate: true, dependent: { include: { affiliate: true } } } }),
    prisma.membershipFeeSetting.findMany({ orderBy: { socioType: "asc" } }),
    prisma.pharmacyDiscountSetting.findMany({ orderBy: { socioType: "asc" } }),
    prisma.affiliateMembershipPeriod.findMany({ orderBy: [{ affiliateId: "asc" }, { startDate: "asc" }], include: { affiliate: true, company: true } }),
    prisma.affiliateEvent.findMany({ orderBy: { occurredAt: "asc" }, include: { affiliate: true } }),
    prisma.statementSetting.findUnique({ where: { id: 1 } }),
  ]);

  // ---- Cuota social efectiva (misma lógica que la liquidación mensual) ----
  const feeByType = new Map<string, number>(fees.map((f: any) => [f.socioType.trim().toLowerCase(), f.feeAmount]));
  const feeFor = (own: number | null | undefined, socioType: string | null | undefined): number => {
    if (own != null) return own;
    if (!socioType) return 0;
    return feeByType.get(socioType.trim().toLowerCase()) ?? 0;
  };
  const titularFee = (a: any) => {
    const t = a.socioType || "Activo";
    return t.toLowerCase() === "no socio" ? 0 : feeFor(a.feeAmount, t);
  };
  const dependentFee = (d: any, titularType: string) => {
    const socioType = (d.socioType && d.socioType.trim()) || "Participante";
    if (socioType.toLowerCase() === "no socio") return 0;
    const tl = socioType.trim().toLowerCase();
    const dependsOnTitular = tl === "participante" || tl === "adherente";
    let fee = feeFor(d.feeAmount, dependsOnTitular ? `${socioType.trim()} ${titularType}` : socioType);
    if (dependsOnTitular && fee <= 0) fee = feeFor(d.feeAmount, socioType);
    return fee;
  };

  // ======================= LEEME (se completa al final) =======================
  const readme = wb.addWorksheet("LEEME");

  // ======================= Liquidación (fórmulas) — se llena al final =======================
  const liq = wb.addWorksheet("Liquidación");
  const gen = wb.addWorksheet("Nueva orden");

  // ======================= Asociados =======================
  addSheet(wb, "Asociados", [
    { h: "Nº Asociado", w: 13 }, { h: "Apellido", w: 20 }, { h: "Nombre", w: 20 }, { h: "DNI", w: 12 }, { h: "CUIL", w: 14 },
    { h: "Fecha de nacimiento", w: 13, fmt: DATE }, { h: "Domicilio", w: 24 }, { h: "N°", w: 7 }, { h: "Casa/Dpto", w: 9 }, { h: "Piso/Dpto", w: 9 },
    { h: "Localidad", w: 16 }, { h: "Provincia", w: 14 }, { h: "Teléfono", w: 15 }, { h: "Email", w: 26 },
    { h: "Tipo de socio", w: 16 }, { h: "Cuota propia", w: 12, fmt: money }, { h: "Cuota efectiva", w: 12, fmt: money }, { h: "Medife", w: 11, fmt: money },
    { h: "Firmó Medife", w: 12, fmt: DATE }, { h: "Estado", w: 11 }, { h: "Empresa", w: 24 }, { h: "Yacimiento", w: 14 }, { h: "Puesto", w: 14 },
    { h: "Ingreso empresa", w: 12, fmt: DATE }, { h: "Baja", w: 12, fmt: DATE }, { h: "Alta nuevo", w: 12, fmt: DATE }, { h: "Baja (2)", w: 12, fmt: DATE },
    { h: "Obra social", w: 16 }, { h: "Cobertura", w: 12 }, { h: "Ingreso obra social", w: 12, fmt: DATE }, { h: "Estado padrón", w: 14 },
    { h: "Fecha de asociación", w: 13, fmt: DATE }, { h: "Cargado el", w: 13, fmt: DATE },
  ], affiliates.map((a: any) => [
    a.affiliateNumber, a.lastName, a.firstName, a.dni, a.cuil, day(a.birthDate), a.address, a.addressNumber, a.addressType, a.floorApt,
    a.locality, a.province, a.phone, a.email, a.socioType || "Activo", a.feeAmount, titularFee(a), a.medifeFee, day(a.medifeSignedAt),
    a.status === "active" ? "Activo" : a.status === "inactive" ? "Inactivo" : a.status, a.company?.name, a.yacimiento, a.puesto,
    art(a.companyEntryDate), art(a.leaveDate1), art(a.reEntryDate), art(a.leaveDate2), a.healthProvider, a.coveragePercentage,
    art(a.healthProviderEntryDate), a.registryStatus, art(a.membershipDate), art(a.createdAt),
  ]), 3);

  // ======================= Familiares =======================
  addSheet(wb, "Familiares", [
    { h: "Nº Asociado titular", w: 13 }, { h: "Titular", w: 28 }, { h: "DNI titular", w: 12 }, { h: "Empresa", w: 24 },
    { h: "Familiar", w: 28 }, { h: "Parentesco", w: 13 }, { h: "DNI", w: 12 }, { h: "CUIL", w: 14 }, { h: "Fecha de nacimiento", w: 13, fmt: DATE },
    { h: "Activo", w: 8 }, { h: "Tipo de socio", w: 16 }, { h: "Cuota propia", w: 12, fmt: money }, { h: "Medife", w: 11, fmt: money },
    { h: "Obra social", w: 16 }, { h: "Cobertura", w: 12 }, { h: "Ingreso obra social", w: 12, fmt: DATE }, { h: "Estado padrón", w: 14 },
    { h: "Domicilio", w: 24 }, { h: "N°", w: 7 }, { h: "Localidad", w: 16 }, { h: "Teléfono", w: 15 }, { h: "Email", w: 26 },
  ], dependents.map((d: any) => [
    d.affiliate.affiliateNumber, `${d.affiliate.lastName} ${d.affiliate.firstName}`, d.affiliate.dni, d.affiliate.company?.name,
    d.fullName, d.parentesco, d.dni, d.cuil, day(d.birthDate), yn(d.active), d.socioType, d.feeAmount, d.medifeFee,
    d.healthProvider, d.coveragePercentage, art(d.healthProviderEntryDate), d.registryStatus, d.address, d.addressNumber, d.locality, d.phone, d.email,
  ]), 2);

  // ======================= Empresas =======================
  addSheet(wb, "Empresas", [
    { h: "Empresa", w: 30 }, { h: "CUIT", w: 15 }, { h: "Domicilio", w: 28 }, { h: "Teléfono", w: 15 }, { h: "Email", w: 26 },
    { h: "Contacto", w: 22 }, { h: "Email contacto", w: 26 }, { h: "Celular contacto", w: 15 }, { h: "Activa", w: 8 },
  ], companies.map((c: any) => [c.name, c.cuit, c.address, c.phone, c.email, c.contactName, c.contactEmail, c.contactMobile, yn(c.active)]), 1);

  // ======================= Cuotas (una fila por cuota) =======================
  const cuotaRows: any[][] = [];
  type CuotaCalc = { company: string; period: number; saldo: number; vigente: boolean };
  const cuotaCalc: CuotaCalc[] = [];
  const todayAR = art(generatedAt)!;
  const ACTIVE_LOAN = new Set(["active", "overdue", "pending", "approved"]);
  loans.forEach((l: any) => {
    const vigente = ACTIVE_LOAN.has(l.status);
    for (const i of l.installments) {
      const r = cuotaRows.length + 2;
      const saldo = Number((i.amount - i.paidAmount).toFixed(2));
      const due = art(i.dueDate)!;
      const estado = saldo <= 0.005 ? "Pagada" : due < todayAR ? "Vencida" : "Pendiente";
      cuotaRows.push([
        l.orderNumber || String(l.id), l.affiliate.affiliateNumber, `${l.affiliate.lastName} ${l.affiliate.firstName}`, l.affiliate.dni,
        l.affiliate.company?.name, `${i.number}/${l.installmentsCount}`, due, periodNum(i.dueDate), i.amount, i.paidAmount,
        { formula: `I${r}-J${r}`, result: saldo },
        { formula: `IF(K${r}<=0.005,"Pagada",IF(G${r}<TODAY(),"Vencida","Pendiente"))`, result: estado },
        art(i.paidAt), vigente ? "Sí" : "No",
      ]);
      cuotaCalc.push({ company: l.affiliate.company?.name || "", period: periodNum(i.dueDate), saldo, vigente });
    }
  });
  addSheet(wb, "Cuotas", [
    { h: "Orden N°", w: 16 }, { h: "Nº Asociado", w: 12 }, { h: "Asociado", w: 28 }, { h: "DNI", w: 12 }, { h: "Empresa", w: 24 },
    { h: "Cuota", w: 8 }, { h: "Vencimiento", w: 13, fmt: DATE }, { h: "Período (AAAAMM)", w: 11, fmt: "0" },
    { h: "Importe", w: 13, fmt: money }, { h: "Pagado", w: 13, fmt: money }, { h: "Saldo", w: 13, fmt: money },
    { h: "Estado", w: 11 }, { h: "Fecha de pago", w: 13, fmt: DATE }, { h: "Orden vigente", w: 9 },
  ], cuotaRows, 3);

  // ======================= Órdenes de compra =======================
  const statusEs: Record<string, string> = { active: "Vigente", overdue: "Vigente", pending: "Vigente", approved: "Vigente", cancelled: "Anulada", rejected: "Rechazada" };
  const ordRows = loans.map((l: any, idx: number) => {
    const r = idx + 2;
    const num = l.orderNumber || String(l.id);
    const pagadas = l.installments.filter((i: any) => i.amount - i.paidAmount <= 0.005).length;
    const saldo = Number(l.installments.reduce((s: number, i: any) => s + (i.amount - i.paidAmount), 0).toFixed(2));
    return [
      num, art(l.grantedAt), l.affiliate.affiliateNumber, `${l.affiliate.lastName} ${l.affiliate.firstName}`, l.affiliate.dni,
      l.affiliate.company?.name, l.loanType, l.amount, l.installmentsCount, l.installmentValue, statusEs[l.status] || l.status,
      yn(!!l.signatureImage), art(l.signedAt), l.cancellationReason,
      { formula: `COUNTIFS(Cuotas!A:A,A${r},Cuotas!L:L,"Pagada")`, result: pagadas },
      { formula: `SUMIFS(Cuotas!K:K,Cuotas!A:A,A${r})`, result: saldo },
    ];
  });
  addSheet(wb, "Órdenes", [
    { h: "Orden N°", w: 16 }, { h: "Fecha", w: 13, fmt: DATE }, { h: "Nº Asociado", w: 12 }, { h: "Asociado", w: 28 }, { h: "DNI", w: 12 },
    { h: "Empresa", w: 24 }, { h: "Comercio", w: 20 }, { h: "Importe total", w: 14, fmt: money }, { h: "Cuotas", w: 8 }, { h: "Valor cuota", w: 13, fmt: money },
    { h: "Estado", w: 11 }, { h: "Firmada en pantalla", w: 10 }, { h: "Fecha firma", w: 13, fmt: DATE }, { h: "Motivo de anulación", w: 24 },
    { h: "Cuotas pagadas", w: 9 }, { h: "Saldo pendiente", w: 14, fmt: money },
  ], ordRows, 1);

  // ======================= Pagos =======================
  addSheet(wb, "Pagos de cuotas", [
    { h: "Fecha", w: 13, fmt: DATE }, { h: "Orden N°", w: 16 }, { h: "Cuota", w: 8 }, { h: "Nº Asociado", w: 12 }, { h: "Asociado", w: 28 }, { h: "Monto", w: 13, fmt: money },
  ], loanPayments.map((p: any) => [
    art(p.paidAt), p.installment.loan.orderNumber || String(p.installment.loan.id), `${p.installment.number}/${p.installment.loan.installmentsCount}`,
    p.installment.loan.affiliate.affiliateNumber, `${p.installment.loan.affiliate.lastName} ${p.installment.loan.affiliate.firstName}`, p.amount,
  ]));

  // ======================= Cobranzas de empresas =======================
  addSheet(wb, "Cobranzas empresas", [
    { h: "Fecha recibido", w: 13, fmt: DATE }, { h: "Empresa", w: 26 }, { h: "Mes", w: 9 }, { h: "Recibido", w: 14, fmt: money }, { h: "Esperado", w: 14, fmt: money },
    { h: "Diferencia", w: 14, fmt: money }, { h: "Cuenta", w: 14 }, { h: "Marcó cuotas pagas", w: 10 }, { h: "Anulada", w: 9 }, { h: "Motivo anulación", w: 24 }, { h: "Notas", w: 28 },
  ], companyPayments.map((p: any, i: number) => [
    art(p.receivedAt), p.company.name, p.month, p.amount, p.expectedAmount,
    { formula: `D${i + 2}-E${i + 2}`, result: Number((p.amount - p.expectedAmount).toFixed(2)) },
    p.account.name, yn(p.markedPaid), yn(p.voided), p.voidedReason, p.notes,
  ]));

  // ======================= Caja =======================
  addSheet(wb, "Caja", [
    { h: "Fecha", w: 13, fmt: DATE }, { h: "Tipo", w: 10 }, { h: "Monto", w: 14, fmt: money }, { h: "Concepto", w: 36 }, { h: "Cuenta", w: 14 },
    { h: "Categoría", w: 18 }, { h: "Origen", w: 14 }, { h: "Anulado", w: 9 }, { h: "Motivo anulación", w: 24 }, { h: "Notas", w: 28 }, { h: "Comprobantes (en la app)", w: 12 },
  ], movements.map((m: any) => [
    art(m.date), m.type === "income" ? "Ingreso" : "Egreso", m.amount, m.concept, m.account.name, m.category?.name,
    m.source === "company_payment" ? "Cobranza empresa" : "Manual", yn(m.voided), m.voidedReason, m.notes, m._count?.attachments ?? 0,
  ]), 1);
  const accRows = accounts.map((a: any, i: number) => {
    const r = i + 2;
    const inc = movements.filter((m: any) => m.accountId === a.id && !m.voided && m.type === "income").reduce((s: number, m: any) => s + m.amount, 0);
    const exp = movements.filter((m: any) => m.accountId === a.id && !m.voided && m.type === "expense").reduce((s: number, m: any) => s + m.amount, 0);
    return [a.name, a.openingBalance, { formula: `B${r}+SUMIFS(Caja!C:C,Caja!E:E,A${r},Caja!B:B,"Ingreso",Caja!H:H,"No")-SUMIFS(Caja!C:C,Caja!E:E,A${r},Caja!B:B,"Egreso",Caja!H:H,"No")`, result: Number((a.openingBalance + inc - exp).toFixed(2)) }];
  });
  addSheet(wb, "Cuentas", [{ h: "Cuenta", w: 22 }, { h: "Saldo inicial", w: 16, fmt: money }, { h: "Saldo actual", w: 16, fmt: money }], accRows);

  // ======================= Convenios / Inventario / Servicios / Tarifas =======================
  addSheet(wb, "Convenios", [
    { h: "Tipo", w: 12 }, { h: "Nombre", w: 30 }, { h: "Detalle", w: 60 }, { h: "Activo", w: 8 },
  ], agreements.map((a: any) => [a.kind === "empresa" ? "Empresa" : "Comercio", a.name, a.details, yn(a.active)]));
  addSheet(wb, "Inventario", [
    { h: "Artículo", w: 30 }, { h: "Cantidad", w: 10 }, { h: "Valor unitario", w: 14, fmt: money }, { h: "Activo", w: 8 },
  ], items.map((i: any) => [i.name, i.quantity, i.unitValue, yn(i.active)]));
  addSheet(wb, "Inventario préstamos", [
    { h: "Artículo", w: 28 }, { h: "Cantidad", w: 9 }, { h: "Prestado a", w: 28 }, { h: "Entregado", w: 13, fmt: DATE }, { h: "Devuelto", w: 13, fmt: DATE },
    { h: "Km salida", w: 10 }, { h: "Km regreso", w: 10 }, { h: "Notas", w: 30 },
  ], itemLoans.map((l: any) => [
    l.item.name, l.quantity, l.affiliate ? `${l.affiliate.lastName} ${l.affiliate.firstName}` : l.borrowerName, art(l.deliveredAt), art(l.returnedAt), l.kmOut, l.kmIn, l.notes,
  ]));
  addSheet(wb, "Inventario compras", [
    { h: "Artículo", w: 28 }, { h: "Cantidad", w: 9 }, { h: "Costo unitario", w: 14, fmt: money }, { h: "Fecha", w: 13, fmt: DATE }, { h: "Notas", w: 30 },
  ], itemPurchases.map((p: any) => [p.item.name, p.quantity, p.unitCost, art(p.purchasedAt), p.notes]));
  addSheet(wb, "Servicios asignados", [
    { h: "Servicio", w: 24 }, { h: "Nº Asociado", w: 12 }, { h: "Persona", w: 30 }, { h: "Es familiar", w: 10 }, { h: "Monto", w: 13, fmt: money }, { h: "Activo", w: 8 }, { h: "Desde", w: 13, fmt: DATE }, { h: "Hasta", w: 13, fmt: DATE },
  ], personServices.map((s: any) => {
    const titular = s.affiliate || s.dependent?.affiliate;
    return [s.serviceType.name, titular?.affiliateNumber, s.dependent ? s.dependent.fullName : titular ? `${titular.lastName} ${titular.firstName}` : "", yn(!!s.dependent), s.amount, yn(s.active), art(s.createdAt), art(s.endedAt)];
  }));
  addSheet(wb, "Tarifas", [
    { h: "Tipo de socio", w: 28 }, { h: "Cuota social", w: 14, fmt: money }, { h: "Desc. medicamentos %", w: 14 }, { h: "Desc. productos %", w: 14 },
  ], Array.from(new Set([...fees.map((f: any) => f.socioType), ...discounts.map((d: any) => d.socioType)])).sort().map((t) => {
    const f = fees.find((x: any) => x.socioType === t); const d = discounts.find((x: any) => x.socioType === t);
    return [t, f?.feeAmount ?? null, d?.medicinesPct ?? null, d?.productsPct ?? null];
  }));
  addSheet(wb, "Períodos de alta-baja", [
    { h: "Nº Asociado", w: 12 }, { h: "Asociado", w: 28 }, { h: "Empresa", w: 24 }, { h: "Alta", w: 13, fmt: DATE }, { h: "Baja", w: 13, fmt: DATE }, { h: "Nota", w: 30 },
  ], periods.map((p: any) => [p.affiliate.affiliateNumber, `${p.affiliate.lastName} ${p.affiliate.firstName}`, p.company?.name, art(p.startDate), art(p.endDate), p.note]));
  addSheet(wb, "Historial", [
    { h: "Fecha", w: 16, fmt: "dd/mm/yyyy hh:mm" }, { h: "Nº Asociado", w: 12 }, { h: "Asociado", w: 28 }, { h: "Evento", w: 18 }, { h: "Descripción", w: 70 },
  ], events.map((e: any) => [art(e.occurredAt), e.affiliate.affiliateNumber, `${e.affiliate.lastName} ${e.affiliate.firstName}`, e.eventType, e.description]));

  // ======================= Cargos mensuales (cuota social, servicios y Medife) =======================
  const cargos: any[][] = [];
  type CargoCalc = { company: string; alta: number; monto: number; medife: number };
  const cargoCalc: CargoCalc[] = [];
  const serviceByAff = new Map<number, any[]>();
  const serviceByDep = new Map<number, any[]>();
  for (const s of personServices as any[]) {
    if (!s.active || !(s.amount > 0)) continue;
    if (s.affiliateId) serviceByAff.set(s.affiliateId, [...(serviceByAff.get(s.affiliateId) || []), s]);
    if (s.dependentId) serviceByDep.set(s.dependentId, [...(serviceByDep.get(s.dependentId) || []), s]);
  }
  const depsByAff = new Map<number, any[]>();
  for (const d of dependents as any[]) {
    if (!d.active) continue;
    if (d.registryStatus && d.registryStatus.toUpperCase().includes("BAJA")) continue;
    depsByAff.set(d.affiliateId, [...(depsByAff.get(d.affiliateId) || []), d]);
  }
  const pushCargo = (empresa: string, alta: number, a: any, quien: string, concepto: string, monto: number, medife: number) => {
    if (!(monto > 0) && !(medife > 0)) return;
    cargos.push([empresa, a.affiliateNumber, `${a.lastName} ${a.firstName}`, quien, concepto, monto || 0, medife || 0, alta]);
    cargoCalc.push({ company: empresa, alta, monto: monto || 0, medife: medife || 0 });
  };
  for (const a of affiliates as any[]) {
    if (a.status !== "active") continue;
    const empresa = a.company?.name || "";
    const alta = a.periods?.length ? Math.min(...a.periods.map((p: any) => periodNum(p.startDate))) : 0;
    const tType = a.socioType || "Activo";
    pushCargo(empresa, alta, a, "Titular", `Cuota social (${tType})`, titularFee(a), 0);
    pushCargo(empresa, alta, a, "Titular", "Medife", 0, Number(a.medifeFee || 0));
    for (const s of serviceByAff.get(a.id) || []) pushCargo(empresa, alta, a, "Titular", `Servicio: ${s.serviceType.name}`, s.amount, 0);
    for (const d of depsByAff.get(a.id) || []) {
      pushCargo(empresa, alta, a, d.fullName, `Cuota social (${d.socioType || "Participante"})`, dependentFee(d, tType), 0);
      pushCargo(empresa, alta, a, d.fullName, "Medife", 0, Number(d.medifeFee || 0));
      for (const s of serviceByDep.get(d.id) || []) pushCargo(empresa, alta, a, d.fullName, `Servicio: ${s.serviceType.name}`, s.amount, 0);
    }
  }
  addSheet(wb, "Cargos mensuales", [
    { h: "Empresa", w: 26 }, { h: "Nº Asociado", w: 12 }, { h: "Titular", w: 28 }, { h: "Persona", w: 28 }, { h: "Concepto", w: 36 },
    { h: "Monto a descontar", w: 15, fmt: money }, { h: "Medife", w: 12, fmt: money }, { h: "Alta desde (AAAAMM, 0 = siempre)", w: 14, fmt: "0" },
  ], cargos, 3);

  // ======================= Liquidación (con fórmulas) =======================
  const nowAR = art(generatedAt)!;
  liq.getColumn(1).width = 34; liq.getColumn(2).width = 18; liq.getColumn(3).width = 18; liq.getColumn(4).width = 18; liq.getColumn(5).width = 18; liq.getColumn(6).width = 18;
  liq.mergeCells("A1:F1");
  liq.getCell("A1").value = "LIQUIDACIÓN MENSUAL A EMPRESAS (cálculo con fórmulas)";
  liq.getCell("A1").font = { bold: true, size: 14, color: { argb: "FFFFFFFF" } };
  liq.getCell("A1").fill = { type: "pattern", pattern: "solid", fgColor: { argb: NAVY } };
  liq.getRow(1).height = 26;
  const lab = (addr: string, text: string) => { const c = liq.getCell(addr); c.value = text; c.font = { bold: true }; };
  const inputStyle = (addr: string) => {
    const c = liq.getCell(addr);
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFF2CC" } };
    c.border = { top: { style: "thin" }, left: { style: "thin" }, bottom: { style: "thin" }, right: { style: "thin" } };
    c.font = { bold: true };
  };
  const year = nowAR.getUTCFullYear(), month = nowAR.getUTCMonth() + 1, period = year * 100 + month;
  lab("A3", "Año (cambiar acá)"); liq.getCell("B3").value = year; inputStyle("B3");
  lab("A4", "Mes, 1 a 12 (cambiar acá)"); liq.getCell("B4").value = month; inputStyle("B4");
  lab("A5", "Período (AAAAMM)"); liq.getCell("B5").value = { formula: "B3*100+B4", result: period }; liq.getCell("B5").numFmt = "0";
  liq.getCell("D3").value = "Las celdas amarillas se pueden cambiar. El resto se calcula solo.";
  liq.getCell("D3").font = { italic: true, color: { argb: "FF555555" } };

  const sum = (company: string | null, per: number) => {
    const cuotas = cuotaCalc.filter((c) => c.vigente && c.period === per && c.saldo > 0 && (company === null || c.company === company)).reduce((s, c) => s + c.saldo, 0);
    const cg = cargoCalc.filter((c) => (company === null || c.company === company) && c.alta <= per);
    return { cuotas, social: cg.reduce((s, c) => s + c.monto, 0), medife: cg.reduce((s, c) => s + c.medife, 0) };
  };
  const fCuotas = (emp: string) => `SUMIFS(Cuotas!K:K,Cuotas!E:E,${emp},Cuotas!H:H,$B$5,Cuotas!N:N,"Sí")`;
  const fSocial = (emp: string) => `SUMIFS('Cargos mensuales'!F:F,'Cargos mensuales'!A:A,${emp},'Cargos mensuales'!H:H,"<="&$B$5)`;
  const fMedife = (emp: string) => `SUMIFS('Cargos mensuales'!G:G,'Cargos mensuales'!A:A,${emp},'Cargos mensuales'!H:H,"<="&$B$5)`;

  // --- Una empresa (elegida de una lista) ---
  lab("A7", "UNA EMPRESA"); liq.getCell("A7").font = { bold: true, size: 12 };
  lab("A8", "Empresa (elegir de la lista)");
  const firstCompany = (companies.find((c: any) => c.active) || companies[0] || { name: "" }) as any;
  liq.mergeCells("B8:D8");
  liq.getCell("B8").value = firstCompany.name; inputStyle("B8");
  liq.getCell("B8").dataValidation = { type: "list", allowBlank: false, formulae: [`Empresas!$A$2:$A$${Math.max(companies.length + 200, 300)}`] };
  const one = sum(firstCompany.name, period);
  const rows1: [string, string, number][] = [
    ["Cuotas de órdenes de compra del mes", fCuotas("$B$8"), one.cuotas],
    ["Cuota social y servicios", fSocial("$B$8"), one.social],
  ];
  rows1.forEach(([text, f, res], i) => {
    const r = 9 + i; lab(`A${r}`, text); liq.getCell(`B${r}`).value = { formula: f, result: Number(res.toFixed(2)) }; liq.getCell(`B${r}`).numFmt = money;
  });
  lab("A11", "TOTAL A DESCONTAR (sin Medife)"); liq.getCell("B11").value = { formula: "B9+B10", result: Number((one.cuotas + one.social).toFixed(2)) };
  lab("A12", "Medife"); liq.getCell("B12").value = { formula: fMedife("$B$8"), result: Number(one.medife.toFixed(2)) };
  lab("A13", "TOTAL CON MEDIFE"); liq.getCell("B13").value = { formula: "B11+B12", result: Number((one.cuotas + one.social + one.medife).toFixed(2)) };
  ["B9", "B10", "B11", "B12", "B13"].forEach((a) => (liq.getCell(a).numFmt = money));
  ["A11", "B11", "A13", "B13"].forEach((a) => (liq.getCell(a).font = { bold: true, size: 12 }));
  liq.getCell("D9").value = "Para ver el detalle persona por persona: en la hoja 'Cuotas' filtrar Empresa y Período; en 'Cargos mensuales' filtrar Empresa.";
  liq.getCell("D9").font = { italic: true, color: { argb: "FF555555" } };

  // --- Todas las empresas ---
  const startRow = 16;
  lab(`A${startRow - 1}`, "TODAS LAS EMPRESAS EN EL PERÍODO"); liq.getCell(`A${startRow - 1}`).font = { bold: true, size: 12 };
  const headers = ["Empresa", "Cuotas de órdenes", "Cuota social y servicios", "Total a descontar", "Medife", "Total con Medife"];
  headers.forEach((h, i) => {
    const c = liq.getCell(startRow, i + 1); c.value = h; c.font = { bold: true, color: { argb: "FFFFFFFF" } };
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: NAVY } }; c.alignment = { wrapText: true, horizontal: i ? "center" : "left" };
  });
  const activeCompanies = (companies as any[]).filter((c) => c.active);
  activeCompanies.forEach((c, i) => {
    const r = startRow + 1 + i; const s = sum(c.name, period);
    liq.getCell(`A${r}`).value = c.name;
    liq.getCell(`B${r}`).value = { formula: fCuotas(`$A${r}`), result: Number(s.cuotas.toFixed(2)) };
    liq.getCell(`C${r}`).value = { formula: fSocial(`$A${r}`), result: Number(s.social.toFixed(2)) };
    liq.getCell(`D${r}`).value = { formula: `B${r}+C${r}`, result: Number((s.cuotas + s.social).toFixed(2)) };
    liq.getCell(`E${r}`).value = { formula: fMedife(`$A${r}`), result: Number(s.medife.toFixed(2)) };
    liq.getCell(`F${r}`).value = { formula: `D${r}+E${r}`, result: Number((s.cuotas + s.social + s.medife).toFixed(2)) };
    ["B", "C", "D", "E", "F"].forEach((col) => (liq.getCell(`${col}${r}`).numFmt = money));
  });
  const endRow = startRow + activeCompanies.length;
  const totRow = endRow + 1;
  liq.getCell(`A${totRow}`).value = "TOTAL"; liq.getCell(`A${totRow}`).font = { bold: true };
  ["B", "C", "D", "E", "F"].forEach((col) => {
    const tot = activeCompanies.reduce((s, _c, i) => {
      const r = sum(activeCompanies[i].name, period);
      const v = col === "B" ? r.cuotas : col === "C" ? r.social : col === "D" ? r.cuotas + r.social : col === "E" ? r.medife : r.cuotas + r.social + r.medife;
      return s + v;
    }, 0);
    const c = liq.getCell(`${col}${totRow}`);
    c.value = { formula: `SUM(${col}${startRow + 1}:${col}${endRow})`, result: Number(tot.toFixed(2)) };
    c.numFmt = money; c.font = { bold: true };
    c.border = { top: { style: "medium" } };
  });
  liq.views = [{ state: "frozen", ySplit: 5 }];

  // ======================= Nueva orden (generador de cuotas) =======================
  gen.getColumn(1).width = 26; gen.getColumn(2).width = 16; gen.getColumn(3).width = 16; gen.getColumn(4).width = 18;
  gen.mergeCells("A1:D1");
  gen.getCell("A1").value = "GENERADOR DE CUOTAS PARA UNA ORDEN NUEVA";
  gen.getCell("A1").font = { bold: true, size: 14, color: { argb: "FFFFFFFF" } };
  gen.getCell("A1").fill = { type: "pattern", pattern: "solid", fgColor: { argb: NAVY } };
  const gl = (a: string, t: string) => { gen.getCell(a).value = t; gen.getCell(a).font = { bold: true }; };
  const gi = (a: string) => { const c = gen.getCell(a); c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFF2CC" } }; c.border = { top: { style: "thin" }, left: { style: "thin" }, bottom: { style: "thin" }, right: { style: "thin" } }; };
  gl("A3", "Orden N°"); gi("B3");
  gl("A4", "Cantidad de cuotas"); gen.getCell("B4").value = 3; gi("B4");
  gl("A5", "Valor de cada cuota"); gen.getCell("B5").value = 0; gen.getCell("B5").numFmt = money; gi("B5");
  gl("A6", "Vencimiento de la 1ª cuota"); gen.getCell("B6").value = new Date(Date.UTC(year, month, 5)); gen.getCell("B6").numFmt = DATE; gi("B6");
  gen.getCell("A7").value = closing?.closingDay
    ? `Día de cierre vigente: ${closing.closingDay}. Orden hasta ese día: 1ª cuota en el mes de la orden; después, en el mes siguiente.`
    : "Sin día de cierre configurado: la 1ª cuota va en el mes siguiente a la orden.";
  gen.getCell("A7").font = { italic: true, color: { argb: "FF555555" } };
  ["N° de cuota", "Vencimiento", "Importe", "Orden N°"].forEach((h, i) => {
    const c = gen.getCell(9, i + 1); c.value = h; c.font = { bold: true, color: { argb: "FFFFFFFF" } };
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: NAVY } };
  });
  for (let n = 1; n <= 36; n++) {
    const r = 9 + n;
    gen.getCell(`A${r}`).value = n;
    gen.getCell(`B${r}`).value = { formula: `IF(A${r}<=$B$4,EDATE($B$6,A${r}-1),"")`, result: n <= 3 ? new Date(Date.UTC(year, month - 1 + n, 5)) : ("" as any) }; gen.getCell(`B${r}`).numFmt = DATE;
    gen.getCell(`C${r}`).value = { formula: `IF(A${r}<=$B$4,$B$5,"")`, result: n <= 3 ? 0 : ("" as any) }; gen.getCell(`C${r}`).numFmt = money;
    gen.getCell(`D${r}`).value = { formula: `IF(A${r}<=$B$4,$B$3,"")`, result: "" };
  }

  // ======================= LEEME =======================
  readme.getColumn(1).width = 120;
  const lines: [string, boolean][] = [
    ["EXCEL DE RESPALDO Y CONTINGENCIA — Mutual Trabajadores Petrolero Privado de Tierra del Fuego", true],
    [`Generado el ${new Intl.DateTimeFormat("es-AR", { dateStyle: "full", timeStyle: "short", timeZone: "America/Argentina/Buenos_Aires" }).format(generatedAt)}`, false],
    ["", false],
    ["IMPORTANTE: este archivo tiene datos personales de todos los asociados. Guardalo en un lugar protegido (carpeta con contraseña / disco cifrado) y no lo compartas.", true],
    ["", false],
    ["CONTENIDO", true],
    [`Asociados (${affiliates.length}), Familiares (${dependents.length}), Empresas (${companies.length}), Órdenes (${loans.length}), Cuotas (${cuotaRows.length}), Pagos de cuotas, Cobranzas empresas, Caja, Cuentas, Convenios, Inventario, Servicios, Tarifas, Períodos y Historial.`, false],
    ["No incluye: fotos de comprobantes de Caja ni imágenes de firmas (están en la copia completa de la base, la del archivo .dump).", false],
    ["", false],
    ["CÓMO SEGUIR OPERANDO SI LA APLICACIÓN NO ESTÁ DISPONIBLE", true],
    ["1) LIQUIDACIÓN MENSUAL: hoja 'Liquidación'. Cambiá el Año y el Mes (celdas amarillas) y elegí la empresa: calcula cuotas de órdenes + cuota social + servicios + Medife. Abajo está el total de todas las empresas.", false],
    ["   Para el detalle persona por persona: en 'Cuotas' filtrá Empresa y Período (AAAAMM, ej. 202612); en 'Cargos mensuales' filtrá Empresa.", false],
    ["2) ORDEN DE COMPRA NUEVA: agregá una fila al final de 'Órdenes'. Usá la hoja 'Nueva orden' para generar las cuotas y copiá (pegado especial > valores) esas filas al final de 'Cuotas', completando Asociado, Empresa, Período (año*100+mes) y 'Orden vigente' = Sí.", false],
    ["   Las fórmulas de Saldo y Estado de la hoja 'Cuotas' se copian de la fila anterior (arrastrar hacia abajo).", false],
    ["3) COBRANZA DE CUOTAS: en 'Cuotas' cargá lo cobrado en la columna Pagado y la fecha de pago. El Saldo y el Estado se actualizan solos.", false],
    ["4) ASOCIADOS NUEVOS: agregá una fila en 'Asociados' (y en 'Cargos mensuales' sus cuotas sociales y Medife, con 'Alta desde' = año*100+mes de su alta).", false],
    ["5) CAJA: agregá movimientos al final de 'Caja'. 'Cuentas' calcula el saldo actual con las fórmulas.", false],
    ["", false],
    ["NOTAS", true],
    ["• Período (AAAAMM) = año*100 + mes. Diciembre 2026 = 202612.", false],
    ["• El cálculo de la hoja 'Liquidación' sigue la misma regla que la aplicación (cuota social desde el mes del alta, órdenes vigentes con saldo, Medife aparte). Cualquier diferencia chica se explica por altas/bajas hechas después de generar este archivo.", false],
    ["• Cuando la aplicación vuelva a estar disponible, los datos nuevos cargados en este Excel hay que volver a cargarlos en la aplicación.", false],
  ];
  lines.forEach(([t, bold], i) => {
    const c = readme.getCell(`A${i + 1}`);
    c.value = t; c.alignment = { wrapText: true, vertical: "top" };
    c.font = { bold, size: i === 0 ? 14 : 11 };
  });

  // Orden de pestañas: LEEME, Liquidación, Nueva orden, y luego los datos.
  return wb;
}
