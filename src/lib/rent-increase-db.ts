import { prisma } from "@/lib/prisma";
import { checkRentIncrease, consentDeadlines, lastRentChange, rentAt, rentIncreaseState, type RentStep } from "@/lib/rent-increase";
import type { z } from "zod";
import type { rentIncreaseSchema } from "@/lib/schemas";

// Mieterhöhung mit Zustimmung (#155): Anlegen mit Prüfung, Zugang aus E-Mail/Brief, Antwort erfassen.

const YEAR3 = (d: Date) => new Date(Date.UTC(d.getUTCFullYear() - 3, d.getUTCMonth(), d.getUTCDate()));

/** Bisherige Mietänderungen eines Vertrags: angewandte Anpassungen und zugestimmte Erhöhungen. */
async function leaseRent(tenantId: string, leaseId: string, exceptId?: string) {
  const lease = await prisma.lease.findFirst({
    where: { id: leaseId, tenantId },
    select: {
      startDate: true, rentCold: true, rentColdStart: true,
      unit: { select: { building: { select: { property: { select: { rentCapPercent: true } } } } } },
      adjustments: {
        where: { ...(exceptId ? { id: { not: exceptId } } : {}), OR: [{ applied: true }, { type: "STAFFEL" }, { type: "FREI" }, { type: "INDEX" }, { type: "ZUSTIMMUNG", status: "ZUGESTIMMT" }] },
        select: { type: true, effectiveDate: true, newRentCold: true, applied: true },
      },
    },
  });
  if (!lease) return null;
  const steps: RentStep[] = lease.adjustments.filter((a) => a.type !== "INDEX" || a.applied).map((a) => ({ effectiveDate: a.effectiveDate, newRentCold: Number(a.newRentCold) }));
  return { lease, steps, initialRent: initialRent(Number(lease.rentCold), lease.adjustments, lease.rentColdStart), capPercent: lease.unit.building.property.rentCapPercent };
}

/** Anfangsmiete: solange keine Anpassung angewandt ist, steht sie noch am Vertrag; danach unbekannt. */
export function initialRent(rentCold: number, adjustments: { applied: boolean }[], rentColdStart?: unknown): number | null {
  // erfasste Anfangsmiete (#305), sonst die aktuelle, solange keine Anpassung angewandt ist
  if (rentColdStart != null) return Number(rentColdStart);
  return adjustments.some((a) => a.applied) ? null : rentCold;
}

/**
 * Bezugsmiete drei Jahre vor Wirksamwerden: angegeben, sonst aus den erfassten Anpassungen bzw. der
 * Anfangsmiete (null = unbekannt, dann muss sie angegeben werden).
 */
export function capBaseFor(effectiveDate: Date, steps: RentStep[], initial: number | null, given?: number | null): number | null {
  if (given != null) return given;
  return rentAt(YEAR3(effectiveDate), steps, initial);
}

export async function createRentIncrease(tenantId: string, input: z.infer<typeof rentIncreaseSchema>): Promise<{ error: string } | { id: string }> {
  const r = await leaseRent(tenantId, input.leaseId);
  if (!r) return { error: "Vertrag nicht gefunden" };
  // § 557a Abs. 2 / § 557b Abs. 2 BGB: keine Erhöhung nach § 558 bei Indexmiete und während der Staffel.
  if (r.lease.adjustments.some((a) => a.type === "INDEX")) return { error: "Bei Indexmiete ist keine Erhöhung nach § 558 BGB möglich (§ 557b Abs. 2)" };
  if (r.lease.adjustments.some((a) => a.type === "STAFFEL" && a.effectiveDate >= input.effectiveDate))
    return { error: "Während der Staffelmiete ist keine Erhöhung nach § 558 BGB möglich (§ 557a Abs. 2)" };
  const currentRent = rentAt(input.effectiveDate, r.steps, Number(r.lease.rentCold)) ?? Number(r.lease.rentCold);
  const capBase = capBaseFor(input.effectiveDate, r.steps, r.initialRent, input.capBase);
  if (capBase == null) return { error: "Kaltmiete vor drei Jahren angeben (Bezugsgröße der Kappungsgrenze)" };
  const err = checkRentIncrease({
    effectiveDate: input.effectiveDate, newRent: input.newRentCold, currentRent,
    lastChange: lastRentChange(r.lease.startDate, r.steps, input.effectiveDate), capBase, capPercent: r.capPercent,
  });
  if (err) return { error: err };
  const a = await prisma.rentAdjustment.create({
    data: {
      tenantId, leaseId: input.leaseId, type: "ZUSTIMMUNG", status: "ENTWURF", effectiveDate: input.effectiveDate,
      newRentCold: input.newRentCold, reason: input.reason, capBase, note: input.note,
    },
    select: { id: true },
  });
  return { id: a.id };
}

