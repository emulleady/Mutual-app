// Corrige asociados que quedaron cargados como TITULARES pero en realidad son
// familiares de un asociado (por ejemplo los que figuran con la "empresa" Participante,
// o con número tipo 12345678/02). Los pasa a la ficha de su titular (/00).
//
// Uso (desde la carpeta backend):
//   npx ts-node --transpile-only scripts/arreglarParticipantes.ts                       -> SOLO MUESTRA qué haría (todos)
//   npx ts-node --transpile-only scripts/arreglarParticipantes.ts --numero=27179904/02   -> SOLO MUESTRA, para ese asociado
//   ... --numero=27179904/02 --aplicar                                                    -> lo hace SOLO con ese asociado
//   npx ts-node --transpile-only scripts/arreglarParticipantes.ts --aplicar              -> lo hace con todos
//
// IMPORTANTE: antes de --aplicar hacé el respaldo de la base.
import { prisma } from "../src/db";

const SOCIO_TYPES = ["participante", "adherente", "activo", "honorario", "no socio", "socio deportivo", "titular"];
const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();

async function main() {
  const apply = process.argv.includes("--aplicar");
  console.log(apply ? "MODO: APLICAR CAMBIOS\n" : "MODO: SOLO MOSTRAR (no se cambia nada)\n");

  const all = await prisma.affiliate.findMany({
    include: { company: true },
    orderBy: { affiliateNumber: "asc" },
  });

  const suffixOf = (n: string) => (n.includes("/") ? n.split("/")[1].trim() : "");
  const baseOf = (n: string) => n.split("/")[0].trim();
  const isFamilyNumber = (n: string) => n.includes("/") && !/^0+$/.test(suffixOf(n));
  const companyIsType = (a: any) => !!a.company && SOCIO_TYPES.includes(norm(a.company.name));

  const onlyArg = process.argv.find((x) => x.startsWith("--numero="));
  const only = onlyArg ? onlyArg.slice("--numero=".length).trim() : "";
  let candidates = all.filter((a: any) => companyIsType(a) || isFamilyNumber(a.affiliateNumber));
  if (only) {
    candidates = all.filter((a: any) => a.affiliateNumber === only);
    if (candidates.length === 0) {
      console.log(`No hay ningún asociado con el número ${only}. Revisá que esté escrito igual que en la lista.`);
      return;
    }
    console.log(`Solo se trabaja con el asociado ${only}\n`);
  }
  console.log(`Candidatos: ${candidates.length}\n`);

  let moved = 0, skipped = 0;
  for (const a of candidates as any[]) {
    const label = `${a.affiliateNumber}  ${a.lastName} ${a.firstName}  DNI ${a.dni}  (empresa: ${a.company?.name ?? "—"}, tipo: ${a.socioType ?? "—"})`;
    const base = baseOf(a.affiliateNumber);
    const titular = all.find(
      (t: any) => t.id !== a.id && baseOf(t.affiliateNumber) === base && !isFamilyNumber(t.affiliateNumber) && !companyIsType(t)
    );
    if (!titular) {
      console.log(`SIN TITULAR   ${label}\n    -> no hay un /00 con la base ${base}; revisar a mano`);
      skipped++;
      continue;
    }
    const [loans, services, inventory] = await Promise.all([
      prisma.loan.count({ where: { affiliateId: a.id } }),
      prisma.personService.count({ where: { affiliateId: a.id } }),
      prisma.inventoryLoan.count({ where: { affiliateId: a.id } }),
    ]);
    if (loans > 0 || services > 0 || inventory > 0) {
      console.log(`CON MOVIMIENTOS ${label}\n    -> tiene ${loans} orden(es), ${services} servicio(s), ${inventory} préstamo(s) de inventario; no se toca, revisar a mano`);
      skipped++;
      continue;
    }
    const already = await prisma.dependent.findFirst({
      where: { affiliateId: titular.id, OR: [{ dni: a.dni }, { dependentNumber: a.affiliateNumber }] },
    });
    console.log(`${already ? "YA ES FAMILIAR" : "PASA A FAMILIAR"} ${label}\n    -> titular ${titular.affiliateNumber} ${titular.lastName} ${titular.firstName}`);

    if (!apply) { moved++; continue; }

    await prisma.$transaction(async (tx: any) => {
      if (!already) {
        await tx.dependent.create({
          data: {
            affiliateId: titular.id,
            dependentNumber: a.affiliateNumber,
            fullName: `${a.lastName} ${a.firstName}`.trim(),
            dni: a.dni,
            cuil: a.cuil,
            parentesco: "Familiar",
            active: a.status === "active",
            socioType: a.socioType || "Participante",
            birthDate: a.birthDate,
            medifeFee: a.medifeFee,
            healthProvider: a.healthProvider,
            coveragePercentage: a.coveragePercentage,
            healthProviderEntryDate: a.healthProviderEntryDate,
            registryStatus: a.registryStatus,
            address: a.address,
            addressNumber: a.addressNumber,
            addressType: a.addressType,
            floorApt: a.floorApt,
            locality: a.locality,
            province: a.province,
            phone: a.phone,
            email: a.email,
          },
        });
      }
      await tx.affiliateEvent.deleteMany({ where: { affiliateId: a.id } });
      await tx.affiliateMembershipPeriod.deleteMany({ where: { affiliateId: a.id } });
      await tx.affiliate.delete({ where: { id: a.id } });
    });
    moved++;
  }

  // Empresas "Participante", etc. que quedaron vacías.
  const typeCompanies = await prisma.company.findMany({ include: { _count: { select: { affiliates: true, periods: true, payments: true } } } });
  for (const c of only ? [] : (typeCompanies as any[])) {
    if (!SOCIO_TYPES.includes(norm(c.name))) continue;
    const left = c._count.affiliates + c._count.periods + c._count.payments;
    if (left === 0) {
      console.log(`\nEmpresa "${c.name}" ${apply ? "eliminada (quedó vacía)" : "quedaría vacía: se eliminaría"}`);
      if (apply) await prisma.company.delete({ where: { id: c.id } });
    } else {
      console.log(`\nEmpresa "${c.name}" todavía tiene ${left} registro(s) vinculados; no se elimina`);
    }
  }

  console.log(`\nResumen: ${moved} ${apply ? "corregidos" : "se corregirían"}, ${skipped} para revisar a mano.`);
  if (!apply && moved > 0) console.log("Si está bien, volvé a correrlo con --aplicar (después de hacer el respaldo).");
}

main()
  .catch((e) => { console.error("ERROR:", e?.message || e); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
