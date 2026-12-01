// Genera el Excel de respaldo desde la línea de comandos (sin usar la aplicación).
// Uso:  npx ts-node --transpile-only scripts/backupExcel.ts "C:\carpeta\destino"
// La base se toma de DATABASE_URL (variable de entorno o archivo .env).
import path from "path";
import fs from "fs";
import { buildBackupWorkbook } from "../src/modules/backup/backupExcel";
import { prisma } from "../src/db";

async function main() {
  const folder = process.argv[2] || path.join(process.cwd(), "backups-excel");
  fs.mkdirSync(folder, { recursive: true });
  const stamp = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).format(new Date());
  const file = path.join(folder, `respaldo-mutual-${stamp}.xlsx`);
  const wb = await buildBackupWorkbook();
  await wb.xlsx.writeFile(file);
  console.log(`Listo: ${file}`);
}

main()
  .catch((e) => {
    console.error("ERROR generando el respaldo:", e?.message || e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