type Linked = { status: string | null; receivedAt: Date | null; emailId: string | null; letterId: string | null };

/** Versandstand je Erhöhung: verschickt? Zugang von Hand, sonst Versand der E-Mail bzw. Zustellung des Briefs. */
export async function requestInfo(adjustments: Linked[], now = new Date()) {
  const emailIds = adjustments.map((a) => a.emailId).filter((x): x is string => !!x);
  const letterIds = adjustments.map((a) => a.letterId).filter((x): x is string => !!x);
  const [emails, letters] = await Promise.all([
    emailIds.length ? prisma.emailMessage.findMany({ where: { id: { in: emailIds } }, select: { id: true, status: true, sentAt: true } }) : [],
    letterIds.length
      ? prisma.letter.findMany({
          where: { id: { in: letterIds } },
          select: { id: true, status: true, statusEvents: { where: { status: "ZUGESTELLT" }, select: { at: true }, orderBy: { at: "asc" }, take: 1 } },
        })
      : [],
  ]);
  return adjustments.map((a) => {
    const email = emails.find((e) => e.id === a.emailId);
    const letter = letters.find((l) => l.id === a.letterId);
    const sent = email?.status === "GESENDET" || ["EINGEREICHT", "VERSENDET", "ZUGESTELLT"].includes(letter?.status ?? "");
    const receivedAt = a.receivedAt ?? (email?.status === "GESENDET" ? email.sentAt : null) ?? letter?.statusEvents[0]?.at ?? null;
    const state = rentIncreaseState(a.status, sent, receivedAt, now);
    return { state, sent, receivedAt, deadlines: receivedAt ? consentDeadlines(receivedAt) : null, channel: email ? "EMAIL" : letter ? "LETTER" : null };
  });
}

/**
 * Antwort bzw. Stand erfassen: angefragt (Versand außerhalb), zugestimmt oder abgelehnt; Zugang von Hand.
 * Bei Zustimmung gilt die neue Miete ab Beginn des dritten Monats nach Zugang und wird dann angewandt.
 */
export async function answerRentIncrease(
  tenantId: string,
  id: string,
  a: { status: "ANGEFRAGT" | "ZUGESTIMMT" | "ABGELEHNT"; receivedAt?: Date | null },
): Promise<{ error: string } | { ok: true }> {
  const adj = await prisma.rentAdjustment.findFirst({
    where: { id, tenantId, type: "ZUSTIMMUNG" },
    select: { id: true, applied: true, status: true, receivedAt: true, emailId: true, letterId: true },
  });
  if (!adj) return { error: "Mieterhöhung nicht gefunden" };
  if (adj.applied) return { error: "Die Erhöhung ist schon angewandt" };
  const [info] = await requestInfo([{ ...adj, receivedAt: a.receivedAt ?? adj.receivedAt }]);
  if (a.status === "ZUGESTIMMT" && !info.receivedAt) return { error: "Zugangsdatum beim Mieter fehlt" };
  await prisma.rentAdjustment.update({
    where: { id },
    data: {
      status: a.status,
      ...(a.receivedAt !== undefined ? { receivedAt: a.receivedAt } : {}),
      ...(a.status === "ZUGESTIMMT" ? { effectiveDate: info.deadlines!.effectiveFrom } : {}),
    },
  });
  return { ok: true };
}
