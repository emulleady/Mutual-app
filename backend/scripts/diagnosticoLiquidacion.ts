// Muestra, para una empresa y un mes, qué asociados entran en la planilla de liquidación
// y por qué NO entra cada uno de los que faltan. No modifica nada.
//
// Uso (en la carpeta backend):
//   npx ts-node --transpile-only scripts/diagnosticoLiquidacion.ts --empresa=paone --mes=2026-12
import { prisma } from "../src/db";
import { parseMonth } from "../src/modules/companies/liquidacionMensual";

const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3).trim() || "";
const fmt = (d: Date | null | undefined) => (d ? new Date(d.getTime() - 3 * 3600 * 1000).toISOString().slice(0, 10) : "—");

async function main() {
  const empresa = arg("empresa");
  const mes = arg("mes");
  const range = parseMonth(mes);
  if (!empresa || !range) {
    console.log("Uso: npx ts-node --transpile-only scripts/diagnosticoLiquidacion.ts --empresa=paone --mes=2026-12");
    return;
  }
  const companies = await prisma.company.findMany({ where: { name: { contains: empresa, mode: "insensitive" } } });
  if (companies.length === 0) return console.log(`No hay ninguna empresa que contenga "${empresa}".`);
  if (companies.length > 1) {
    console.log("Hay varias empresas con ese nombre, usá un nombre más específico:");
    companies.forEach((c: any) => console.log(`  - ${c.name}`));
    return;
  }
  const company = companies[0];
  const fees = await prisma.membershipFeeSetting.findMany();
  const feeByType = new Map(fees.map((f: any) => [f.socioType.trim().toLowerCase(), f.feeAmount]));

  const affiliates = await prisma.affiliate.findMany({
    where: { companyId: company.id },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    include: {
      periods: { select: { startDate: true, endDate: true } },
      dependents: { where: { active: true }, select: { fullName: true, socioType: true, feeAmount: true, medifeFee: true, registryStatus: true } },
      services: { where: { active: true }, select: { amount: true } },
      loans: {
        where: { status: { in: ["active", "overdue", "pending", "approved"] } },
        include: { installments: { where: { status: { not: "paid" } } } },
      },
    },
  });

  console.log(`\nEmpresa: ${company.name} · Mes: ${mes} · Asociados cargados: ${affiliates.length}\n`);
  let enter = 0;
  for (const a of affiliates as any[]) {
    const name = `${a.affiliateNumber}  ${a.lastName} ${a.firstName}`;
    const reasons: string[] = [];
    if (a.status !== "active") reasons.push(`NO ENTRA: el asociado está "${a.status}" (solo se liquidan los activos)`);
    else if (a.periods.length > 0 && !a.periods.some((p: any) => p.startDate < range.end && (!p.endDate || p.endDate >= range.start))) {
      reasons.push(`NO ENTRA: sus períodos de afiliación no cubren ${mes} (${a.periods.map((p: any) => `${fmt(p.startDate)} a ${p.endDate ? fmt(p.endDate) : "hoy"}`).join("; ")})`);
    } else {
      const titularType = a.socioType || "Activo";
      const own = a.feeAmount ?? undefined;
      const titularFee = titularType.toLowerCase() === "no socio" ? 0 : own != null ? own : feeByType.get(titularType.trim().toLowerCase()) ?? 0;
      const medife = (a.medifeFee || 0) + a.dependents.reduce((s: number, d: any) => s + (d.medifeFee || 0), 0);
      const services = a.services.filter((s: any) => s.amount > 0).length;
      const cuotasMes = a.loans.reduce((n: number, l: any) => n + l.installments.filter((i: any) => i.dueDate >= range.start && i.dueDate < range.end).length, 0);
      const depFees = a.dependents.filter((d: any) => !(d.registryStatus || "").toUpperCase().includes("BAJA")).length;
      const lines = (titularFee > 0 ? 1 : 0) + (medife > 0 ? 1 : 0) + services + cuotasMes + (depFees > 0 ? 0 : 0);
      if (lines > 0 || depFees > 0) {
        enter++;
        reasons.push(`entra (tipo ${titularType}, cuota ${titularFee || "sin valor"}, Medife ${medife || 0}, cuotas de órdenes del mes: ${cuotasMes}, familiares activos: ${depFees})`);
      } else {
        reasons.push(
          `NO ENTRA: tipo "${titularType}" sin cuota social ${titularType.toLowerCase() === "no socio" ? "(No socio)" : "(sin valor cargado en Configuración)"}, sin Medife, sin servicios y sin cuotas de órdenes que venzan en ${mes}` +
            (a.loans.length ? ` (tiene ${a.loans.length} orden(es), pero sus cuotas impagas vencen en otros meses)` : "")
        );
      }
    }
    console.log(`${name}\n    ${reasons.join("\n    ")}`);
  }
  console.log(`\nEntran en la planilla (aprox.): ${enter} de ${affiliates.length}`);
}

main().catch((e) => { console.error("ERROR:", e?.message || e); process.exitCode = 1; }).finally(() => prisma.$disconnect());
