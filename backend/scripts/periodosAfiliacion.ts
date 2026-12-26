// Busca asociados ACTIVOS que no tienen un período de afiliación abierto (por eso no
// entran en la planilla de liquidación) y, si se lo pedís, les abre uno nuevo.
// No borra ni modifica los períodos que ya existen: solo agrega uno.
//
// Uso (en la carpeta backend):
//   npx ts-node --transpile-only scripts/periodosAfiliacion.ts
//        -> SOLO LISTA los casos (no cambia nada)
//   npx ts-node --transpile-only scripts/periodosAfiliacion.ts --numero=32543349/00 --desde=2026-09-01 --aplicar
//        -> abre el período SOLO a ese asociado
//   npx ts-node --transpile-only scripts/periodosAfiliacion.ts --desde=2026-09-01 --aplicar
//        -> abre el período a TODOS los de la lista
//
// Antes de --aplicar hacé el respaldo de la base.
import { prisma } from "../src/db";

const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3).trim() || "";
// Fecha calendario -> medianoche de Argentina (como en el resto del sistema).
const fmt = (d: Date | null | undefined) => (d ? new Date(d.getTime() - 3 * 3600 * 1000).toISOString().slice(0, 10) : "—");

async function main() {
  const apply = process.argv.includes("--aplicar");
  const only = arg("numero");
  const desdeStr = arg("desde");
  let desde: Date | null = null;
  if (desdeStr) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(desdeStr);
    if (!m) return console.log("La fecha --desde tiene que ser AAAA-MM-DD, por ejemplo --desde=2026-09-01");
    desde = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 3));
  }
  if (apply && !desde) return console.log("Para aplicar tenés que indicar desde qué fecha, por ejemplo --desde=2026-09-01");
  console.log(apply ? "MODO: APLICAR CAMBIOS\n" : "MODO: SOLO LISTAR (no se cambia nada)\n");

  const now = new Date();
  const affiliates = await prisma.affiliate.findMany({
    where: { status: "active", ...(only ? { affiliateNumber: only } : {}) },
    orderBy: [{ companyId: "asc" }, { lastName: "asc" }, { firstName: "asc" }],
    include: { company: { select: { name: true } }, periods: { orderBy: { startDate: "asc" } } },
  });
  if (only && affiliates.length === 0) return console.log(`No hay un asociado ACTIVO con el número ${only}.`);

  // Sin ningún período cargado (datos muy viejos) se liquida siempre: no es un caso.
  // Es un caso si tiene períodos pero ninguno está abierto ni cubre la fecha de hoy.
  const cases = (affiliates as any[]).filter(
    (a) => a.periods.length > 0 && !a.periods.some((p: any) => p.startDate <= now && (!p.endDate || p.endDate >= now))
  );
  console.log(`Asociados activos revisados: ${affiliates.length} · sin período vigente: ${cases.length}\n`);

  let fixed = 0;
  for (const a of cases) {
    console.log(`${a.affiliateNumber}  ${a.lastName} ${a.firstName}  (${a.company?.name ?? "sin empresa"})`);
    for (const p of a.periods) console.log(`    período: ${fmt(p.startDate)} a ${p.endDate ? fmt(p.endDate) : "abierto"}`);
    if (!apply) continue;
    await prisma.affiliateMembershipPeriod.create({
      data: {
        affiliateId: a.id,
        companyId: a.companyId,
        startDate: desde!,
        endDate: null,
        note: "Período abierto por corrección (asociado activo sin período vigente)",
      },
    });
    console.log(`    -> se abrió un período desde ${fmt(desde)}`);
    fixed++;
  }

  if (apply) console.log(`\nListo: ${fixed} asociado(s) corregidos.`);
  else if (cases.length > 0) console.log(`\nPara corregirlos: agregá --desde=AAAA-MM-DD --aplicar (o --numero=... para probar con uno).`);
  else console.log("No hay casos: todos los activos tienen un período vigente.");
}

main().catch((e) => { console.error("ERROR:", e?.message || e); process.exitCode = 1; }).finally(() => prisma.$disconnect());
