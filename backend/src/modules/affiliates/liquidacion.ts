import ExcelJS from "exceljs";
import { prisma } from "../../db";
import { recalculateOverdueInstallments } from "../loans/mora";
import { getSmallLogoPath } from "../../shared/assets";

// Mismo estilo que la liquidación mensual de las empresas (logo, azul de la mutual,
// línea naranja, filas alternadas y totales destacados).
const NAVY = "FF12304F";
const NAVY_SOFT = "FF1F4A74";
const ORANGE = "FFE8731A";
const ORANGE_SOFT = "FFFDE8D3";
const SKY_SOFT = "FFEAF3FB";
const WHITE = "FFFFFFFF";
const INK = "FF1B2733";
const MUTED = "FFB9D2E8";

const MONEY_FORMAT = '"$" #,##0.00';
const DATE_FORMAT = "dd/mm/yyyy";
const LAST_COL = 12; // A..L (J = SUELDO BRUTO, K = 1%, L = TOTAL A DESCONTAR FINAL)
const AR_OFFSET_MS = 3 * 3600 * 1000;

const fill = (argb: string): ExcelJS.Fill => ({ type: "pattern", pattern: "solid", fgColor: { argb } });
const thin = (argb: string): Partial<ExcelJS.Border> => ({ style: "thin", color: { argb } });

export interface LiquidacionExtras {
  obraSocial: number;
  cuotaMutual: number;
  sueldoBruto: number;
}

