import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { reviveStatement } from "@/lib/statement-run";
import { computeStatement, type StatementResult } from "@/server/statements";

export type StatementRunWithLines = Prisma.StatementRunGetPayload<{ include: { lines: true } }>;

/**
 * Abrechnung eines Objekts/Jahres: festgeschrieben (Stand beim Festschreiben bzw. Versand) oder,
 * solange nicht festgeschrieben, live berechnet. Mit `runId` eine bestimmte, auch überholte Fassung.
 */
export async function statementFor(
  tenantId: string,
  propertyId: string,
  year: number,
  runId?: string,
): Promise<{ st: StatementResult; run: StatementRunWithLines | null }> {
  const run = await prisma.statementRun.findFirst({
    where: runId ? { id: runId, tenantId, propertyId, year } : { tenantId, propertyId, year, active: true },
    include: { lines: true },
  });
  if (run) return { st: reviveStatement<StatementResult>(run.snapshot), run };
  if (runId) throw new Error("Fassung nicht gefunden");
  return { st: await computeStatement(tenantId, propertyId, year), run: null };
}

export type StatementSending = { date: Date; labels: string[]; superseded: boolean };

/**
 * Bisheriger Versand einer Abrechnung (gültige und überholte Fassungen), je Tag zusammengefasst:
 * Grundlage der Warnung vor erneutem Versand (#272).
 */
export async function statementSendings(tenantId: string, propertyId: string, year: number): Promise<StatementSending[]> {
  const lines = await prisma.statementRunLine.findMany({
    where: { run: { tenantId, propertyId, year }, sentAt: { not: null } },
    select: { label: true, sentAt: true, run: { select: { active: true } } },
    orderBy: [{ sentAt: "asc" }, { label: "asc" }],
  });
  const byDay = new Map<string, StatementSending>();
  for (const l of lines) {
    const superseded = !l.run.active;
    const k = `${l.sentAt!.toISOString().slice(0, 10)}|${superseded}`;
    const e = byDay.get(k) ?? { date: l.sentAt!, labels: [], superseded };
    if (!e.labels.includes(l.label)) e.labels.push(l.label);
    byDay.set(k, e);
  }
  return [...byDay.values()];
}

/** Text für die Rückfrage beim erneuten Versand: „03.02.2026: WE 1, WE 2 (überholte Fassung)“. */
export function sendingsText(list: StatementSending[]): string {
  return list
    .map((s) => `${s.date.toLocaleDateString("de-DE", { timeZone: "UTC" })}: ${s.labels.join(", ")}${s.superseded ? " (überholte Fassung)" : ""}`)
    .join("; ");
}

/** Schon versendet und nicht ausdrücklich bestätigt: Fehlertext mit Datum und Empfängern, sonst null (#272). */
export async function resendBlocked(tenantId: string, propertyId: string, year: number, fd: FormData): Promise<string | null> {
  if (fd.get("resend") === "1") return null;
  const sendings = await statementSendings(tenantId, propertyId, year);
  return sendings.length ? `Abrechnung ${year} wurde schon versendet (${sendingsText(sendings)}). Erneuten Versand bitte bestätigen.` : null;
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

/**
 * Festschreibung aufheben (#272): eine schon versendete Fassung bleibt als „überholt“ erhalten, sonst wird sie
 * verworfen. Die Sollstellung der Nachzahlung wird gelöst; die neue Fassung übernimmt sie beim Buchen wieder.
 */
export async function reopenStatementRun(runId: string): Promise<"superseded" | "deleted"> {
  const run = await prisma.statementRun.findUniqueOrThrow({ where: { id: runId }, select: { sentAt: true } });
  const sent = !!run.sentAt || (await prisma.statementRunLine.count({ where: { runId, OR: [{ sentAt: { not: null } }, { deliveredAt: { not: null } }] } })) > 0;
  if (!sent) {
    await prisma.statementRun.delete({ where: { id: runId } });
    return "deleted";
  }
  await prisma.$transaction([
    prisma.statementRunLine.updateMany({ where: { runId }, data: { chargeId: null, creditPaymentId: null } }),
    prisma.statementRun.update({ where: { id: runId }, data: { active: null, supersededAt: new Date() } }),
  ]);
  return "superseded";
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
