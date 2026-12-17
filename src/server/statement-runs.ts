import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { reviveStatement } from "@/lib/statement-run";
import { computeStatement, type StatementResult } from "@/server/statements";

export type StatementRunWithLines = Prisma.StatementRunGetPayload<{ include: { lines: true } }>;

/**
 * Abrechnung eines Objekts/Jahres: festgeschrieben (Stand beim Festschreiben bzw. Versand) oder,
 * solange nicht festgeschrieben, live berechnet.
 */
export async function statementFor(
  tenantId: string,
  propertyId: string,
  year: number,
): Promise<{ st: StatementResult; run: StatementRunWithLines | null }> {
  const run = await prisma.statementRun.findFirst({ where: { tenantId, propertyId, year }, include: { lines: true } });
  if (run) return { st: reviveStatement<StatementResult>(run.snapshot), run };
  return { st: await computeStatement(tenantId, propertyId, year), run: null };
}

/** Schreibt die Abrechnung fest (falls noch nicht geschehen) und liefert den festgeschriebenen Stand. */
export async function ensureStatementRun(
  tenantId: string,
  propertyId: string,
  year: number,
  by?: string | null,
): Promise<{ st: StatementResult; run: StatementRunWithLines }> {
  const existing = await statementFor(tenantId, propertyId, year);
  if (existing.run) return { st: existing.st, run: existing.run };
  const st = existing.st;
  if (!st.property) throw new Error("Objekt nicht gefunden");
  try {
    const run = await prisma.statementRun.create({
      data: {
        tenantId, propertyId, year, finalizedBy: by ?? null,
        totalUmlage: st.totalUmlage,
        snapshot: JSON.parse(JSON.stringify(st)) as Prisma.InputJsonValue,
        lines: {
          create: st.units.map((u) => ({
            key: u.key, unitId: u.id, leaseId: u.leaseId, label: u.label,
            allocated: u.allocated, prepayment: u.prepayment, balance: u.balance, flatRate: u.flatRate,
            creditStatus: u.leaseId && !u.flatRate && u.balance >= 0.005 ? "OFFEN" : null,
          })),
        },
      },
      include: { lines: true },
    });
    return { st, run };
  } catch (e) {
    // gleichzeitig festgeschrieben (Doppelklick, zwei Versandarten): den vorhandenen Stand nehmen
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      const again = await statementFor(tenantId, propertyId, year);
      if (again.run) return { st: again.st, run: again.run };
    }
    throw e;
  }
}

/** Versand vermerken: je versendeter Zeile und am Lauf (erster Versand zählt für die Frist). */
export async function markStatementSent(runId: string, keys: string[], at = new Date()) {
  if (!keys.length) return;
  await prisma.statementRunLine.updateMany({ where: { runId, key: { in: keys }, sentAt: null }, data: { sentAt: at } });
  await prisma.statementRun.updateMany({ where: { id: runId, sentAt: null }, data: { sentAt: at } });
}

/** Weicht die aktuelle Berechnung vom festgeschriebenen Stand ab? (Summe und Saldo je Zeile) */
export function statementDiffers(frozen: StatementResult, live: StatementResult): boolean {
  const cents = (n: number) => Math.round(n * 100);
  if (cents(frozen.totalUmlage) !== cents(live.totalUmlage)) return true;
  const liveByKey = new Map(live.units.map((u) => [u.key, u]));
  if (frozen.units.length !== live.units.length) return true;
  return frozen.units.some((u) => {
    const l = liveByKey.get(u.key);
    return !l || cents(l.balance) !== cents(u.balance) || cents(l.allocated) !== cents(u.allocated);
  });
}