// Arma el Excel de liquidación para un afiliado dado de baja con deuda:
// una fila por cada Orden de Compra con saldo pendiente, más los tres
// conceptos adicionales que carga la mutual a mano (Obra Social, Cuota
// Mutual, 1% Sueldo Bruto), y el total general de deuda.
export async function buildLiquidacionWorkbook(
  affiliateId: number,
  extras: LiquidacionExtras
): Promise<{ buffer: Buffer; affiliateName: string } | null> {
  const affiliate = await prisma.affiliate.findUnique({ where: { id: affiliateId } });
  if (!affiliate) return null;

  const loans = await prisma.loan.findMany({
    where: { affiliateId, status: { in: ["active", "overdue", "pending", "approved"] } },
    orderBy: { grantedAt: "asc" },
  });

  const rows: { fecha: Date; orden: string; cuotas: number; cuotasPagas: number; montoCuotas: number }[] = [];
  for (const loan of loans) {
    await recalculateOverdueInstallments(loan.id);
    const paidCount = await prisma.loanInstallment.count({ where: { loanId: loan.id, status: "paid" } });
    rows.push({
      // Se corre a hora argentina para que la fecha mostrada sea el día real de la orden.
      fecha: new Date(loan.grantedAt.getTime() - AR_OFFSET_MS),
      orden: loan.orderNumber || String(loan.id),
      cuotas: loan.installmentsCount,
      cuotasPagas: paidCount,
      montoCuotas: loan.installmentValue,
    });
  }

  const fullName = `${affiliate.lastName} ${affiliate.firstName}`.toUpperCase();

  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Mutual Trabajadores Petrolero Privado de Tierra del Fuego";
  const ws = workbook.addWorksheet("LIQUIDACION", {
    views: [{ showGridLines: false, state: "frozen", ySplit: 8 }],
    pageSetup: {
      orientation: "landscape",
      paperSize: 9,
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.6, header: 0.3, footer: 0.3 },
      printTitlesRow: "8:8",
    },
    headerFooter: { oddFooter: "&LMutual Trabajadores Petrolero Privado TDF&RPágina &P de &N" },
  });

  ws.columns = [
    { width: 14 }, { width: 16 }, { width: 11 }, { width: 14 }, { width: 15 },
    { width: 16 }, { width: 20 }, { width: 16 }, { width: 16 }, { width: 18 }, { width: 18 }, { width: 24 },
  ];

  // Banda de encabezado (filas 1 a 4) sobre fondo azul.
  const headerHeights = [26, 20, 18, 16];
  for (let r = 1; r <= 4; r++) {
    ws.getRow(r).height = headerHeights[r - 1];
    for (let c = 1; c <= LAST_COL; c++) ws.getCell(r, c).fill = fill(NAVY);
    ws.mergeCells(r, 2, r, LAST_COL);
  }
  const t1 = ws.getCell(1, 2);
  t1.value = "MUTUAL TRABAJADORES PETROLERO PRIVADO DE TIERRA DEL FUEGO";
  t1.font = { name: "Calibri", size: 16, bold: true, color: { argb: WHITE } };
  t1.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
  const t2 = ws.getCell(2, 2);
  t2.value = "LIQUIDACIÓN DE DEUDA · ÓRDENES DE COMPRA";
  t2.font = { name: "Calibri", size: 12, bold: true, color: { argb: "FFFFB878" } };
  t2.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
  const t3 = ws.getCell(3, 2);
  t3.value = "Ameghino 867, Río Grande, Tierra del Fuego · Tel. 2964 42-2060";
  t3.font = { name: "Calibri", size: 10, color: { argb: MUTED } };
  t3.alignment = { vertical: "middle", horizontal: "left", indent: 1 };

  // Logo de la mutual, chico y centrado dentro de su casilla (columna A, filas 1 a 4 unidas).
  ws.mergeCells(1, 1, 4, 1);
  const logoPath = getSmallLogoPath();
  if (logoPath) {
    const imageId = workbook.addImage({ filename: logoPath, extension: "png" });
    const LOGO_PX = 66;
    const cellW = Math.round((ws.getColumn(1).width || 14) * 7 + 5);
    const bandH = Math.round(headerHeights.reduce((a, b) => a + b, 0) * 4 / 3);
    const rowPx = headerHeights.map((h) => (h * 4) / 3);
    let y = Math.max(0, (bandH - LOGO_PX) / 2), row = 0;
    while (row < rowPx.length - 1 && y >= rowPx[row]) { y -= rowPx[row]; row++; }
    ws.addImage(imageId, { tl: { col: Math.max(0, (cellW - LOGO_PX) / 2) / cellW, row: row + y / rowPx[row] }, ext: { width: LOGO_PX, height: LOGO_PX } });
  }

  // Línea de acento (fila 5), del mismo color que las casillas de títulos.
  ws.getRow(5).height = 5;
  for (let c = 1; c <= LAST_COL; c++) ws.getCell(5, c).fill = fill(NAVY_SOFT);

  // Datos del asociado (fila 7).
  ws.getRow(6).height = 8;
  ws.getRow(7).height = 22;
  const info: [number, number, string, string][] = [
    [1, 2, "ASOCIADO", fullName],
    [5, 6, "D.N.I.", String(affiliate.dni)],
    [9, 10, "EMITIDO", new Date().toLocaleDateString("es-AR", { timeZone: "America/Argentina/Buenos_Aires" })],
  ];
  for (const [labelCol, valueCol, label, value] of info) {
    const l = ws.getCell(7, labelCol);
    l.value = label;
    l.font = { name: "Calibri", size: 9, bold: true, color: { argb: "FF5B7A99" } };
    l.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
    const v = ws.getCell(7, valueCol);
    v.value = value;
    v.font = { name: "Calibri", size: 12, bold: true, color: { argb: NAVY } };
    v.alignment = { vertical: "middle", horizontal: "left" };
  }

  // Encabezado de la tabla (fila 8).
  const headers = [
    "FECHA", "N.º DE ORDEN", "CUOTAS", "CUOTAS PAGAS", "CUOTAS IMPAGAS",
    "MONTO CUOTAS", "TOTAL DEUDA ORDENES", "OBRA SOCIAL", "CUOTA MUTUAL", "SUELDO BRUTO", "1% SUELDO BRUTO", "TOTAL A DESCONTAR FINAL",
  ];
  const headerRow = ws.getRow(8);
  headerRow.height = 30;
  headers.forEach((text, i) => {
    const cell = headerRow.getCell(i + 1);
    cell.value = text;
    cell.font = { name: "Calibri", size: 10, bold: true, color: { argb: WHITE } };
    cell.fill = fill(i === LAST_COL - 1 ? ORANGE : NAVY_SOFT);
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    cell.border = { bottom: { style: "medium", color: { argb: NAVY_SOFT } } };
  });

  // Filas de datos (una por orden con saldo), filas alternadas.
  const firstDataRow = 9;
  const dataRows = rows.length > 0 ? rows : [null];
  const lastDataRow = firstDataRow + dataRows.length - 1;
  let totalMontoCuotas = 0;
  let totalDeudaOrdenes = 0;
  dataRows.forEach((r) => {
    if (r) {
      totalMontoCuotas += r.montoCuotas;
      totalDeudaOrdenes += Number((r.montoCuotas * (r.cuotas - r.cuotasPagas)).toFixed(2));
    }
  });
  const pct = extras.sueldoBruto > 0 ? Number((extras.sueldoBruto * 0.01).toFixed(2)) : 0;
  const finalPerson = Number((totalDeudaOrdenes + extras.obraSocial + extras.cuotaMutual + pct).toFixed(2));

  let row = firstDataRow;
  dataRows.forEach((r, idx) => {
    const impagas = r ? r.cuotas - r.cuotasPagas : 0;
    const totalOrden = r ? Number((r.montoCuotas * impagas).toFixed(2)) : 0;
    const wsRow = ws.getRow(row);
    wsRow.height = 18;
    const values: (string | number | Date | null | { formula: string; result: any })[] = [
      r ? r.fecha : null,
      r ? r.orden : null,
      r ? r.cuotas : 0,
      r ? r.cuotasPagas : 0,
      { formula: `C${row}-D${row}`, result: impagas },
      r ? r.montoCuotas : 0,
      { formula: `F${row}*E${row}`, result: totalOrden },
      idx === 0 ? extras.obraSocial : 0,
      idx === 0 ? extras.cuotaMutual : 0,
      // SUELDO BRUTO: lo completa la empresa (se puede dejar vacío).
      idx === 0 && extras.sueldoBruto > 0 ? extras.sueldoBruto : null,
      idx === 0 ? { formula: `IF(J${row}="","",ROUND(J${row}*0.01,2))`, result: extras.sueldoBruto > 0 ? pct : "" } : null,
      // Total final: deuda de órdenes + obra social + cuota mutual + 1% del sueldo.
      idx === 0
        ? { formula: `SUM(G${firstDataRow}:G${lastDataRow})+SUM(H${firstDataRow}:H${lastDataRow})+SUM(I${firstDataRow}:I${lastDataRow})+N(K${row})`, result: finalPerson }
        : null,
    ];
    const band = idx % 2 === 0 ? WHITE : SKY_SOFT;
    values.forEach((value, i) => {
      const cell = wsRow.getCell(i + 1);
      cell.value = value as ExcelJS.CellValue;
      cell.fill = fill(i === 6 ? ORANGE_SOFT : i === 11 && idx === 0 ? ORANGE_SOFT : i === 9 ? "FFFFF9E5" : band);
      cell.font = { name: "Calibri", size: 10, color: { argb: INK }, bold: i === 6 || i === 11 };
      cell.border = { bottom: thin("FFD5E1EC") };
      if (i === 0) {
        cell.numFmt = DATE_FORMAT;
        cell.alignment = { horizontal: "center", vertical: "middle" };
      } else if (i >= 5) {
        cell.numFmt = MONEY_FORMAT;
        cell.alignment = { horizontal: "right", vertical: "middle" };
      } else {
        cell.alignment = { horizontal: "center", vertical: "middle" };
      }
    });
    row++;
  });

  // Totales por columna (azul).
  row++;
  const totalRow = row;
  ws.getRow(totalRow).height = 28;
  for (let c = 1; c <= LAST_COL; c++) ws.getCell(totalRow, c).fill = fill(NAVY);
  ws.mergeCells(totalRow, 1, totalRow, 5);
  const label = ws.getCell(totalRow, 1);
  label.value = "TOTALES";
  label.font = { name: "Calibri", size: 12, bold: true, color: { argb: WHITE } };
  label.alignment = { horizontal: "right", vertical: "middle", indent: 1 };
  const cached: Record<number, number | string> = {
    6: Number(totalMontoCuotas.toFixed(2)),
    7: Number(totalDeudaOrdenes.toFixed(2)),
    8: extras.obraSocial,
    9: extras.cuotaMutual,
    10: extras.sueldoBruto > 0 ? extras.sueldoBruto : 0,
    11: pct,
    12: finalPerson,
  };
  for (const col of [6, 7, 8, 9, 10, 11, 12]) {
    const letter = ws.getColumn(col).letter;
    const c = ws.getCell(totalRow, col);
    c.value = { formula: `SUM(${letter}${firstDataRow}:${letter}${lastDataRow})`, result: cached[col] as number };
    c.numFmt = MONEY_FORMAT;
    c.font = { name: "Calibri", size: 12, bold: true, color: { argb: WHITE } };
    c.alignment = { horizontal: "right", vertical: "middle" };
  }

  // Última fila: total a descontar final (naranja).
  const finalRow = totalRow + 1;
  ws.getRow(finalRow).height = 30;
  for (let c = 1; c <= LAST_COL; c++) ws.getCell(finalRow, c).fill = fill(NAVY);
  ws.mergeCells(finalRow, 1, finalRow, LAST_COL - 1);
  const finalLabel = ws.getCell(finalRow, 1);
  finalLabel.value = "TOTAL A DESCONTAR FINAL";
  finalLabel.font = { name: "Calibri", size: 13, bold: true, color: { argb: WHITE } };
  finalLabel.alignment = { horizontal: "right", vertical: "middle", indent: 1 };
  const finalCell = ws.getCell(finalRow, LAST_COL);
  finalCell.value = { formula: `G${totalRow}+H${totalRow}+I${totalRow}+N(K${totalRow})`, result: finalPerson };
  finalCell.numFmt = MONEY_FORMAT;
  finalCell.font = { name: "Calibri", size: 14, bold: true, color: { argb: WHITE } };
  finalCell.fill = fill(ORANGE);
  finalCell.alignment = { horizontal: "right", vertical: "middle" };

  ws.mergeCells(finalRow + 1, 1, finalRow + 1, LAST_COL);
  const note = ws.getCell(finalRow + 1, 1);
  note.value = `${rows.length} orden(es) de compra con saldo pendiente · deuda de órdenes $${Number(cached[7]).toLocaleString("es-AR", { minimumFractionDigits: 2 })} · la empresa completa el SUELDO BRUTO y el 1% se calcula solo`;
  note.font = { name: "Calibri", size: 9, italic: true, color: { argb: "FF5B7A99" } };
  note.alignment = { horizontal: "right", vertical: "middle" };

  workbook.calcProperties = { fullCalcOnLoad: true };
  const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
  return { buffer, affiliateName: `${affiliate.lastName}-${affiliate.firstName}` };
}
